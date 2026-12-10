import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp, type Built } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { AqaClient } from "../src/simulator/client.js";
import { ackSettled, chooseSource, startSimulator } from "../src/simulator/index.js";
import { simId } from "../src/simulator/rooms.js";
import type { DeviceSummary } from "../src/types.js";

const PASSWORD = "correct horse battery";
const PHYS = "aqa-24A160B3C8F0";
const cfg = loadConfig({
  ADMIN_PASSWORD: PASSWORD, SESSION_SECRET: "x".repeat(40), PUBLIC_URL: "https://sensor.example.test",
  LOG_LEVEL: "silent", WEB_DIR: "",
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

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
});

/** A running app with one physical board; `frames` recent source frames posted. */
async function setup(frames = 3) {
  const built: Built = await buildApp(cfg, { dataDir: ":memory:" });
  await built.app.listen({ port: 0, host: "127.0.0.1" });
  cleanup.push(() => built.app.close());
  const base = `http://127.0.0.1:${(built.app.server.address() as AddressInfo).port}`;
  const admin = new AqaClient(base, PASSWORD);
  const reg = await admin.admin<{ token: string }>("POST", "/api/v1/devices", { id: PHYS, name: "Salon" });
  const token = reg.body.token;
  if (frames > 0) {
    const t = nowS();
    await admin.device(PHYS, token, "/frames", {
      frames: Array.from({ length: frames }, (_, i) =>
        ({ t: t - (frames - 1 - i) * 60, age_s: 0, co2: 700, pm25: 8, temp: 21, hum: 48, snd: 90, stale: false })),
    });
  }
  const devices = async () => (await admin.admin<{ devices: DeviceSummary[] }>("GET", "/api/v1/devices")).body.devices;
  const start = (over = {}) => startSimulator({
    baseUrl: base, password: PASSWORD, count: 10, randomFaults: false, faultEveryMin: 15, tickMs: 500, log: quiet, ...over,
  }).then((sim) => { cleanup.push(() => sim.stop()); return sim; });
  return { built, base, admin, devices, start };
}

describe("startSimulator", () => {
  it("registers 10 simulated boards and posts derived frames", async () => {
    const { devices, start } = await setup();
    await start();
    await until(async () => (await devices()).filter((d) => d.simulated && d.latest).length === 10);
    const sims = (await devices()).filter((d) => d.simulated);
    expect(sims.map((d) => d.id).sort()).toEqual(Array.from({ length: 10 }, (_, i) => simId(i + 1)).sort());
    for (const d of sims) {
      expect(d.latest!.co2).not.toBeNull();
      expect(d.latest!.stale).toBe(false);
    }
  }, 20000);

  it("applies a fault sent from the app", async () => {
    const { admin, devices, start } = await setup();
    await start();
    await until(async () => (await devices()).some((d) => d.id === simId(1) && d.latest));
    const sent = await admin.admin<{ id: string }>("POST", `/api/v1/devices/${simId(1)}/commands`,
      { type: "fault", params: { kind: "sensor", metric: "co2", duration_s: 300 } });
    expect(sent.status).toBe(201);
    const after = nowS();
    await until(async () => {
      const cmds = (await admin.admin<{ commands: { id: string; state: string }[] }>("GET", `/api/v1/devices/${simId(1)}/commands`)).body.commands;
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

  it("reuses its ids on restart and rotates tokens", async () => {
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

  it("refuses to take over a physical board's id, and the app keeps running", async () => {
    const { base, admin, start } = await setup();
    await admin.admin("POST", "/api/v1/devices", { id: simId(1), name: "Vraie" });
    await expect(start()).rejects.toThrow(/aqa-51A000000001/);
    expect((await fetch(`${base}/healthz`)).ok).toBe(true);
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

describe("errors are not swallowed", () => {
  it("says so when the source board is gone", async () => {
    const { admin, start } = await setup();
    const errors: string[] = [];
    await start({ count: 1, log: { ...quiet, error: (o: object | string, m?: string) => { errors.push(`${m ?? ""} ${JSON.stringify(o)}`); } } });
    expect((await admin.admin("DELETE", `/api/v1/devices/${PHYS}`)).status).toBe(204);
    await until(async () => errors.some((e) => e.includes("source board") && e.includes(PHYS)));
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

describe("AqaClient", () => {
  it("logs in again once after a 401", async () => {
    let logins = 0;
    let calls = 0;
    const server = http.createServer((req, res) => {
      if (req.url === "/api/v1/session") {
        logins++;
        res.setHeader("set-cookie", `aqa_session=s${logins}; Path=/`);
        res.setHeader("content-type", "application/json");
        res.end('{"authenticated":true}');
        return;
      }
      calls++;
      res.statusCode = calls === 1 ? 401 : 200;
      res.setHeader("content-type", "application/json");
      res.end(calls === 1 ? '{"error":"expired"}' : `{"cookie":${JSON.stringify(req.headers.cookie)}}`);
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    cleanup.push(() => new Promise((r) => server.close(r)));
    const c = new AqaClient(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, PASSWORD);
    const r = await c.admin<{ cookie: string }>("GET", "/api/v1/devices");
    expect(r).toEqual({ status: 200, body: { cookie: "aqa_session=s2" } });
    expect(logins).toBe(2);
  });
});

describe("AqaClient timeout", () => {
  it("gives up on a request that never answers", async () => {
    const server = http.createServer(() => { /* never answers */ });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    cleanup.push(() => new Promise((r) => { server.closeAllConnections(); server.close(() => r(undefined)); }));
    const c = new AqaClient(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, PASSWORD, 200);
    const t0 = Date.now();
    await expect(c.device("aqa-51A000000001", "tok", "/frames", {})).rejects.toThrow();
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});

describe("chooseSource", () => {
  const d = (id: string, name: string, simulated = false) => ({ id, name, simulated });
  it("takes the wanted physical board", () =>
    expect(chooseSource([d("aqa-1", "A"), d("aqa-2", "B")], "aqa-2")).toBe("aqa-2"));
  it("takes the only physical board", () =>
    expect(chooseSource([d("aqa-1", "A"), d(simId(1), "Sim", true)])).toBe("aqa-1"));
  it("refuses several physical boards, listing them", () =>
    expect(() => chooseSource([d("aqa-1", "A"), d("aqa-2", "B")])).toThrow(/A \(aqa-1\).*B \(aqa-2\)/));
  it("refuses no physical board", () => expect(() => chooseSource([d(simId(1), "Sim", true)])).toThrow(/SIM_SOURCE|physical/));
  it("refuses a simulated board as source", () =>
    expect(() => chooseSource([d("aqa-1", "A"), d(simId(1), "Sim", true)], simId(1))).toThrow(/physical/));
});
