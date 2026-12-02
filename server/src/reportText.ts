// Sentences of the report (bilan), in French or English, from its numbers. Pure:
// the same text will go into the weekly ntfy summary (French, the default).
// The words themselves live in i18n/fr.ts and i18n/en.ts.
import { reportDict, type Moment, type ReportDict } from "./i18n/dict.js";
import { localClock } from "./localtime.js";
import { ZONES, type Band } from "./zones.js";
import type { AirTime, Comparison, DeviceReport, Metric, MetricPeriod, MetricReport, ReportKind, ReportLang, Tone } from "./types.js";

/** No-break space: before units, "%" and ":" so "22 h" never wraps on a phone. */
export const NBSP = "\u00a0";

export function fmtNum(v: number, decimals = 0, lang: ReportLang = "fr"): string {
  return v.toLocaleString(reportDict(lang).locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((100 * part) / whole) : 0);

// ---- verdict

export function airTone(air: AirTime): Tone | null {
  if (air.measured_s === 0) return null;
  const good = air.good_s / air.measured_s;
  const bad = air.bad_s / air.measured_s;
  if (bad >= 0.15 || good < 0.5) return "bad";
  if (bad >= 0.03 || good < 0.8) return "warn";
  return "good";
}

function airRest(t: ReportDict, tone: Tone, air: AirTime): string {
  const g = t.pc(pct(air.good_s, air.measured_s));
  const b = pct(air.bad_s, air.measured_s);
  if (tone === "good") return t.verdict.good(g);
  if (tone === "warn") return t.verdict.warn(g, b >= 1 ? t.pc(b) : null);
  return air.bad_s / air.measured_s >= 0.15 ? t.verdict.mostlyBad(t.pc(b)) : t.verdict.rarelyGood(g);
}

/** `measured_s`: time with any measurement, air or comfort. */
export function verdict(
  kind: ReportKind, inProgress: boolean, air: AirTime, measured_s: number, lang: ReportLang = "fr",
): DeviceReport["verdict"] {
  const t = reportDict(lang);
  const w = t.words[kind];
  const tone = airTone(air);
  if (tone === null) {
    const line = measured_s > 0 ? t.verdict.noAir(w.this) : t.verdict.noReadings(w.this);
    return { tone, ...line };
  }
  const head = w[tone] + (inProgress ? t.verdict.soFar : "");
  return { tone, head, rest: airRest(t, tone, air) };
}

// ---- comparison with the previous period

const badSeconds = (p: MetricPeriod) => (p.zones ?? []).reduce((s, z) => (z.tone === "bad" ? s + z.seconds : s), 0);

export function comparison(
  metric: Metric, kind: ReportKind, cur: MetricPeriod, prev: MetricPeriod, prevElapsed: number, lang: ReportLang = "fr",
): Comparison | null {
  if (!cur.zones || cur.measured_s === 0) return null;
  const t = reportDict(lang);
  const { last, lastIn } = t.words[kind];
  if (!prev.zones || prevElapsed <= 0 || prev.measured_s < 0.1 * prevElapsed) {
    return { trend: null, text: t.compare.notEnough(lastIn) };
  }
  const label = t.avoid[metric];
  const c = pct(badSeconds(cur), cur.measured_s);
  const p = pct(badSeconds(prev), prev.measured_s);
  const now = c === 0 ? t.compare.never(label) : t.compare.share(t.pc(c), label);
  if (c === p) return { trend: "same", text: t.compare.same(last, now) };
  return c < p
    ? { trend: "better", text: t.compare.better(last, now, t.pc(p)) }
    : { trend: "worse", text: t.compare.worse(last, now, t.pc(p)) };
}

// ---- takeaways ("À retenir")

export interface TakeawayInput {
  kind: ReportKind;
  tz: string;
  tone: Tone | null; // verdict tone
  elapsed_s: number;
  measured_s: number;
  metrics: MetricReport[];
  dayHourCo2: Map<string, (number | null)[]>; // local date → 24 hourly CO₂ means
  alerts: DeviceReport["alerts"];
  lang?: ReportLang; // default French
}

const limit = (bands: readonly Band[], tone: "warn" | "bad") => bands.find((_, i) => bands[i + 1]?.tone === tone)!.to!;

/** Night before 6 h, morning before noon, afternoon before 18 h, then evening. */
const momentAt = (t: ReportDict, h: number): Moment => t.moments[Math.min(3, Math.floor(h / 6))] ?? t.moments[3];

function adviceAt(t: ReportDict, h: number): string {
  if (h >= 21 || h < 6) return t.advice[0];
  if (h < 10) return t.advice[1];
  return t.advice[2];
}

interface Habit { hour: number; hits: number; days: number; sum: number }

/** The hour of day when CO₂ most often reaches `threshold`, with how often. */
function habitHour(days: Map<string, (number | null)[]>, threshold: number): Habit | null {
  let best: Habit | null = null;
  for (let h = 0; h < 24; h++) {
    let hits = 0, measured = 0, sum = 0;
    for (const cells of days.values()) {
      const v = cells[h];
      if (v === null || v === undefined) continue;
      measured++;
      if (v >= threshold) { hits++; sum += v; }
    }
    if (!best || hits > best.hits || (hits === best.hits && sum > best.sum)) best = { hour: h, hits, days: measured, sum };
  }
  return best;
}

/** The hour of day when CO₂ most often reaches a zone, if it is a habit. */
function co2Habit(days: Map<string, (number | null)[]>, lang: ReportLang): string | null {
  const t = reportDict(lang);
  for (const tone of ["bad", "warn"] as const) {
    const threshold = limit(ZONES.co2, tone);
    const best = habitHour(days, threshold);
    if (!best || best.hits < 3 || best.hits / best.days < 0.5) continue;
    return t.co2Habit({
      bad: tone === "bad",
      almost: best.hits / best.days >= 0.8,
      ppm: `${fmtNum(threshold, 0, lang)}${NBSP}ppm`,
      moment: momentAt(t, best.hour),
      hour: t.hour(best.hour),
      advice: adviceAt(t, best.hour),
    });
  }
  return null;
}

function comfortIssue(metrics: MetricReport[], lang: ReportLang): string | null {
  const t = reportDict(lang);
  let worst: { share: number; text: string } | null = null;
  for (const m of metrics) {
    if (m.metric !== "temp" && m.metric !== "hum") continue;
    const p = m.current;
    if (!p.zones || p.measured_s === 0) continue;
    const bands = ZONES[m.metric];
    for (const [i, z] of p.zones.entries()) {
      const share = z.seconds / p.measured_s;
      const write = t.comfort[z.word];
      if (z.tone !== "bad" || !write || share < 0.25 || (worst && share <= worst.share)) continue;
      const lim = i === 0 ? bands[0]!.to! : bands[i - 1]!.to!;
      worst = { share, text: write(t.pc(Math.round(share * 100)), fmtNum(lim, 0, lang)) };
    }
  }
  return worst?.text ?? null;
}

const PEAK_ZONES: Partial<Record<Metric, readonly Band[]>> = { co2: ZONES.co2, pm25: ZONES.pm25 };

function worstMoment(metrics: MetricReport[], tz: string, lang: ReportLang): string | null {
  let pick: { metric: Metric; max: { v: number; ts: number }; bad: number; ratio: number } | null = null;
  for (const m of metrics) {
    const max = m.current.max;
    const top = PEAK_ZONES[m.metric]?.[0]?.to;
    if (typeof top !== "number" || !max || max.v < top) continue;
    const bad = m.current.measured_s ? badSeconds(m.current) / m.current.measured_s : 0;
    const ratio = max.v / top;
    if (!pick || bad > pick.bad || (bad === pick.bad && ratio > pick.ratio)) pick = { metric: m.metric, max, bad, ratio };
  }
  const t = reportDict(lang);
  const peak = pick && t.peakName[pick.metric];
  if (!pick || !peak) return null;
  const { v, ts } = pick.max;
  const day = new Intl.DateTimeFormat(t.locale, { timeZone: tz, weekday: "long", day: "numeric", month: "long" })
    .format(new Date(ts * 1000));
  const value = `${fmtNum(Math.round(v), 0, lang)}${NBSP}${peak.unit}`;
  return t.worstMoment(value, peak.name, day, t.hour(localClock(tz)(ts).hour));
}

export function durationText(seconds: number, lang: ReportLang = "fr"): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const day = reportDict(lang).dayUnit;
  if (d) return h ? `${d}${NBSP}${day} ${h}${NBSP}h` : `${d}${NBSP}${day}`;
  if (h) return m ? `${h}${NBSP}h ${m}${NBSP}min` : `${h}${NBSP}h`;
  return `${m}${NBSP}min`;
}

