import type { NotifyLast } from "../../../../server/src/types";
import { t } from "../../i18n/dict";
import { lastSendText } from "./notify";

const TEXT_CLASS = { good: undefined, bad: "tone-bad" } as const;

// "Dernier envoi : réussi · auj. 14:02", under the ntfy and webhook forms.
export function LastSend({ last, now }: Readonly<{ last: NotifyLast | null; now: number }>) {
  const status = lastSendText(last, now);
  return (
    <p className="al-notify-status small" aria-live="polite">
      <span className="muted">{t().alerts.lastSend}</span>
      {status.tone && <span className={`tone-${status.tone}`} aria-hidden>{status.tone === "good" ? "● " : "▲ "}</span>}
      <span className={status.tone ? TEXT_CLASS[status.tone] : "muted"}>{status.text}</span>
    </p>
  );
}
