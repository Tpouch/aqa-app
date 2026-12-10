import { useState } from "react";
import { FAULT_KINDS, METRICS, type FaultKind, type Metric } from "../../../../server/src/types";
import { Button } from "../../components/ui";
import { t } from "../../i18n/dict";
import type { Send } from "../device/DevicePage";

const MINUTES = [2, 5, 10, 15] as const;

/** Body of a `fault` command: the metric only for a silent sensor. */
export function faultParams(kind: FaultKind, minutes: number, metric: Metric): { kind: FaultKind; duration_s: number; metric?: Metric } {
  return kind === "sensor" ? { kind, duration_s: minutes * 60, metric } : { kind, duration_s: minutes * 60 };
}

// School mode: put a simulated board in a fault, through the same command path as a real board.
export function FaultForm({ send }: Readonly<{ send: Send }>) {
  const [kind, setKind] = useState<FaultKind>("co2_spike");
  const [metric, setMetric] = useState<Metric>("co2");
  const [minutes, setMinutes] = useState<number>(5);
  const [busy, setBusy] = useState(false);
  const d = t().card.fault;
  return (
    <form className="cp-fault" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      try { await send("fault", faultParams(kind, minutes, metric)); } finally { setBusy(false); }
    }}>
      <label>
        <span>{d.kind}</span>
        <select className="input" value={kind} onChange={(e) => setKind(e.target.value as FaultKind)}>
          {FAULT_KINDS.map((k) => <option key={k} value={k}>{d.kinds[k]}</option>)}
        </select>
      </label>
      {kind === "sensor" && (
        <label>
          <span>{d.metric}</span>
          <select className="input" value={metric} onChange={(e) => setMetric(e.target.value as Metric)}>
            {METRICS.map((m) => <option key={m} value={m}>{t().metrics[m]}</option>)}
          </select>
        </label>
      )}
      <label>
        <span>{d.duration}</span>
        <select className="input" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
          {MINUTES.map((m) => <option key={m} value={m}>{d.minutes(m)}</option>)}
        </select>
      </label>
      <Button type="submit" variant="primary" disabled={busy} loading={busy}>{d.submit}</Button>
      <p className="muted small">{d.note}</p>
    </form>
  );
}
