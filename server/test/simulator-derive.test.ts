import { describe, expect, it } from "vitest";
import { deriveFrame, pickLagged, type SourceFrame } from "../src/simulator/derive.js";
import { ROOMS, simId, type RoomProfile } from "../src/simulator/rooms.js";

const src = (over: Partial<SourceFrame> = {}): SourceFrame =>
  ({ ts: 1000, co2: 800, pm25: 10, temp: 21, hum: 50, snd: 100, ...over });
const room: RoomProfile = {
  name: "Test", co2: { scale: 1.5, offset: 30 }, pm25: { scale: 2, offset: 1 }, temp: { offset: 1.24 },
  hum: { offset: -5 }, snd: { scale: 0.5 }, lag_s: 120, noise: 0.05, rssi: -60,
};
const calm = { rng: () => 0.5, stale: false, mute: null, co2Boost: 0 };

describe("simId", () => {
  it("numbers the boards from 1 in hex", () => {
    expect(simId(1)).toBe("aqa-51A000000001");
    expect(simId(10)).toBe("aqa-51A00000000A");
  });
});

describe("ROOMS", () => {
  it("ten rooms with distinct names", () => {
    expect(ROOMS).toHaveLength(10);
    expect(new Set(ROOMS.map((r) => r.name)).size).toBe(10);
  });
});

describe("pickLagged", () => {
  const frames = [src({ ts: 100 }), src({ ts: 200 }), src({ ts: 300 })];
  it("takes the frame closest to the moment", () => expect(pickLagged(frames, 290)?.ts).toBe(300));
  it("a tie goes to the older frame", () => expect(pickLagged(frames, 250)?.ts).toBe(200));
  it("nothing to pick from", () => expect(pickLagged([], 250)).toBeNull());
});

describe("deriveFrame", () => {
  it("applies the room profile and rounds like the firmware", () => {
    const f = deriveFrame(room, src(), 5000, calm);
    expect(f).toEqual({ t: 5000, age_s: 0, co2: 1230, pm25: 21, temp: 22.2, hum: 45, snd: 50, stale: false });
  });
  it("clamps an absurd CO₂", () => expect(deriveFrame(room, src({ co2: 9000 }), 5000, calm).co2).toBe(5000));
  it("a missing source value stays missing", () => expect(deriveFrame(room, src({ pm25: null }), 5000, calm).pm25).toBeNull());
  it("a muted sensor sends nothing", () => expect(deriveFrame(room, src(), 5000, { ...calm, mute: "co2" }).co2).toBeNull());
  it("adds the CO₂ spike before clamping", () =>
    expect(deriveFrame(room, src(), 5000, { ...calm, co2Boost: 1500 }).co2).toBe(2730));
  it("carries stale", () => expect(deriveFrame(room, src(), 5000, { ...calm, stale: true }).stale).toBe(true));
  it("adds noise, bounded by the room's level", () => {
    const hi = deriveFrame(room, src(), 5000, { ...calm, rng: () => 0.999 }).co2!;
    const lo = deriveFrame(room, src(), 5000, { ...calm, rng: () => 0 }).co2!;
    expect(hi).toBeGreaterThan(1230);
    expect(lo).toBeLessThan(1230);
  });
});
