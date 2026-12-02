import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CommandRow, DeviceSummary } from "../../../../server/src/types";
import { CardPage } from "./CardPage";

const board = (over: Partial<DeviceSummary>) => ({
  id: "aqa-24A160B3C8F0", name: "Bureau", created_at: 0, last_seen: null, online: false, status: null, status_at: null,
  latest: null, sound_calibration: null, open_alerts: 0, ...over,
}) as DeviceSummary;
const html = (d: DeviceSummary) => renderToStaticMarkup(
  <CardPage id={d.id} device={d} commands={[]} commandsError={null} reload={() => {}} send={async () => true} now={1000} />);

describe("CardPage, carte jamais connectée", () => {
  it("dit qu'elle attend son premier contact et rappelle les étapes", () => {
    const out = html(board({}));
    expect(out).toContain("en attente du premier contact");
    expect(out).not.toContain("hors ligne");
    expect(out).toContain("DEVICE_TOKEN");
    expect(out).toContain("Nouveau jeton");
  });
  it("une carte déjà vue sans rapport d'état garde le message habituel", () => {
    const out = html(board({ last_seen: 900 }));
    expect(out).toContain("hors ligne");
    expect(out).toMatch(/Aucun rapport d(&#x27;|')état reçu/);
  });
});

describe("CardPage in English", () => {
  it("reads in English", async () => {
    const { setLang } = await import("../../i18n/lang");
    const mem = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
    setLang("en", mem);
    try {
      const fresh = html(board({}));
      for (const s of ["waiting for first contact", "New token", "refresh status", "Restart", "Roll back to the previous firmware", "No pending command"]) {
        expect(fresh).toContain(s);
      }
      const seen = html(board({ last_seen: 900 }));
      expect(seen).toContain("No status report received");
      expect(seen).not.toMatch(/Redémarrer|Aucun|actualiser|Journal/);
    } finally {
      setLang("fr", mem);
    }
  });
});

describe("CardPage, commandes en cours", () => {
  const cmd = (over: Partial<CommandRow>): CommandRow => ({
    id: "c1", type: "restart", params: {}, state: "pending", progress: 0, detail: null, created_at: 900, sent_at: null, ...over,
  }) as CommandRow;
  const page = (commands?: CommandRow[], commandsError: string | null = null) => renderToStaticMarkup(
    <CardPage id="aqa-1" device={board({ last_seen: 900 })} commands={commands} commandsError={commandsError} reload={() => {}} send={async () => true} now={1000} />);

  it("liste les commandes non terminées, avec la progression d'une mise à jour", () => {
    const out = page([
      cmd({ id: "c1", state: "pending" }),
      cmd({ id: "c2", type: "ota", params: { version: "2.1.0" }, state: "in_progress", progress: 40, detail: "téléchargement" }),
      cmd({ id: "c3", state: "completed" }),
    ]);
    expect(out).toContain("En attente");
    expect(out).toMatch(/annuler/i);
    expect(out).toContain("Mise à jour du firmware 2.1.0");
    expect(out).toContain('aria-valuenow="40"');
    expect(out).toContain("· téléchargement");
    expect(out.match(/<li/g)?.length).toBeGreaterThan(1);
  });
  it("dit quand la liste n'a pas pu être chargée", () => {
    expect(page(undefined, "réseau coupé")).toContain('role="alert"');
    expect(page()).not.toContain('role="alert"');
  });
});
