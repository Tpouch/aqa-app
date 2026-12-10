import http from "node:http";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp, type Built } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { AqaClient } from "../src/simulator/client.js";
import { loadSimConfig } from "../src/simulator/config.js";
import { ackSettled, startSimulator } from "../src/simulator/index.js";
import { simId } from "../src/simulator/rooms.js";
import type { DeviceSummary } from "../src/types.js";

const PASSWORD = "correct horse battery";
const KEY = "k".repeat(40);
const PHYS = "aqa-24A160B3C8F0";
const cfg = loadConfig({
  ADMIN_PASSWORD: PASSWORD, SESSION_SECRET: "x".repeat(40), PUBLIC_URL: "https://sensor.example.test",
  LOG_LEVEL: "silent", WEB_DIR: "", SIM_KEY: KEY,
});
const quiet = { info: () => {}, warn: () => {}, error: () => {} };
const nowS = () => Math.floor(Date.now() / 1000);
const until = async (ok: () => Promise<boolean>, ms = 15000) => {
  const t0 = Date.now();
  while (!(await ok())) {
    if (Date.now() - t0 > ms) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 100));
  }
};
const freePort = () => new Promise<number>((resolve) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => {
    const port = (s.address() as AddressInfo).port;
    s.close(() => resolve(port));
  });
});

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
});

