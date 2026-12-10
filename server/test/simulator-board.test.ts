import { describe, expect, it } from "vitest";
import { SimBoard } from "../src/simulator/board.js";
import type { SimFrame } from "../src/simulator/derive.js";
import { ROOMS } from "../src/simulator/rooms.js";

const T0 = 1_000_000;
const board = () => new SimBoard(3, ROOMS[2]!, T0);
const cmd = (type: string, params: Record<string, unknown> = {}) => ({ id: `c-${type}`, type, params });
const frame = (t: number): SimFrame => ({ t, age_s: 0, co2: 600, pm25: 5, temp: 21, hum: 45, snd: 80, stale: false });

describe("SimBoard identity", () => {
  it("takes its id and room from its number", () => {
    const b = board();
    expect(b.id).toBe("aqa-51A000000003");
    expect(b.room.name).toBe("Salle 101");
    expect(b.boot_count).toBe(1);
  });
});

describe("SimBoard.handleCommand", () => {
  it("status: report now", () =>
    expect(board().handleCommand(cmd("status"), T0)).toEqual({ id: "c-status", ack: { status: "completed", detail: "" }, due: T0, sendStatus: true }));
  it("restart: silent 20 s, next boot, acked after the restart", () => {
    const b = board();
    const r = b.handleCommand(cmd("restart"), T0);
    expect(r).toMatchObject({ ack: { status: "completed" }, due: T0 + 20, sendStatus: true });
    expect(b.boot_count).toBe(2);
    expect(b.silent(T0 + 10)).toBe(true);
    expect(b.silent(T0 + 20)).toBe(false);
    expect(b.status(T0 + 20, "u09").uptime_s).toBe(0);
    expect(b.status(T0 + 20, "u09").name).toBe(b.room.name); // AQA names the board on first contact
  });
  it("fault: starts it and says until when", () => {
    const b = board();
    const r = b.handleCommand(cmd("fault", { kind: "co2_spike", duration_s: 300 }), T0);
    expect(r).toMatchObject({ ack: { status: "completed" }, due: T0, sendStatus: true });
    expect(r.ack.detail).toContain("co2_spike");
    expect(r.ack.detail).toContain(new Date((T0 + 300) * 1000).toISOString());
    expect(b.fault).toMatchObject({ kind: "co2_spike", ends_at: T0 + 300 });
  });
  it("a second fault replaces the first", () => {
    const b = board();
    b.handleCommand(cmd("fault", { kind: "co2_spike", duration_s: 300 }), T0);
    b.handleCommand(cmd("fault", { kind: "weak_wifi", duration_s: 120 }), T0 + 10);
    expect(b.fault).toMatchObject({ kind: "weak_wifi", ends_at: T0 + 130 });
  });
  it("an invalid fault fails", () =>
    expect(board().handleCommand(cmd("fault", { kind: "fire", duration_s: 300 }), T0).ack.status).toBe("failed"));
  for (const type of ["ota", "wifi", "config", "geohash", "rollback"]) {
    it(`${type}: not supported`, () => {
      const b = board();
      expect(b.handleCommand(cmd(type, { version: "1.0.0" }), T0)).toEqual({
        id: `c-${type}`, ack: { status: "failed", detail: "not supported on a simulated board" }, due: T0, sendStatus: false,
      });
      expect(b.fault).toBeNull();
      expect(b.boot_count).toBe(1);
    });
  }
});

describe("SimBoard under a fault", () => {
  it("offline: silent until the end", () => {
    const b = board();
    b.handleCommand(cmd("fault", { kind: "offline", duration_s: 60 }), T0);
    expect(b.silent(T0 + 30)).toBe(true);
    expect(b.endFaultIfDue(T0 + 59)).toBe(false);
    expect(b.endFaultIfDue(T0 + 60)).toBe(true);
    expect(b.endFaultIfDue(T0 + 61)).toBe(false);
    expect(b.silent(T0 + 60)).toBe(false);
  });
  it("weak Wi-Fi: rssi -90 in status", () => {
    const b = board();
    expect(b.status(T0, "u09").rssi).toBe(ROOMS[2]!.rssi);
    b.handleCommand(cmd("fault", { kind: "weak_wifi", duration_s: 60 }), T0);
    expect(b.status(T0, "u09").rssi).toBe(-90);
  });
  it("silent sensor: its flag drops in status and the metric is muted", () => {
    const b = board();
    b.handleCommand(cmd("fault", { kind: "sensor", metric: "pm25", duration_s: 60 }), T0);
    expect(b.status(T0, "u09").sensors).toEqual({ temperature: true, co2: "simulated", pm: false, sound: true });
    expect(b.muted()).toBe("pm25");
  });
  it("CO₂ spike: boost follows the fault", () => {
    const b = board();
    expect(b.co2Boost(T0)).toBe(0);
    b.handleCommand(cmd("fault", { kind: "co2_spike", duration_s: 300 }), T0);
    expect(b.co2Boost(T0 + 120)).toBe(1600);
  });
});

describe("SimBoard status", () => {
  it("looks like a board's status", () => {
    const s = board().status(T0 + 42, "u09tvw");
    expect(s).toMatchObject({
      uptime_s: 42, boot_count: 1, firmware_version: "sim-1.0.0", ip: "10.51.0.3", ssid: "campus-sim",
      geohash: "u09tvw", sensors: { temperature: true, co2: "simulated", pm: true, sound: true },
      queue: { pending: 0, dropped: 0 },
    });
  });
});

describe("SimBoard queue", () => {
  it("ages queued frames and drops them once sent", () => {
    const b = board();
    b.enqueue(frame(T0));
    b.enqueue(frame(T0 + 15));
    expect(b.batch(T0 + 30).map((f) => f.age_s)).toEqual([30, 15]);
    b.sent(1);
    expect(b.batch(T0 + 30).map((f) => f.t)).toEqual([T0 + 15]);
  });
  it("keeps at most 100 frames, dropping the oldest and counting them", () => {
    const b = board();
    for (let i = 0; i < 105; i++) b.enqueue(frame(T0 + i));
    expect(b.batch(T0 + 200)).toHaveLength(100);
    expect(b.batch(T0 + 200)[0]!.t).toBe(T0 + 5);
    expect(b.status(T0 + 200, null).queue).toEqual({ pending: 100, dropped: 5 });
  });
});
