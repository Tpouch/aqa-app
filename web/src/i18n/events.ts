// Board journal lines are stored in French with their values inside the text
// (server/src/events.ts, routes/app.ts, routes/device.ts). In English, each line
// is rebuilt from its kind and those values; anything unrecognised stays as stored.
import { COMMAND_TYPES, type CommandType, type EventRow } from "../../../server/src/types";
import { getLang } from "./lang";
import { commandLabel } from "./vocab";

const SENSOR: Record<string, string> = {
  "température/humidité": "Temperature/humidity", "CO₂": "CO₂", "PM2.5": "PM2.5", son: "Sound",
};

// "12 min", "2 h 5 min", "3 j 4 h" (server/src/events.ts span()).
const span = (s: string) => s.replace(/(\d) j\b/, "$1 d");

const isCommand = (type: string): type is CommandType => (COMMAND_TYPES as readonly string[]).includes(type);

const STATE: Record<string, string> = { "envoyée": "sent", "terminée": "completed", "en échec": "failed" };

function sensor(m: RegExpExecArray): string | null {
  const name = SENSOR[m[1] ?? ""];
  if (!name) return null;
  return `${name} sensor ${m[2] === "détecté" ? "detected" : "not detected"}`;
}

function command(m: RegExpExecArray): string | null {
  const type = m[1] ?? "";
  if (!isCommand(type)) return null;
  const why = m[3] ? `: ${m[3]}` : "";
  return `${commandLabel(type)} ${STATE[m[2] ?? ""]}${why}`;
}

/** Per kind: the French line, and how to write it in English from its parts. */
type Rule = readonly [RegExp, (m: RegExpExecArray) => string | null];
const SENSOR_RULE: Rule = [/^Capteur (.+?) (non détecté|détecté)$/, sensor];
const RULES: Record<string, Rule> = {
  first_contact: [/^Premier contact avec le serveur$/, () => "First contact with the server"],
  reconnect: [/^Reconnectée après (.+) sans contact$/, (m) => `Reconnected after ${span(m[1] ?? "")} without contact`],
  boot: [/^Démarrage n°(\d+) \(firmware (.+)\)$/, (m) => `Boot #${m[1]} (firmware ${m[2]})`],
  firmware: [/^Firmware /, (m) => m.input],
  sensor_lost: SENSOR_RULE,
  sensor_found: SENSOR_RULE,
  frames_dropped: [/^(\d+) mesure\(s\) perdue\(s\) : file pleine après une longue coupure$/,
    (m) => `${m[1]} reading(s) lost: queue full after a long outage`],
  weak_signal: [/^Signal Wi-Fi faible \((-?\d+) dBm\)$/, (m) => `Weak Wi-Fi signal (${m[1]} dBm)`],
  command: [/^Commande (\S+) (envoyée|terminée|en échec)(?: : (.*))?$/s, command],
};

function english(kind: string, msg: string): string | null {
  const rule = RULES[kind];
  const m = rule?.[0].exec(msg);
  return rule && m ? rule[1](m) : null;
}

export function eventText(e: Pick<EventRow, "kind" | "message">): string {
  if (getLang() !== "en") return e.message;
  return english(e.kind, e.message) ?? e.message;
}
