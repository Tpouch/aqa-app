import { describe, expect, it } from "vitest";
import { co2SpikeBoost, faultFromCommand, randomFault, type Fault } from "../src/simulator/faults.js";

describe("faultFromCommand", () => {
  it("reads a sensor fault with its metric", () =>
    expect(faultFromCommand({ kind: "sensor", metric: "co2", duration_s: 300 }, 1000))
      .toEqual({ kind: "sensor", metric: "co2", started_at: 1000, ends_at: 1300 }));
  it("reads an offline fault without metric", () =>
    expect(faultFromCommand({ kind: "offline", duration_s: 60 }, 0)).toEqual({ kind: "offline", metric: null, started_at: 0, ends_at: 60 }));
  it("an unknown kind is no fault", () => expect(faultFromCommand({ kind: "fire", duration_s: 300 }, 0)).toBeNull());
  it("a sensor fault needs its metric", () => expect(faultFromCommand({ kind: "sensor", duration_s: 300 }, 0)).toBeNull());
  it("a duration out of bounds is no fault", () => expect(faultFromCommand({ kind: "offline", duration_s: 30 }, 0)).toBeNull());
});

describe("co2SpikeBoost", () => {
  const spike: Fault = { kind: "co2_spike", metric: null, started_at: 1000, ends_at: 1300 };
  it("rises over a minute, holds, then falls", () => {
    expect(co2SpikeBoost(spike, 1000)).toBe(0);
    expect(co2SpikeBoost(spike, 1030)).toBe(800);
    expect(co2SpikeBoost(spike, 1060)).toBe(1600);
    expect(co2SpikeBoost(spike, 1150)).toBe(1600);
    expect(co2SpikeBoost(spike, 1270)).toBe(800);
    expect(co2SpikeBoost(spike, 1300)).toBe(0);
  });
  it("nothing outside the fault, or for another kind", () => {
    expect(co2SpikeBoost(spike, 999)).toBe(0);
    expect(co2SpikeBoost(spike, 1400)).toBe(0);
    expect(co2SpikeBoost({ ...spike, kind: "offline" }, 1150)).toBe(0);
  });
  it("a one-minute spike peaks in the middle and stays under the cap", () => {
    const short: Fault = { ...spike, ends_at: 1060 };
    expect(co2SpikeBoost(short, 1030)).toBe(800);
    for (let t = 1000; t <= 1060; t += 5) expect(co2SpikeBoost(short, t)).toBeLessThanOrEqual(1600);
  });
});

describe("randomFault", () => {
  const base = { now: 5000, everyMin: 15, tickS: 15 };
  it("most ticks, nothing", () => expect(randomFault({ ...base, faulty: [false, false], rng: () => 0.99 })).toBeNull());
  it("fires on the first free board, shortest duration, when the dice say so", () =>
    expect(randomFault({ ...base, faulty: [false, false], rng: () => 0 }))
      .toEqual({ index: 0, fault: { kind: "offline", metric: null, started_at: 5000, ends_at: 5120 } }));
  it("never more than two boards in a fault", () =>
    expect(randomFault({ ...base, faulty: [true, true, false], rng: () => 0 })).toBeNull());
  it("never picks a board already in a fault", () =>
    expect(randomFault({ ...base, faulty: [true, false, false], rng: () => 0 })?.index).toBe(1));
  it("a sensor fault gets a metric", () => {
    // rng: fire, board, kind index 1 (sensor), metric, duration
    const seq = [0, 0, 0.3, 0.5, 0.999];
    const f = randomFault({ ...base, faulty: [false], rng: () => seq.shift()! });
    expect(f?.fault.kind).toBe("sensor");
    expect(f?.fault.metric).not.toBeNull();
    expect(f!.fault.ends_at - f!.fault.started_at).toBe(600);
  });
});