/** The test's own admin: session cookie, JSON in and out. */
function adminClient(base: string) {
  let cookie = "";
  return async <T = unknown>(method: "GET" | "POST" | "DELETE", path: string, body?: unknown) => {
    if (!cookie) {
      const r = await fetch(`${base}/api/v1/session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: PASSWORD }) });
      cookie = (r.headers.get("set-cookie") ?? "").split(";")[0]!;
    }
    const r = await fetch(base + path, {
      method, headers: { cookie, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    return { status: r.status, body: (text ? JSON.parse(text) : null) as T };
  };
}

const startOn = (base: string) => (over = {}) => startSimulator({
  baseUrl: base, key: KEY, count: 10, randomFaults: false, faultEveryMin: 15, tickMs: 500, log: quiet, ...over,
}).then((sim) => { cleanup.push(() => sim.stop()); return sim; });

/** An app (SIM_KEY set) built but not listening yet: it will listen on `port`. */
async function notYetListening(port: number) {
  const built: Built = await buildApp(cfg, { dataDir: ":memory:" });
  const listen = async () => {
    await built.app.listen({ port, host: "127.0.0.1" });
    cleanup.push(() => built.app.close());
  };
  return { built, listen, start: startOn(`http://127.0.0.1:${port}`) };
}

/** A running app (SIM_KEY set) with one physical board; `frames` recent source frames posted. */
async function setup(frames = 3) {
  const built: Built = await buildApp(cfg, { dataDir: ":memory:" });
  await built.app.listen({ port: 0, host: "127.0.0.1" });
  cleanup.push(() => built.app.close());
  const real = `http://127.0.0.1:${(built.app.server.address() as AddressInfo).port}`;
  const admin = adminClient(real);
  const token = (await admin<{ token: string }>("POST", "/api/v1/devices", { id: PHYS, name: "Salon" })).body.token;
  if (frames > 0) {
    const t = nowS();
    await fetch(`${real}/api/v1/devices/${PHYS}/frames`, {
      method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ frames: Array.from({ length: frames }, (_, i) =>
        ({ t: t - (frames - 1 - i) * 60, age_s: 0, co2: 700, pm25: 8, temp: 21, hum: 48, snd: 90, stale: false })) }),
    });
  }
  const devices = async () => (await admin<{ devices: DeviceSummary[] }>("GET", "/api/v1/devices")).body.devices;
  return { built, base: real, admin, devices, start: startOn(real) };
}

/** Collects log lines of one level. */
const collect = () => {
  const lines: string[] = [];
  return { lines, fn: (o: object | string, m?: string) => { lines.push(`${m ?? ""} ${typeof o === "string" ? o : JSON.stringify(o)}`); } };
};

describe("startSimulator", () => {
  it("its 10 boards are registered by AQA, named after their rooms, and post derived frames", async () => {
    const { devices, start } = await setup();
    await start();
    await until(async () => (await devices()).filter((d) => d.simulated && d.latest).length === 10);
    const sims = (await devices()).filter((d) => d.simulated);
    expect(sims.map((d) => d.id).sort()).toEqual(Array.from({ length: 10 }, (_, i) => simId(i + 1)).sort());
    expect(sims.find((d) => d.id === simId(1))!.name).toBe("Amphi A");
    for (const d of sims) {
      expect(d.latest!.co2).not.toBeNull();
      expect(d.latest!.stale).toBe(false);
    }
  }, 20000);

  it("applies a fault sent from the app", async () => {
    const { admin, devices, start } = await setup();
    await start();
    await until(async () => (await devices()).some((d) => d.id === simId(1) && d.latest));
    const sent = await admin<{ id: string }>("POST", `/api/v1/devices/${simId(1)}/commands`,
      { type: "fault", params: { kind: "sensor", metric: "co2", duration_s: 300 } });
    expect(sent.status).toBe(201);
    const after = nowS();
    await until(async () => {
      const cmds = (await admin<{ commands: { id: string; state: string }[] }>("GET", `/api/v1/devices/${simId(1)}/commands`)).body.commands;
      return cmds.find((c) => c.id === sent.body.id)?.state === "completed";
    });
    await until(async () => {
      const d = (await devices()).find((x) => x.id === simId(1))!;
      return d.latest!.ts > after && d.latest!.co2 === null;
    });
  }, 20000);

  it("waits while the source has never measured", async () => {
    const { devices, start } = await setup(0);
    await start();
    await new Promise((r) => setTimeout(r, 1500));
    expect((await devices()).filter((d) => d.simulated && d.latest)).toHaveLength(0);
  }, 20000);

  it("reuses its ids on restart", async () => {
    const { devices, start } = await setup();
    const first = await start({ count: 3 });
    await until(async () => (await devices()).filter((d) => d.simulated && d.latest).length === 3);
    await first.stop();
    const t = nowS() + 1;
    await new Promise((r) => setTimeout(r, 1100));
    await start({ count: 3 });
    await until(async () => (await devices()).filter((d) => d.simulated && d.latest && d.latest.ts >= t).length === 3);
    expect((await devices()).filter((d) => d.simulated)).toHaveLength(3);
  }, 20000);

  it("never takes over a physical board's id: that board is refused, the others run", async () => {
    const { admin, devices, start } = await setup();
    await admin("POST", "/api/v1/devices", { id: simId(1), name: "Vraie" });
    const warn = collect();
    await start({ count: 2, source: PHYS, log: { ...quiet, warn: warn.fn } });
    await until(async () => (await devices()).some((d) => d.id === simId(2) && d.latest));
    await new Promise((r) => setTimeout(r, 1200));
    expect((await devices()).find((d) => d.id === simId(1))).toMatchObject({ name: "Vraie", simulated: false, latest: null });
    expect(warn.lines.filter((l) => l.includes("board call refused") && l.includes("Amphi A") && l.includes("/status"))).toHaveLength(1);
  }, 20000);

  it("waits for AQA when started first", async () => {
    const port = await freePort();
    const { listen, start } = await notYetListening(port);
    const errors = collect();
    await start({ count: 1, log: { ...quiet, error: errors.fn } });
    await new Promise((r) => setTimeout(r, 1200));
    expect(errors.lines, errors.lines.join("\n")).toHaveLength(1);
    await listen();
    const admin = adminClient(`http://127.0.0.1:${port}`);
    const token = (await admin<{ token: string }>("POST", "/api/v1/devices", { id: PHYS, name: "Salon" })).body.token;
    await fetch(`http://127.0.0.1:${port}/api/v1/devices/${PHYS}/frames`, {
      method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ frames: [{ t: nowS(), age_s: 0, co2: 700, pm25: 8, temp: 21, hum: 48, snd: 90 }] }),
    });
    await until(async () => (await admin<{ devices: DeviceSummary[] }>("GET", "/api/v1/devices")).body.devices.some((d) => d.simulated && d.latest));
  }, 20000);
});