function gaps(elapsed: number, measured: number, lang: ReportLang): string | null {
  const missing = elapsed - measured;
  if (missing < 7200 || missing <= 0.1 * elapsed) return null;
  return reportDict(lang).gaps(durationText(missing, lang));
}

function alertsText(kind: ReportKind, a: DeviceReport["alerts"], lang: ReportLang): string {
  const t = reportDict(lang);
  const list = a.by_kind
    .map((k) => {
      const label = t.alertLabel(k.kind, k.label);
      return k.count > 1 ? `${label} ×${k.count}` : label;
    })
    .join(", ");
  return t.alerts({ current: a.current, previous: a.previous, list, words: t.words[kind] });
}

export function takeaways(input: TakeawayInput): string[] {
  if (input.measured_s === 0) return [];
  const lang = input.lang ?? "fr";
  const out = [
    co2Habit(input.dayHourCo2, lang),
    comfortIssue(input.metrics, lang),
    worstMoment(input.metrics, input.tz, lang),
    gaps(input.elapsed_s, input.measured_s, lang),
    alertsText(input.kind, input.alerts, lang),
  ].filter((s): s is string => s !== null).slice(0, 3);
  if (out.length < 2 && input.tone === "good") out.push(reportDict(lang).nothingElse);
  return out;
}
