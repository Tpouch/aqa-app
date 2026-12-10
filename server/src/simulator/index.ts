// School mode simulator: ten boards that talk to the app through the board API,
// with readings derived from the physical board. Started by the server when
// SIMULATOR=true (server/src/index.ts), or on its own (main.ts).
import type { DeviceSummary, FrameRow } from "../types.js";
import { SimBoard, type Reply } from "./board.js";
import { AqaClient } from "./client.js";
import { deriveFrame, pickLagged, type SourceFrame } from "./derive.js";
import { randomFault } from "./faults.js";
import { ROOMS } from "./rooms.js";

const TICK_MS = 15_000;
const WINDOW_S = 900; // source frames looked at: the last 15 minutes
const WEAK_WIFI_LOSS = 1 / 3;

type LogFn = (o: object | string, m?: string) => void;
export interface SimLog { info: LogFn; warn: LogFn; error: LogFn }

export interface SimulatorOptions {
  baseUrl: string;
  password: string;
  source?: string;
  count: number;
  randomFaults: boolean;
  faultEveryMin: number;
  tickMs?: number;
  rng?: () => number;
  log: SimLog;
}

const nowS = () => Math.floor(Date.now() / 1000);
const toSource = (f: Pick<FrameRow, "ts" | "co2" | "pm25" | "temp" | "hum" | "snd">): SourceFrame =>
  ({ ts: f.ts, co2: f.co2, pm25: f.pm25, temp: f.temp, hum: f.hum, snd: f.snd });

/** An ack is done once the server took it (204) or no longer knows the command (404); anything else is retried. */
export const ackSettled = (status: number): boolean => status === 204 || status === 404;

/** The physical board the readings derive from. */
export function chooseSource(devices: { id: string; name: string; simulated: boolean }[], wanted?: string): string {
  const physical = devices.filter((d) => !d.simulated);
  if (wanted) {
    if (!physical.some((d) => d.id === wanted)) throw new Error(`SIM_SOURCE ${wanted} is not a physical board`);
    return wanted;
  }
  if (physical.length === 1) return physical[0]!.id;
  const list = physical.map((d) => `${d.name} (${d.id})`).join(", ") || "none";
  throw new Error(`set SIM_SOURCE to one physical board: ${list}`);
}

