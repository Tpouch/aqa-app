// Shape of the report's text in one language. The sentences live in fr.ts and
// en.ts; reportText.ts only picks which one to say from the numbers.
import type { AlertKind, Metric, ReportKind, ReportLang } from "../types.js";
import { en } from "./en.js";
import { fr } from "./fr.js";

/** `lastIn`: "last week" in a sentence such as "not enough readings ___". */
export interface Words { good: string; warn: string; bad: string; this: string; last: string; lastIn: string }
export interface Moment { every: string; often: string }
export interface Line { head: string; rest: string }

export interface ReportDict {
  locale: string;
  /** "42 %": French puts a no-break space before "%" and ":", English none. */
  pc: (n: number) => string;
  hour: (h: number) => string;
  dayUnit: string;
  words: Record<ReportKind, Words>;
  verdict: {
    noAir: (period: string) => Line;
    noReadings: (period: string) => Line;
    soFar: string;
    good: (good: string) => string;
    warn: (good: string, bad: string | null) => string;
    mostlyBad: (bad: string) => string;
    rarelyGood: (good: string) => string;
  };
  compare: {
    notEnough: (lastIn: string) => string;
    never: (label: string) => string;
    share: (pc: string, label: string) => string;
    same: (last: string, now: string) => string;
    better: (last: string, now: string, prev: string) => string;
    worse: (last: string, now: string, prev: string) => string;
  };
  avoid: Record<Metric, string>;
  /** Night (0–6 h), morning, afternoon, evening. */
  moments: readonly [Moment, Moment, Moment, Moment];
  /** Before going to bed, after waking up, a little before. */
  advice: readonly [string, string, string];
  co2Habit: (h: { bad: boolean; almost: boolean; ppm: string; moment: Moment; hour: string; advice: string }) => string;
  /** Keyed by the zone words of server/src/zones.ts. */
  comfort: Record<string, (pc: string, lim: string) => string>;
  peakName: Partial<Record<Metric, { name: string; unit: string }>>;
  worstMoment: (value: string, name: string, day: string, hour: string) => string;
  gaps: (duration: string) => string;
  alertLabel: (kind: AlertKind, label: string) => string;
  alerts: (a: { current: number; previous: number; list: string; words: Words }) => string;
  nothingElse: string;
}

const DICTS: Record<ReportLang, ReportDict> = { fr, en };

export const reportDict = (lang: ReportLang): ReportDict => DICTS[lang];
