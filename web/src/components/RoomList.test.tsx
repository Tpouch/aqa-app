import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DeviceSummary } from "../../../server/src/types";
import { RoomList } from "./RoomList";

const board = (id: string, name: string, open_alerts = 0) =>
  ({ id, name, online: true, latest: null, sound_calibration: null, open_alerts }) as unknown as DeviceSummary;

describe("RoomList", () => {
  const html = renderToStaticMarkup(
    <RoomList devices={[board("aqa-A", "Chambre"), board("aqa-B", "Salon", 1)]} current="aqa-A" onPick={() => {}} />);

  it("une ligne par pièce, la pièce affichée marquée", () => {
    expect(html).toContain("Chambre");
    expect(html).toContain("Salon");
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
  });
  it("montre les alertes en cours d'une autre pièce, avec un texte lisible", () => {
    expect(html).toContain("▲ 1");
    expect(html).toContain("1 alerte en cours");
  });
});

describe("RoomList, carte simulée", () => {
  it("marque la carte simulée, pas la physique", () => {
    const sim = { ...board("aqa-S", "Labo"), simulated: true } as DeviceSummary;
    const out = renderToStaticMarkup(<RoomList devices={[board("aqa-A", "Chambre"), sim]} current="aqa-A" onPick={() => {}} />);
    expect(out.match(/simulée/g)).toHaveLength(1);
    expect(out.indexOf("simulée")).toBeGreaterThan(out.indexOf("Labo"));
  });
});

describe("RoomList, nom long", () => {
  it("le nom est dans son propre bloc tronquable, l'étiquette simulée reste à côté", () => {
    const sim = { ...board("aqa-S", "Amphithéâtre Turing du bâtiment B"), simulated: true } as DeviceSummary;
    const out = renderToStaticMarkup(<RoomList devices={[sim]} current="aqa-S" onPick={() => {}} />);
    expect(out).toMatch(/<span class="room-label">Amphithéâtre Turing du bâtiment B<\/span><span class="sim-tag">simulée<\/span>/);
  });
});
