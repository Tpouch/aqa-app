// Wi-Fi networks saved on the board (firmware >= 2.4.0), in the order it tries
// them, each one with a button to forget it. Older firmware reports no list:
// nothing is shown then.
import { useState } from "react";
import { Button, useConfirm } from "../../components/ui";
import type { DeviceStatus } from "../../../../server/src/types";
import type { Send } from "../device/DevicePage";
import { t } from "../../i18n/dict";

export function SavedNetworks({ status, send }: Readonly<{ status: DeviceStatus | null; send: Send }>) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const saved = status?.saved_ssids;
  if (!Array.isArray(saved)) return null;
  const w = t().card;

  async function forget(ssid: string) {
    if (!await confirm({ title: w.forgetTitle(ssid), body: w.forgetBody, confirmLabel: w.forget })) return;
    setBusy(ssid);
    try { await send("wifi", { forget: ssid }); } finally { setBusy(null); }
  }

  return (
    <section className="cp-wifi" aria-labelledby="cp-wifi-title">
      <h3 id="cp-wifi-title" className="label-caps cp-sub">{w.savedNetworks}{saved.length > 0 && ` (${saved.length})`}</h3>
      {saved.length === 0
        ? <p className="muted small">{w.noSavedNetworks}</p>
        : (
          <ol className="cp-actions">
            {saved.map((ssid) => (
              <li key={ssid} className="cp-wifi-row">
                <span className="cp-wifi-name">
                  {ssid}
                  {ssid === status?.ssid && <span className="tone-good small"> · {w.connected}</span>}
                </span>
                <Button size="sm" variant="ghost" disabled={busy !== null} loading={busy === ssid}
                        onClick={() => forget(ssid)}>
                  {w.forget}<span className="sr-only"> {ssid}</span>
                </Button>
              </li>
            ))}
          </ol>
        )}
      <p className="muted small cp-note">{w.savedHelp}<a href="#/reglages">{w.settings}</a>.</p>
    </section>
  );
}
