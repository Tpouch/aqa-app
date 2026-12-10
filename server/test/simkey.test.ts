import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp, type Built } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { chooseSource, SIM_ID_RE, simToken } from "../src/simkey.js";
import { simId } from "../src/simulator/rooms.js";
import type { DeviceSummary, UnknownDevice } from "../src/types.js";

const PASSWORD = "correct horse battery";
const KEY = "k".repeat(40);
const PHYS = "aqa-24A160B3C8F0";
const PHYS2 = "aqa-24A160B3C8F1";
const SIM = "aqa-51A000000001";
const base = {
  ADMIN_PASSWORD: PASSWORD, SESSION_SECRET: "x".repeat(40), PUBLIC_URL: "https://sensor.example.test",
  LOG_LEVEL: "silent", WEB_DIR: "",
};
const boot = { boot_count: 1, firmware_version: "sim-1.0.0" };
const nowS = () => Math.floor(Date.now() / 1000);

let built: Built | null = null;
afterEach(async () => { await built?.app.close(); built = null; });

async function setup(simKey: string | null = KEY, dataDir = ":memory:") {
  built = await buildApp(loadConfig({ ...base, ...(simKey ? { SIM_KEY: simKey } : {}) }), { dataDir });
  const app = built.app;
  const login = await app.inject({ method: "POST", url: "/api/v1/session", payload: { password: PASSWORD } });
  const cookie = String(login.headers["set-cookie"]).split(";")[0]!;
  const admin = (method: "GET" | "POST" | "DELETE", url: string, payload?: object) =>
    app.inject({ method, url, payload, headers: { cookie } });
  const board = (id: string, path: string, payload: object, token: string) =>
    app.inject({ method: "POST", url: `/api/v1/devices/${id}${path}`, payload, headers: { authorization: `Bearer ${token}` } });
  const listing = async () => (await admin("GET", "/api/v1/devices")).json() as { devices: DeviceSummary[]; unknown: UnknownDevice[] };
  const register = async (id: string, name: string) => (await admin("POST", "/api/v1/devices", { id, name })).json().token as string;
  const source = (query: string, key: string | null = KEY) =>
    app.inject({ method: "GET", url: `/api/v1/sim/source${query}`, headers: key ? { authorization: `Bearer ${key}` } : {} });
  return { admin, board, listing, register, source };
}

describe("SIM_ID_RE", () => {
  it("covers every simulated room and no real board", () => {
    for (let n = 1; n <= 10; n++) expect(simId(n)).toMatch(SIM_ID_RE);
    for (const id of [PHYS, "aqa-51A000000000", "aqa-51A00000000B", "aqa-51A0000000FF"]) expect(id).not.toMatch(SIM_ID_RE);
  });
});

describe("simToken", () => {
  it("is a stable 64-hex HMAC, one per board", () => {
    expect(simToken(KEY, SIM)).toMatch(/^[0-9a-f]{64}$/);
    expect(simToken(KEY, SIM)).toBe(simToken(KEY, SIM));
    expect(simToken(KEY, SIM)).not.toBe(simToken(KEY, "aqa-51A000000002"));
    expect(simToken(KEY, SIM)).not.toBe(simToken("j".repeat(40), SIM));
  });
});

describe("automatic registration of simulated boards", () => {
  it("registers an unknown board holding the key token, named after its room", async () => {
    const { board, listing } = await setup();
    expect((await board(SIM, "/status", { ...boot, name: "Amphi A" }, simToken(KEY, SIM))).statusCode).toBe(200);
    const { devices, unknown } = await listing();
    expect(devices.find((d) => d.id === SIM)).toMatchObject({ name: "Amphi A", simulated: true, online: true });
    expect(unknown.map((u) => u.id)).not.toContain(SIM);
  });
  it("names it with its id when the first call carries no name", async () => {
    const { board, listing } = await setup();
    const frames = { frames: [{ t: nowS(), age_s: 0, co2: 600, pm25: 5, temp: 20, hum: 40, snd: 80 }] };
    expect((await board(SIM, "/frames", frames, simToken(KEY, SIM))).statusCode).toBe(200);
    expect((await listing()).devices.find((d) => d.id === SIM)?.name).toBe(SIM);
  });
  it("a wrong token is an unknown board, as before", async () => {
    const { board, listing } = await setup();
    expect((await board(SIM, "/status", boot, "nope")).statusCode).toBe(401);
    const { devices, unknown } = await listing();
    expect(devices).toHaveLength(0);
    expect(unknown.map((u) => u.id)).toContain(SIM);
  });
  it("without SIM_KEY nothing is registered automatically", async () => {
    const { board, listing } = await setup(null);
    expect((await board(SIM, "/status", boot, simToken(KEY, SIM))).statusCode).toBe(401);
    const { devices, unknown } = await listing();
    expect(devices).toHaveLength(0);
    expect(unknown.map((u) => u.id)).toContain(SIM);
  });
  it("only in the simulator's id range: a real board's id is never claimed with the key", async () => {
    const { board, listing } = await setup();
    expect((await board(PHYS, "/status", { ...boot, name: "Faux" }, simToken(KEY, PHYS))).statusCode).toBe(401);
    const { devices, unknown } = await listing();
    expect(devices).toHaveLength(0);
    expect(unknown.map((u) => u.id)).toContain(PHYS);
  });
  it("never takes over a physical board", async () => {
    const { board, listing, register } = await setup();
    const own = await register(PHYS, "Salon");
    expect((await board(PHYS, "/status", boot, simToken(KEY, PHYS))).statusCode).toBe(401);
    expect((await listing()).devices.find((d) => d.id === PHYS)).toMatchObject({ name: "Salon", simulated: false });
    expect((await board(PHYS, "/status", boot, own)).statusCode).toBe(200);
  });
  it("keeps accepting the key token after a new token was issued from the app", async () => {
    const { admin, board } = await setup();
    await board(SIM, "/status", boot, simToken(KEY, SIM));
    expect((await admin("POST", `/api/v1/devices/${SIM}/token`)).statusCode).toBe(200);
    expect((await board(SIM, "/status", boot, simToken(KEY, SIM))).statusCode).toBe(200);
  });
});