export async function startSimulator(o: SimulatorOptions): Promise<{ stop(): Promise<void> }> {
  const client = new AqaClient(o.baseUrl, o.password);
  const rng = o.rng ?? Math.random;
  const tickMs = o.tickMs ?? TICK_MS;

  const devices = (await client.admin<{ devices: DeviceSummary[] }>("GET", "/api/v1/devices")).body.devices;
  const source = chooseSource(devices, o.source);
  const boards = ROOMS.slice(0, o.count).map((room, i) => new SimBoard(i + 1, room, nowS()));
  for (const b of boards) {
    const existing = devices.find((d) => d.id === b.id);
    if (existing && !existing.simulated) throw new Error(`${b.id} is already a physical board (${existing.name}): not touching it`);
  }

  const refreshToken = async (b: SimBoard) => {
    let r = await client.admin<{ token?: string }>("POST", "/api/v1/devices", { id: b.id, name: b.room.name, simulated: true });
    if (r.status === 409) r = await client.admin<{ token?: string }>("POST", `/api/v1/devices/${b.id}/token`);
    if (!r.body?.token) throw new Error(`cannot register ${b.id}: HTTP ${r.status}`);
    b.token = r.body.token;
  };
  for (const b of boards) await refreshToken(b);
  o.log.info({ source, boards: boards.length }, "simulator started");

  const sourceStatus = devices.find((d) => d.id === source)?.status;
  const geohash = sourceStatus?.geohash || null;
  const needStatus = new Set(boards);
  const outbox = new Map<SimBoard, Reply[]>(boards.map((b) => [b, []]));
  let wasStale = false;
  let sourceGone = false;

  // A board call; on 401 (token replaced from the app) take a new token and retry once.
  const call = async <T>(b: SimBoard, path: string, body: unknown) => {
    let r = await client.device<T>(b.id, b.token, path, body);
    if (r.status === 401) {
      await refreshToken(b);
      r = await client.device<T>(b.id, b.token, path, body);
    }
    return r;
  };

  // A refused board call is logged once per board and path until it works again.
  const failing = new Set<string>();
  const checked = (b: SimBoard, path: string, status: number, body: unknown, ok: boolean) => {
    const key = `${b.id} ${path}`;
    if (ok) { failing.delete(key); return; }
    if (failing.has(key)) return;
    failing.add(key);
    o.log.warn({ board: b.room.name, path, status, error: (body as { error?: string } | null)?.error ?? null }, "board call refused");
  };

  const flushAcks = async (b: SimBoard, now: number) => {
    const queue = outbox.get(b)!;
    for (const r of queue.filter((x) => x.due <= now)) {
      const res = await call(b, `/commands/${r.id}/ack`, { status: r.ack.status, progress: 100, detail: r.ack.detail || null });
      const done = ackSettled(res.status);
      checked(b, "/ack", res.status, res.body, done);
      if (done) queue.splice(queue.indexOf(r), 1); // else kept: retried next tick, so the server does not re-deliver it
    }
  };

  const postStatus = async (b: SimBoard, now: number) => {
    const r = await call<{ commands?: Command[] }>(b, "/status", b.status(now, geohash));
    checked(b, "/status", r.status, r.body, r.status === 200);
    if (r.status === 200) needStatus.delete(b);
    return r.body?.commands ?? [];
  };

  type Command = { id: string; type: string; params: Record<string, unknown> };
  const handle = (b: SimBoard, cmds: Command[], now: number) => {
    for (const c of cmds) {
      const reply = b.handleCommand(c, now);
      outbox.get(b)!.push(reply);
      if (reply.sendStatus) needStatus.add(b);
      if (c.type === "fault" && reply.ack.status === "completed") o.log.info({ board: b.room.name, fault: reply.ack.detail }, "fault started (by hand)");
    }
  };

  const tickBoard = async (b: SimBoard, frames: SourceFrame[], fallback: SourceFrame | null, now: number) => {
    if (b.endFaultIfDue(now)) {
      needStatus.add(b);
      o.log.info({ board: b.room.name }, "fault ended");
    }
    if (b.silent(now)) return;
    await flushAcks(b, now);
    const src = frames.length ? pickLagged(frames, now - b.room.lag_s) : fallback;
    if (src) {
      b.enqueue(deriveFrame(b.room, src, now, { rng, stale: frames.length === 0, mute: b.muted(), co2Boost: b.co2Boost(now) }));
    }
    if (b.fault?.kind === "weak_wifi" && rng() < WEAK_WIFI_LOSS) return; // this post is lost; frames stay queued
    const cmds: Command[] = [];
    if (needStatus.has(b)) cmds.push(...await postStatus(b, now));
    const batch = b.batch(now);
    if (batch.length) {
      const r = await call<{ commands?: Command[] }>(b, "/frames", { ...(geohash ? { geohash } : {}), frames: batch });
      checked(b, "/frames", r.status, r.body, r.status === 200);
      if (r.status === 200) {
        b.sent(batch.length);
        cmds.push(...(r.body?.commands ?? []));
      }
    }
    handle(b, cmds, now);
    // Acks due now go out even if the fault just unplugged the board (it acks, then goes quiet).
    await flushAcks(b, now);
    if (needStatus.has(b) && !b.silent(now)) handle(b, await postStatus(b, now), now);
  };

  const tick = async () => {
    const now = nowS();
    const res = await client.admin<{ frames: FrameRow[] }>("GET",
      `/api/v1/devices/${source}/frames?from=${now - WINDOW_S}&to=${now}`);
    if (res.status !== 200) throw new Error(`source frames: HTTP ${res.status}`);
    const frames = (res.body?.frames ?? []).map(toSource);
    let fallback: SourceFrame | null = null;
    if (frames.length === 0) {
      const dev = await client.admin<DeviceSummary>("GET", `/api/v1/devices/${source}`);
      if (dev.status === 404) {
        // Deleted (or re-registered under another id): nothing to derive from, say it plainly.
        if (!sourceGone) o.log.error({ source }, `source board ${source} not found (deleted?): simulated boards send nothing`);
        sourceGone = true;
        return;
      }
      fallback = dev.body?.latest ? toSource(dev.body.latest) : null;
    }
    if (sourceGone) o.log.info({ source }, "source board is back");
    sourceGone = false;
    const stale = frames.length === 0;
    if (stale !== wasStale) {
      o.log.warn({ source }, stale ? "source has no recent frame: simulated frames are stale" : "source is back");
      wasStale = stale;
    }
    if (o.randomFaults) {
      const r = randomFault({ now, faulty: boards.map((b) => b.fault !== null), rng, everyMin: o.faultEveryMin, tickS: tickMs / 1000 });
      if (r) {
        const b = boards[r.index]!;
        b.fault = r.fault;
        needStatus.add(b);
        o.log.info({ board: b.room.name, kind: r.fault.kind, metric: r.fault.metric, duration_s: r.fault.ends_at - r.fault.started_at }, "fault started (random)");
      }
    }
    await Promise.all(boards.map((b) => tickBoard(b, frames, fallback, now).catch((err: unknown) => {
      o.log.error({ board: b.room.name, err: String(err) }, "simulated board tick failed");
    })));
  };

  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> = Promise.resolve();
  const loop = () => {
    if (stopped) return;
    running = tick().catch((err: unknown) => o.log.error({ err: String(err) }, "simulator tick failed"))
      .finally(() => { if (!stopped) timer = setTimeout(loop, tickMs); });
  };
  loop();

  return {
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running;
      o.log.info("simulator stopped");
    },
  };
}
