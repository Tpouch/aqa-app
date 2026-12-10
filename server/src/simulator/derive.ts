// A simulated reading: the physical board's reading at `now - lag`, reshaped
// by the room's profile, with noise, clamped and rounded like the firmware.
import type { Metric } from "../types.js";
import type { RoomProfile } from "./rooms.js";

export interface SourceFrame {
  ts: number;
  co2: number | null; pm25: number | null; temp: number | null; hum: number | null; snd: number | null;
}

/** A frame as the board API takes it (POST /frames). */
export interface SimFrame {
  t: number; age_s: number;
  co2: number | null; pm25: number | null; temp: number | null; hum: number | null; snd: number | null;
  stale: boolean;
}

/** The source frame closest to `at`; on a tie, the older one. */
export function pickLagged(frames: SourceFrame[], at: number): SourceFrame | null {
  let best: SourceFrame | null = null;
  for (const f of frames) {
    if (!best) { best = f; continue; }
    const d = Math.abs(f.ts - at), bd = Math.abs(best.ts - at);
    if (d < bd || (d === bd && f.ts < best.ts)) best = f;
  }
  return best;
}

// Noise span (full width at noise = 1), valid range and decimals per metric.
const SPEC: Record<Metric, { span: number; min: number; max: number; decimals: number }> = {
  co2: { span: 400, min: 400, max: 5000, decimals: 0 },
  pm25: { span: 10, min: 0, max: 500, decimals: 0 },
  temp: { span: 1, min: -10, max: 50, decimals: 1 },
  hum: { span: 5, min: 0, max: 100, decimals: 1 },
  snd: { span: 100, min: 0, max: 4095, decimals: 0 },
};

export function deriveFrame(room: RoomProfile, src: SourceFrame, now: number, o: {
  rng: () => number; stale: boolean; mute: Metric | null; co2Boost: number;
}): SimFrame {
  const shaped: Record<Metric, (v: number) => number> = {
    co2: (v) => v * room.co2.scale + room.co2.offset + o.co2Boost,
    pm25: (v) => v * room.pm25.scale + room.pm25.offset,
    temp: (v) => v + room.temp.offset,
    hum: (v) => v + room.hum.offset,
    snd: (v) => v * room.snd.scale,
  };
  const value = (m: Metric): number | null => {
    const v = src[m];
    if (v === null || m === o.mute) return null;
    const s = SPEC[m];
    const noisy = shaped[m](v) + (o.rng() - 0.5) * 2 * room.noise * s.span;
    const k = 10 ** s.decimals;
    return Math.round(Math.min(s.max, Math.max(s.min, noisy)) * k) / k;
  };
  return {
    t: now, age_s: 0,
    co2: value("co2"), pm25: value("pm25"), temp: value("temp"), hum: value("hum"), snd: value("snd"),
    stale: o.stale,
  };
}
