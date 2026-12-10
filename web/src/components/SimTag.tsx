import type { DeviceSummary } from "../../../server/src/types";
import { t } from "../i18n/dict";

/** "simulée" after a simulated board's name (School mode); nothing for a physical board. */
export function SimTag({ device }: { readonly device: Pick<DeviceSummary, "simulated"> }) {
  return device.simulated ? <span className="sim-tag">{t().rooms.simulated}</span> : null;
}
