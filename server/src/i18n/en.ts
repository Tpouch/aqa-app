// English text of the report (bilan). Same shape as fr.ts.
import type { AlertKind } from "../types.js";
import type { ReportDict, Words } from "./dict.js";

const NBSP = " ";

// English names of the alert catalog (server/src/alerts.ts keeps the French ones).
const ALERT: Record<AlertKind, string> = {
  co2_high: "High CO₂", pm25_high: "Fine particles", temp_low: "Too cold", temp_high: "Too hot",
  hum_low: "Air too dry", hum_high: "Air too humid", snd_high: "Loud noise", offline: "Board offline",
};

function before(current: number, previous: number, w: Words): string {
  if (previous > 0) return `, against ${previous} ${w.lastIn}`;
  if (current > 0) return `, against none ${w.lastIn}`;
  return "";
}

export const en: ReportDict = {
  locale: "en-GB",
  pc: (n) => `${n}%`,
  hour: (h) => `${h}:00`,
  dayUnit: "d",
  words: {
    week: { good: "Good week", warn: "Average week", bad: "Bad week", this: "this week", last: "last week", lastIn: "last week" },
    month: { good: "Good month", warn: "Average month", bad: "Bad month", this: "this month", last: "last month", lastIn: "last month" },
    custom: { good: "Good period", warn: "Average period", bad: "Bad period", this: "over the period", last: "the previous period", lastIn: "in the previous period" },
  },
  verdict: {
    noAir: (period) => ({ head: "No air readings", rest: ` ${period}: no CO₂ or fine particles, only comfort.` }),
    noReadings: (period) => ({ head: "No readings", rest: ` ${period}: the board may have been offline.` }),
    soFar: " so far",
    good: (g) => `: the air was good ${g} of the time.`,
    warn: (g, b) => (b === null ? `: the air was good ${g} of the time.` : `: the air was good ${g} of the time, and bad ${b}.`),
    mostlyBad: (b) => `: the air was bad ${b} of the time.`,
    rarelyGood: (g) => `: the air was only good ${g} of the time.`,
  },
  compare: {
    notEnough: (lastIn) => `Not enough readings ${lastIn} to compare.`,
    never: (label) => `never ${label}`,
    share: (pc, label) => `${pc} of the time ${label}`,
    same: (last, now) => `Same as ${last}: ${now}.`,
    better: (last, now, prev) => `Better than ${last}: ${now}, against ${prev}.`,
    worse: (last, now, prev) => `Worse than ${last}: ${now}, against ${prev}.`,
  },
  avoid: { co2: "in the bad zone", pm25: "in the bad zone", temp: "out of comfort", hum: "out of comfort", snd: "with loud sound" },
  moments: [
    { every: "every night", often: "at night" }, { every: "every morning", often: "in the morning" },
    { every: "every afternoon", often: "in the afternoon" }, { every: "every evening", often: "in the evening" },
  ],
  advice: ["ventilate before going to bed", "ventilate as soon as you wake up", "ventilate a little before"],
  co2Habit: ({ bad, almost, ppm, moment, hour, advice }) => {
    const when = `around ${hour}: ${advice}.`;
    const verb = bad ? "goes over" : "rises above";
    return almost ? `CO₂ ${verb} ${ppm} almost ${moment.every} ${when}` : `CO₂ often ${verb} ${ppm} ${moment.often} ${when}`;
  },
  comfort: {
    froid: (p, lim) => `It was too cold ${p} of the time (below ${lim}${NBSP}°C): turn the heating up a little.`,
    chaud: (p, lim) => `It was too hot ${p} of the time (above ${lim}${NBSP}°C): turn the heating down or close the shutters on the sunny side.`,
    sec: (p, lim) => `The air was too dry ${p} of the time (below ${lim}%): ventilate for shorter periods or use a humidifier.`,
    humide: (p, lim) => `The air was too humid ${p} of the time (above ${lim}%): ventilate for 10 minutes after a shower or cooking.`,
  },
  peakName: { co2: { name: "CO₂", unit: "ppm" }, pm25: { name: "fine particles", unit: "µg/m³" } },
  worstMoment: (value, name, day, hour) => `Worst moment: ${value} of ${name} on ${day} around ${hour}.`,
  gaps: (duration) => `No readings for ${duration}: check that the board stays plugged in and connected.`,
  alertLabel: (kind, label) => ALERT[kind] ?? label,
  alerts: ({ current, previous, list, words }) => {
    const tail = before(current, previous, words);
    if (current === 0) return `No alerts ${words.this}${tail}.`;
    const noun = current > 1 ? "alerts" : "alert";
    return `${current} ${noun} ${words.this} (${list})${tail}.`;
  },
  nothingElse: "Nothing else to report: keep it up.",
};