describe("revoking the key", () => {
  const reopen = async (simKey: string | null, dir: string) => {
    await built?.app.close();
    built = null;
    return setup(simKey, dir);
  };
  it("removing or changing SIM_KEY cuts off the boards it registered", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aqa-simkey-"));
    try {
      let { board } = await setup(KEY, dir);
      expect((await board(SIM, "/status", boot, simToken(KEY, SIM))).statusCode).toBe(200);
      ({ board } = await reopen(null, dir));
      expect((await board(SIM, "/status", boot, simToken(KEY, SIM))).statusCode).toBe(401);
      ({ board } = await reopen("j".repeat(40), dir));
      expect((await board(SIM, "/status", boot, simToken(KEY, SIM))).statusCode).toBe(401);
    } finally {
      await built?.app.close();
      built = null;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("GET /api/v1/sim/source", () => {
  it("does not exist without SIM_KEY", async () => {
    const { source } = await setup(null);
    expect((await source("", KEY)).statusCode).toBe(404);
  });
  it("needs the key", async () => {
    const { source } = await setup();
    expect((await source("", null)).statusCode).toBe(401);
    expect((await source("", "j".repeat(40))).statusCode).toBe(401);
  });
  it("serves the only physical board: frames of the window, latest and geohash", async () => {
    const { board, register, source } = await setup();
    const tok = await register(PHYS, "Salon");
    const t = nowS();
    await board(PHYS, "/frames", { geohash: "u09tvw", frames: [
      { t: t - 3000, age_s: 0, co2: 500 }, { t: t - 60, age_s: 0, co2: 700, pm25: 8, temp: 21, hum: 48, snd: 90 },
    ] }, tok);
    const res = await source(`?from=${t - 900}&to=${t}`);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.source).toMatchObject({ id: PHYS, name: "Salon", latest: { co2: 700 } });
    expect(body.frames.map((f: { co2: number }) => f.co2)).toEqual([700]);
  });
  it("refuses a simulated board as source", async () => {
    const { board, register, source } = await setup();
    await register(PHYS, "Salon");
    await board(SIM, "/status", boot, simToken(KEY, SIM));
    expect((await source(`?id=${SIM}`)).statusCode).toBe(404);
    expect((await source(`?id=${PHYS}`)).statusCode).toBe(200);
  });
  it("asks for SIM_SOURCE when several physical boards exist", async () => {
    const { register, source } = await setup();
    await register(PHYS, "Salon");
    await register(PHYS2, "Bureau");
    const res = await source("");
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toMatch(/SIM_SOURCE.*Salon.*Bureau|SIM_SOURCE.*Bureau.*Salon/);
  });
});

describe("chooseSource", () => {
  const d = (id: string, name: string, simulated = false) => ({ id, name, simulated });
  it("takes the only physical board", () => expect(chooseSource([d(PHYS, "Salon"), d(SIM, "Amphi A", true)])).toBe(PHYS));
  it("refuses a wanted board that is not physical", () =>
    expect(() => chooseSource([d(PHYS, "Salon"), d(SIM, "Amphi A", true)], SIM)).toThrow(/not a physical board/));
  it("needs SIM_SOURCE with none", () => expect(() => chooseSource([])).toThrow(/SIM_SOURCE.*none/));
});

describe("SIM_KEY config", () => {
  it("is optional, empty means unset", () => {
    expect(loadConfig(base).SIM_KEY).toBeUndefined();
    expect(loadConfig({ ...base, SIM_KEY: "" }).SIM_KEY).toBeUndefined();
  });
  it("needs 32 characters", () => expect(() => loadConfig({ ...base, SIM_KEY: "short" })).toThrow(/SIM_KEY/));
});
