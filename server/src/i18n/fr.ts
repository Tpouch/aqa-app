// French text of the report (bilan). The default language: the weekly ntfy
// summary is written with it too.
import type { ReportDict, Words } from "./dict.js";

/** No-break space: before units, "%" and ":" so "22 h" never wraps on a phone. */
const NBSP = " ";
const C = `${NBSP}:`;

function before(current: number, previous: number, w: Words): string {
  if (previous > 0) return `, contre ${previous} ${w.last}`;
  if (current > 0) return `, contre aucune ${w.last}`;
  return "";
}

export const fr: ReportDict = {
  locale: "fr-FR",
  pc: (n) => `${n}${NBSP}%`,
  hour: (h) => `${h}${NBSP}h`,
  dayUnit: "j",
  words: {
    week: { good: "Bonne semaine", warn: "Semaine moyenne", bad: "Mauvaise semaine", this: "cette semaine", last: "la semaine dernière", lastIn: "la semaine dernière" },
    month: { good: "Bon mois", warn: "Mois moyen", bad: "Mauvais mois", this: "ce mois-ci", last: "le mois dernier", lastIn: "le mois dernier" },
    custom: { good: "Bonne période", warn: "Période moyenne", bad: "Mauvaise période", this: "sur la période", last: "la période précédente", lastIn: "la période précédente" },
  },
  verdict: {
    noAir: (period) => ({ head: "Pas de mesure de l'air", rest: ` ${period}${C} ni CO₂ ni particules fines, seulement le confort.` }),
    noReadings: (period) => ({ head: "Pas de mesure", rest: ` ${period}${C} la carte était peut-être hors ligne.` }),
    soFar: " pour l'instant",
    good: (g) => `${C} l'air a été bon ${g} du temps.`,
    warn: (g, b) => (b === null ? `${C} l'air a été bon ${g} du temps.` : `${C} l'air a été bon ${g} du temps, et mauvais ${b}.`),
    mostlyBad: (b) => `${C} l'air a été mauvais ${b} du temps.`,
    rarelyGood: (g) => `${C} l'air n'a été bon que ${g} du temps.`,
  },
  compare: {
    notEnough: (lastIn) => `Pas assez de mesures ${lastIn} pour comparer.`,
    never: (label) => `jamais ${label}`,
    share: (pc, label) => `${pc} du temps ${label}`,
    same: (last, now) => `Comme ${last}${C} ${now}.`,
    better: (last, now, prev) => `Mieux que ${last}${C} ${now}, contre ${prev}.`,
    worse: (last, now, prev) => `Moins bien que ${last}${C} ${now}, contre ${prev}.`,
  },
  avoid: { co2: "en zone mauvaise", pm25: "en zone mauvaise", temp: "hors confort", hum: "hors confort", snd: "avec un son fort" },
  moments: [
    { every: "chaque nuit", often: "la nuit" }, { every: "chaque matin", often: "le matin" },
    { every: "chaque après-midi", often: "l'après-midi" }, { every: "chaque soir", often: "le soir" },
  ],
  advice: ["aère avant de dormir", "aère dès le réveil", "aère un peu avant"],
  co2Habit: ({ bad, almost, ppm, moment, hour, advice }) => {
    const when = `vers ${hour}${C} ${advice}.`;
    if (bad) return almost ? `Le CO₂ dépasse ${ppm} presque ${moment.every} ${when}` : `Le CO₂ dépasse souvent ${ppm} ${moment.often} ${when}`;
    return almost
      ? `Le CO₂ passe au-dessus de ${ppm} presque ${moment.every} ${when}`
      : `Le CO₂ passe souvent au-dessus de ${ppm} ${moment.often} ${when}`;
  },
  comfort: {
    froid: (p, lim) => `Il a fait trop froid ${p} du temps (moins de ${lim}${NBSP}°C)${C} monte un peu le chauffage.`,
    chaud: (p, lim) => `Il a fait trop chaud ${p} du temps (plus de ${lim}${NBSP}°C)${C} baisse le chauffage ou ferme les volets côté soleil.`,
    sec: (p, lim) => `L'air a été trop sec ${p} du temps (moins de ${lim}${NBSP}%)${C} aère moins longtemps ou utilise un humidificateur.`,
    humide: (p, lim) => `L'air a été trop humide ${p} du temps (plus de ${lim}${NBSP}%)${C} aère 10 minutes après la douche ou la cuisine.`,
  },
  peakName: { co2: { name: "CO₂", unit: "ppm" }, pm25: { name: "particules fines", unit: "µg/m³" } },
  worstMoment: (value, name, day, hour) => `Pire moment${C} ${value} de ${name} le ${day} vers ${hour}.`,
  gaps: (duration) => `Pas de mesure pendant ${duration}${C} vérifie que la carte reste branchée et connectée.`,
  // The alert catalog (server/src/alerts.ts) is already in French.
  alertLabel: (_kind, label) => label,
  alerts: ({ current, previous, list, words }) => {
    const tail = before(current, previous, words);
    if (current === 0) return `Aucune alerte ${words.this}${tail}.`;
    const noun = current > 1 ? "alertes" : "alerte";
    return `${current} ${noun} ${words.this} (${list})${tail}.`;
  },
  nothingElse: `Rien d'autre à signaler${C} continue comme ça.`,
};
