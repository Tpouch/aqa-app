// School mode simulator: ten boards that talk to AQA through the board API, with
// readings derived from the physical board. Runs as its own service (main.ts); AQA
// registers each board on its first call, from the shared SIM_KEY.
import type { FrameRow } from "../types.js";
import { SimBoard, type Reply } from "./board.js";
import { AqaClient, type SourceAnswer } from "./client.js";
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
  key: string;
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

export async function startSimulator(o: SimulatorOptions): Promise<{ stop(): Promise<void> }> {
  const client = new AqaClient(o.baseUrl, o.key);
  const rng = o.rng ?? Math.random;
  const tickMs = o.tickMs ?? TICK_MS;
  const boards = ROOMS.slice(0, o.count).map((room, i) => new SimBoard(i + 1, room, nowS()));
  o.log.info({ aqa: o.baseUrl, source: o.source ?? "the only physical board", boards: boards.length }, "simulator started");

  let geohash: string | null = null;
  const needStatus = new Set(boards);
  const outbox = new Map<SimBoard, Reply[]>(boards.map((b) => [b, []]));
  let wasStale = false;
  let sourceProblem: string | null = null; // logged once until the source answers again

  const call = <T>(b: SimBoard, path: string, body: unknown) => client.device<T>(b.id, path, body);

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

  // The source's frames; null when AQA or the source cannot be read (said once per new reason).
  const readSource = async (now: number): Promise<SourceAnswer | null> => {
    let problem: string;
    try {
      const r = await client.source(o.source, now - WINDOW_S, now);
      if (r.status === 200) {
        if (sourceProblem) o.log.info({ source: o.source ?? null }, "source available again");
        sourceProblem = null;
        return r.body as SourceAnswer;
      }
      problem = (r.body as { error?: string } | null)?.error ?? `HTTP ${r.status}`;
    } catch (err) {
      problem = `AQA unreachable at ${o.baseUrl} (${String(err)})`;
    }
    if (problem !== sourceProblem) o.log.error({ source: o.source ?? null }, `source unavailable: ${problem}`);
    sourceProblem = problem;
    return null;
  };

  const tick = async () => {
    const now = nowS();
    const src = await readSource(now);
    if (!src) return;
    geohash = src.source.geohash;
    const frames = src.frames.map(toSource);
    const fallback = frames.length === 0 && src.source.latest ? toSource(src.source.latest) : null;
    const source = src.source.id;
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
