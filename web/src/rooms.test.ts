import { describe, expect, it } from "vitest";
import type { DeviceSummary, FrameRow } from "../../server/src/types";
import { chooseDevice, otherAlerts, roomState, sortDevices, visibleDevices } from "./rooms";

const frame = (over: Partial<FrameRow> = {}): FrameRow => ({
  ts: 0, ts_estimated: false, geohash: null, snd: 100, co2: 500, pm25: 5, hum: 50, temp: 21, stale: false, ...over,
});
const board = (over: Partial<DeviceSummary> = {}): DeviceSummary => ({
  id: "aqa-A", name: "A", created_at: 0, last_seen: 0, online: true, status: null, status_at: null,
  latest: frame(), sound_calibration: null, open_alerts: 0, simulated: false, ...over,
});

describe("roomState", () => {
  it("tout va bien : « bon »", () => expect(roomState(board())).toEqual({ tone: "good", word: "bon" }));
  it("donne la pire zone avec sa mesure", () =>
    expect(roomState(board({ latest: frame({ co2: 1480 }) }))).toEqual({ tone: "bad", word: "CO₂ mauvais" }));
  it("le mauvais l'emporte sur l'à-surveiller, quelle que soit la mesure", () =>
    expect(roomState(board({ latest: frame({ co2: 900, temp: 26 }) }))).toEqual({ tone: "bad", word: "Température chaud" }));
  it("à égalité, l'ordre des mesures de la colonne", () =>
    expect(roomState(board({ latest: frame({ co2: 900, pm25: 20 }) }))).toEqual({ tone: "warn", word: "CO₂ aérer" }));
  it("hors ligne passe avant les valeurs, qui sont périmées", () =>
    expect(roomState(board({ online: false, latest: frame({ co2: 1480 }) }))).toEqual({ tone: "off", word: "hors ligne" }));
  it("jamais connectée : en attente, pas en panne", () =>
    expect(roomState(board({ online: false, last_seen: null, latest: null }))).toEqual({ tone: "off", word: "en attente du 1er contact" }));
  it("sans mesure", () => expect(roomState(board({ latest: null }))).toEqual({ tone: "off", word: "aucune mesure" }));
  it("le son brut, sans zones, ne compte pas", () =>
    expect(roomState(board({ latest: frame({ snd: 4000 }) }))).toEqual({ tone: "good", word: "bon" }));
  it("le son calibré compte", () =>
    expect(roomState(board({ sound_calibration: { snd_ref: 100, db_ref: 50 }, latest: frame({ snd: 2000 }) })))
      .toEqual({ tone: "bad", word: "Son fort" }));
});

describe("otherAlerts", () => {
  it("additionne les alertes des autres cartes", () => {
    const list = [board({ id: "a", open_alerts: 2 }), board({ id: "b", open_alerts: 1 }), board({ id: "c" })];
    expect(otherAlerts(list, "b")).toBe(2);
  });
});

describe("sortDevices", () => {
  it("par nom, sans tenir compte de la casse ni des accents, nombres dans l'ordre", () => {
    const names = ["salon", "Chambre", "Étage", "bureau 10", "bureau 9"];
    const list = names.map((name, i) => board({ id: `aqa-${i}`, name }));
    expect(sortDevices(list).map((d) => d.name)).toEqual(["bureau 9", "bureau 10", "Chambre", "Étage", "salon"]);
    expect(list.map((d) => d.name)).toEqual(names); // la liste d'origine ne bouge pas
  });
});

describe("visibleDevices (mode School)", () => {
  const phys = board({ id: "aqa-P", name: "Phys" });
  const sim = board({ id: "aqa-S", name: "Sim", simulated: true });
  it("le mode normal cache les cartes simulées", () => expect(visibleDevices([phys, sim], "normal")).toEqual([phys]));
  it("le mode School montre tout", () => expect(visibleDevices([phys, sim], "school")).toEqual([phys, sim]));
  it("seulement des simulées en mode normal : rien", () => expect(visibleDevices([sim], "normal")).toEqual([]));
});

describe("chooseDevice", () => {
  const phys = board({ id: "aqa-P", name: "Phys" });
  const sim = board({ id: "aqa-S", name: "Sim", simulated: true });
  it("garde la carte choisie si elle est visible", () => expect(chooseDevice([phys, sim], "aqa-S")).toBe(sim));
  it("carte choisie cachée en repassant en normal : la première visible", () =>
    expect(chooseDevice(visibleDevices([phys, sim], "normal"), "aqa-S")).toBe(phys));
  it("aucune carte visible : rien", () => expect(chooseDevice([], "aqa-S")).toBeUndefined());
});
