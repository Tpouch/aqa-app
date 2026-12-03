// The few server errors written in French (firmware and Wi-Fi command routes in server/src/routes/app.ts),
// shown in English when English is on. Every other server error is already English.
import { getLang } from "./lang";

const RULES: [RegExp, (...m: string[]) => string][] = [
  [/^(.+) ne contient le jeton d'aucune carte \(jeton changé depuis la compilation \?\)\.$/s,
    (v) => `${v} doesn't contain any board's token (token changed since it was built?).`],
  [/^(.+) a été compilée pour (.+), pas pour (.+)\.$/s, (v, a, b) => `${v} was built for ${a}, not for ${b}.`],
  [/^(.+) existe déjà pour (.+) : choisis un autre numéro \(par ex\. (.+)\)\.$/s,
    (v, a, s) => `${v} already exists for ${a}: pick another number (e.g. ${s}).`],
  [/^(.+) existe déjà en image générique : choisis un autre numéro \(par ex\. (.+)\)\.$/s,
    (v, s) => `${v} already exists as a generic image: pick another number (e.g. ${s}).`],
  [/^(.+) est une image générique : (.+) doit d'abord tourner un firmware ≥ 2\.3\.0 compilé avec son \.env \(flash USB ou OTA d’une image propre à la carte\), sinon elle perdrait son jeton\.$/s,
    (v, b) => `${v} is a generic image: ${b} must first run firmware ≥ 2.3.0 built with its .env (USB flash, or OTA of an image built for it), or it would lose its token.`],
  // Wi-Fi command (save_only / forget) on a board that keeps a single network.
  [/^(.+) ne garde qu'un seul réseau Wi-Fi : enregistrer un réseau sans l'essayer ou en oublier un demande le firmware ≥ 2\.4\.0\.$/s,
    (b) => `${b} keeps a single Wi-Fi network: saving a network without trying it, or forgetting one, needs firmware ≥ 2.4.0.`],
];

export function serverError(message: string): string {
  if (getLang() !== "en") return message;
  for (const [re, write] of RULES) {
    const m = re.exec(message);
    if (m) return write(...m.slice(1));
  }
  return message;
}

// Failure reasons of the last ntfy / webhook send (server/src/notify.ts, webhook.ts).
const SEND_RULES: [RegExp, (...m: string[]) => string][] = [
  [/^délai dépassé \((\d+) s\)$/, (n) => `timed out (${n} s)`],
  [/^injoignable : (.*)$/s, (why) => `unreachable: ${why}`],
  [/^erreur interne : (.*)$/s, (why) => `internal error: ${why}`],
  [/^HTTP 3xx \(redirection\)$/, () => "HTTP 3xx (redirect)"],
  [/^HTTP (\d+) : (.*)$/s, (code, why) => `HTTP ${code}: ${why}`],
  [/^aucun sujet configuré$/, () => "no topic set"],
  [/^aucune URL configurée$/, () => "no URL set"],
  [/^aucun secret configuré$/, () => "no secret set"],
  [/^échec : vérifie l'URL et le secret$/, () => "failed: check the URL and the secret"],
  [/^hôte non autorisé \((.*)\)$/, (what) => `host not allowed (${what})`],
];

export function sendError(message: string): string {
  if (getLang() !== "en") return message;
  for (const [re, write] of SEND_RULES) {
    const m = re.exec(message);
    if (m) return write(...m.slice(1));
  }
  return message;
}
