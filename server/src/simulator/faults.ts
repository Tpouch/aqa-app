// Faults of a simulated board: from a `fault` command, or drawn at random.
import { FAULT_KINDS, METRICS, type FaultKind, type Metric } from "../types.js";

export interface Fault {
  kind: FaultKind;
  metric: Metric | null; // the silent sensor, for kind "sensor"
  started_at: number;
  ends_at: number;
}

const SPIKE_PEAK = 1600; // ppm added at the top of a CO₂ spike
const SPIKE_RAMP_S = 60;
const RANDOM_MIN_S = 120;
const RANDOM_MAX_S = 600;
const MAX_FAULTY = 2;

const isKind = (k: unknown): k is FaultKind => (FAULT_KINDS as readonly unknown[]).includes(k);
const isMetric = (m: unknown): m is Metric => (METRICS as readonly unknown[]).includes(m);

/** The fault a command asks for, or null when its params are not a valid fault (same rules as the server). */
export function faultFromCommand(params: Record<string, unknown>, now: number): Fault | null {
  const { kind, metric, duration_s: d } = params;
  if (!isKind(kind) || typeof d !== "number" || !Number.isInteger(d) || d < 60 || d > 3600) return null;
  if (kind === "sensor" ? !isMetric(metric) : metric !== undefined) return null;
  return { kind, metric: kind === "sensor" ? (metric as Metric) : null, started_at: now, ends_at: now + d };
}

/** ppm a CO₂ spike adds at `now`: up over a minute, held, down over the last minute. */
export function co2SpikeBoost(f: Fault, now: number): number {
  if (f.kind !== "co2_spike" || now < f.started_at || now > f.ends_at) return 0;
  const rate = SPIKE_PEAK / SPIKE_RAMP_S;
  return Math.round(Math.min(SPIKE_PEAK, rate * (now - f.started_at), rate * (f.ends_at - now)));
}

/**
 * Maybe a new random fault this tick: on average one every `everyMin` minutes
 * across the fleet, never on a board already in a fault, at most two at once.
 */
export function randomFault(o: {
  now: number; faulty: boolean[]; rng: () => number; everyMin: number; tickS: number;
}): { index: number; fault: Fault } | null {
  if (o.rng() >= o.tickS / (o.everyMin * 60)) return null;
  const free = o.faulty.flatMap((f, i) => (f ? [] : [i]));
  if (free.length === 0 || o.faulty.length - free.length >= MAX_FAULTY) return null;
  const index = free[Math.floor(o.rng() * free.length)]!;
  const kind = FAULT_KINDS[Math.floor(o.rng() * FAULT_KINDS.length)]!;
  const metric = kind === "sensor" ? METRICS[Math.floor(o.rng() * METRICS.length)]! : null;
  const duration = RANDOM_MIN_S + Math.round(o.rng() * (RANDOM_MAX_S - RANDOM_MIN_S));
  return { index, fault: { kind, metric, started_at: o.now, ends_at: o.now + duration } };
}
