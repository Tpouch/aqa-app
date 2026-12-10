import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

const base = { ADMIN_PASSWORD: "x".repeat(12), SESSION_SECRET: "x".repeat(32) };

describe("WEBHOOK_ALLOWED_HOSTS", () => {
  it("is trimmed, lower-cased, without empty entries", () => {
    const cfg = loadConfig({ ...base, WEBHOOK_ALLOWED_HOSTS: "Hermes-Hooks.devgoblin.fr, ,baymax-hook.devgoblin.fr" });
    expect(cfg.WEBHOOK_ALLOWED_HOSTS).toEqual(["hermes-hooks.devgoblin.fr", "baymax-hook.devgoblin.fr"]);
  });
  it("defaults to an empty list", () => {
    expect(loadConfig(base).WEBHOOK_ALLOWED_HOSTS).toEqual([]);
  });
  it("rejects anything but bare hostnames", () => {
    expect(() => loadConfig({ ...base, WEBHOOK_ALLOWED_HOSTS: "https://x.fr" })).toThrow(/is not a hostname/);
    expect(() => loadConfig({ ...base, WEBHOOK_ALLOWED_HOSTS: "x.fr:8644" })).toThrow(/is not a hostname/);
  });
});

describe("AQA_TZ", () => {
  it("defaults to Europe/Paris", () => {
    expect(loadConfig(base).AQA_TZ).toBe("Europe/Paris");
  });
  it("rejects an unknown time zone", () => {
    expect(() => loadConfig({ ...base, AQA_TZ: "Mars/Olympus" })).toThrow(/AQA_TZ/);
  });
});

describe("simulator variables", () => {
  it("off by default, 10 boards, random faults every 15 min", () => {
    const cfg = loadConfig(base);
    expect(cfg).toMatchObject({ SIMULATOR: false, SIM_COUNT: 10, SIM_RANDOM_FAULTS: true, SIM_FAULT_EVERY_MIN: 15 });
    expect(cfg.SIM_SOURCE).toBeUndefined();
  });
  it("reads them", () => {
    const cfg = loadConfig({ ...base, SIMULATOR: "true", SIM_SOURCE: "aqa-24A160B3C8F0", SIM_COUNT: "4", SIM_RANDOM_FAULTS: "false", SIM_FAULT_EVERY_MIN: "2.5" });
    expect(cfg).toMatchObject({ SIMULATOR: true, SIM_SOURCE: "aqa-24A160B3C8F0", SIM_COUNT: 4, SIM_RANDOM_FAULTS: false, SIM_FAULT_EVERY_MIN: 2.5 });
  });
  it("refuses more than 10 boards", () => expect(() => loadConfig({ ...base, SIM_COUNT: "11" })).toThrow(/SIM_COUNT/));
  it("an empty SIM_SOURCE means none", () => expect(loadConfig({ ...base, SIM_SOURCE: "" }).SIM_SOURCE).toBeUndefined());
});
