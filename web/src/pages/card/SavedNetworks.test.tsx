// @vitest-environment jsdom
// Saved Wi-Fi networks on the card page (firmware >= 2.4.0).
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { DeviceStatus, DeviceSummary } from "../../../../server/src/types";
import { setLang } from "../../i18n/lang";
import type { Send } from "../device/DevicePage";
import { CardPage } from "./CardPage";
import { SavedNetworks } from "./SavedNetworks";

const answer = vi.hoisted(() => ({ yes: true }));
vi.mock("../../components/ui", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../components/ui")>(),
  useConfirm: () => async () => answer.yes,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mem = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

const baseStatus: DeviceStatus = {
  t: null, firmware_version: "2.4.0", hardware_version: 1, uptime_s: 3600, boot_count: 3, rssi: -61, ssid: "Maison",
  ip: "192.0.2.10", queue: { pending: 0, dropped: 0 }, free_heap: 120000, geohash: "u09tv", parameters: {},
  sensors: { temperature: true, co2: "SCD41", pm: true, sound: true }, last_command_id: null,
};
const status = (saved?: string[]): DeviceStatus => ({ ...baseStatus, ...(saved ? { saved_ssids: saved } : {}) });
const board = (s: DeviceStatus) => ({
  id: "aqa-24A160B3C8F0", name: "Bureau", created_at: 0, last_seen: 900, online: true, status: s, status_at: 900,
  latest: null, sound_calibration: null, open_alerts: 0,
}) as DeviceSummary;
const page = (s: DeviceStatus) => renderToStaticMarkup(
  <CardPage id="aqa-24A160B3C8F0" device={board(s)} commands={[]} commandsError={null} reload={() => {}} send={async () => true} now={1000} />);

afterEach(() => setLang("fr", mem));

describe("CardPage, réseaux Wi-Fi enregistrés", () => {
  it("liste les réseaux dans l'ordre, marque celui en cours, avec un bouton Oublier chacun", () => {
    const out = page(status(["Maison", "ASK4 WiFi"]));
    expect(out).toContain("Réseaux Wi-Fi enregistrés (2)");
    const list = out.slice(out.indexOf("<ol"), out.indexOf("</ol>"));
    expect(list.indexOf("Maison")).toBeGreaterThan(-1);
    expect(list.indexOf("ASK4 WiFi")).toBeGreaterThan(list.indexOf("Maison"));
    expect(list.match(/connectée/g)).toHaveLength(1);
    expect(list.indexOf("connectée")).toBeLessThan(list.indexOf("ASK4 WiFi"));
    expect(out.match(/Oublier<span class="sr-only">/g)).toHaveLength(2);
  });

  it("dit quand aucun réseau n'est enregistré", () => {
    const out = page(status([]));
    expect(out).toContain("Aucun : la carte utilise le réseau de son .env.");
    expect(out).not.toContain("Oublier");
  });

  it("ne montre rien pour un firmware sans saved_ssids (< 2.4.0)", () => {
    const out = page(status());
    expect(out).not.toContain("Réseaux Wi-Fi enregistrés");
    expect(out).not.toContain("Oublier");
  });

  it("in English", () => {
    setLang("en", mem);
    const out = page(status(["Maison"]));
    for (const s of ["Saved Wi-Fi networks (1)", "connected", "Forget", "To add one: "]) expect(out).toContain(s);
    expect(out).not.toMatch(/Oublier|enregistrés/);
  });
});

describe("SavedNetworks, oublier", () => {
  let el: HTMLDivElement;
  let root: Root;
  let send: Mock<Send>;
  beforeEach(() => {
    answer.yes = true;
    send = vi.fn<Send>(async () => true);
    el = document.createElement("div");
    document.body.append(el);
    root = createRoot(el);
    act(() => root.render(<SavedNetworks status={status(["Maison", "ASK4 WiFi"])} send={send} />));
  });
  afterEach(() => { act(() => root.unmount()); el.remove(); });

  const forgetButton = (ssid: string) => {
    const b = [...el.querySelectorAll("button")].find((x) => x.textContent === `Oublier ${ssid}`);
    if (!b) throw new Error(`no button for ${ssid}`);
    return b;
  };

  it("envoie la commande forget une fois confirmée", async () => {
    await act(async () => forgetButton("ASK4 WiFi").click());
    expect(send).toHaveBeenCalledWith("wifi", { forget: "ASK4 WiFi" });
  });

  it("n'envoie rien si on annule", async () => {
    answer.yes = false;
    await act(async () => forgetButton("Maison").click());
    expect(send).not.toHaveBeenCalled();
  });
});