describe("stale source", () => {
  it("keeps deriving from the last source frame, marked stale", async () => {
    const { built, devices, start } = await setup(1);
    // Age the only source frame past the 15-minute window.
    built.db.prepare("UPDATE frames SET ts = ts - 3600 WHERE device_id = ?").run(PHYS);
    await start({ count: 1 });
    await until(async () => (await devices()).find((d) => d.id === simId(1))?.latest?.stale === true);
    expect((await devices()).find((d) => d.id === simId(1))!.latest!.co2).not.toBeNull();
  }, 20000);
});

describe("source problems are logged once", () => {
  it("says so when the source board is gone", async () => {
    const { admin, start } = await setup();
    const errors = collect();
    await start({ count: 1, log: { ...quiet, error: errors.fn } });
    expect((await admin("DELETE", `/api/v1/devices/${PHYS}`)).status).toBe(204);
    await until(async () => errors.lines.some((e) => e.includes("source unavailable") && e.includes("SIM_SOURCE")));
  }, 20000);
  it("asks once for SIM_SOURCE when there are two physical boards", async () => {
    const { admin, start } = await setup();
    await admin("POST", "/api/v1/devices", { id: "aqa-24A160B3C8F1", name: "Bureau" });
    const errors = collect();
    await start({ count: 1, log: { ...quiet, error: errors.fn } });
    await new Promise((r) => setTimeout(r, 1700));
    const asks = errors.lines.filter((e) => e.includes("SIM_SOURCE"));
    expect(asks).toHaveLength(1);
    expect(asks[0]).toMatch(/Salon.*Bureau|Bureau.*Salon/);
  }, 20000);
});

describe("ackSettled", () => {
  it("an ack is done once the server took it, or forgot the command", () => {
    expect(ackSettled(204)).toBe(true);
    expect(ackSettled(404)).toBe(true);
  });
  it("anything else is retried at the next tick", () => {
    for (const s of [401, 422, 429, 500, 503]) expect(ackSettled(s)).toBe(false);
  });
});

describe("AqaClient timeout", () => {
  it("gives up on a request that never answers", async () => {
    const server = http.createServer(() => { /* never answers */ });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    cleanup.push(() => new Promise((r) => { server.closeAllConnections(); server.close(() => r(undefined)); }));
    const c = new AqaClient(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, KEY, 200);
    const t0 = Date.now();
    await expect(c.device("aqa-51A000000001", "/frames", {})).rejects.toThrow();
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

describe("loadSimConfig", () => {
  it("needs AQA_URL, defaults the rest", () => {
    expect(() => loadSimConfig({})).toThrow(/AQA_URL/);
    expect(loadSimConfig({ AQA_URL: "http://app:3000/" })).toEqual({
      AQA_URL: "http://app:3000", SIM_KEY: undefined, SIM_SOURCE: undefined, SIM_COUNT: 10, SIM_RANDOM_FAULTS: true, SIM_FAULT_EVERY_MIN: 15,
    });
  });
  it("reads them", () => {
    expect(loadSimConfig({ AQA_URL: "http://app:3000", SIM_KEY: KEY, SIM_SOURCE: PHYS, SIM_COUNT: "4", SIM_RANDOM_FAULTS: "false", SIM_FAULT_EVERY_MIN: "2.5" }))
      .toMatchObject({ SIM_KEY: KEY, SIM_SOURCE: PHYS, SIM_COUNT: 4, SIM_RANDOM_FAULTS: false, SIM_FAULT_EVERY_MIN: 2.5 });
  });
  it("refuses more than 10 boards and a short key", () => {
    expect(() => loadSimConfig({ AQA_URL: "http://app:3000", SIM_COUNT: "11" })).toThrow(/SIM_COUNT/);
    expect(() => loadSimConfig({ AQA_URL: "http://app:3000", SIM_KEY: "short" })).toThrow(/SIM_KEY/);
  });
  it("empty values mean unset", () =>
    expect(loadSimConfig({ AQA_URL: "http://app:3000", SIM_KEY: "", SIM_SOURCE: "" })).toMatchObject({ SIM_KEY: undefined, SIM_SOURCE: undefined }));
});
