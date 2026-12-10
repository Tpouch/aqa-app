import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DeviceSummary } from "../../../../server/src/types";
import { CardPage } from "./CardPage";
import { faultParams } from "./FaultForm";

const board = (over: Partial<DeviceSummary>) => ({
  id: "aqa-51A000000001", name: "Amphi A", created_at: 0, last_seen: 900, online: true, status: null, status_at: null,
  latest: null, sound_calibration: null, open_alerts: 0, simulated: false, ...over,
}) as DeviceSummary;
const html = (d: DeviceSummary) => renderToStaticMarkup(
  <CardPage id={d.id} device={d} commands={[]} commandsError={null} reload={() => {}} send={async () => true} now={1000} />);

describe("faultParams", () => {
  it("a silent sensor names its metric", () =>
    expect(faultParams("sensor", 5, "co2")).toEqual({ kind: "sensor", duration_s: 300, metric: "co2" }));
  it("other faults have no metric", () =>
    expect(faultParams("offline", 2, "co2")).toEqual({ kind: "offline", duration_s: 120 }));
});

describe("CardPage, simulation block", () => {
  it("shows on a simulated board, with the alert note", () => {
    const out = html(board({ simulated: true }));
    expect(out).toContain("Déclencher la panne");
    expect(out).toContain("moins de 8 minutes");
    for (const k of ["Hors ligne", "Capteur muet", "Pic de CO₂", "Wi-Fi faible"]) expect(out).toContain(k);
  });
  it("never on a physical board", () => expect(html(board({ id: "aqa-24A160B3C8F0" }))).not.toContain("Déclencher la panne"));
  it("reads in English", async () => {
    const { setLang } = await import("../../i18n/lang");
    const mem = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    setLang("en", mem);
    try {
      const out = html(board({ simulated: true }));
      for (const s of ["Trigger the fault", "Silent sensor", "CO₂ spike", "Weak Wi-Fi", "shorter than about 8 minutes"]) expect(out).toContain(s);
    } finally {
      setLang("fr", mem);
    }
  });
});
