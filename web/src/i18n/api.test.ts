// The API layer asks for the report in the active language and shows the
// French failure reasons of ntfy / the webhook in it.
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../api";
import { setLang } from "./lang";

const mem = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
afterEach(() => { setLang("fr", mem); vi.unstubAllGlobals(); });

function stubFetch(body: unknown, status = 200) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push(`${init?.method ?? "GET"} ${url}`);
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  });
  return calls;
}

describe("api in English", () => {
  it("asks for the report in the active language", async () => {
    const report = { metrics: [], alerts: { current: 0, previous: 0, by_kind: [] } };
    const calls = stubFetch(report);
    await api.report("aqa-1", { from: 0, to: 1, prevFrom: 0, kind: "week" }, "Europe/Paris");
    setLang("en", mem);
    await api.report("aqa-1", { from: 0, to: 1, prevFrom: 0, kind: "week" }, "Europe/Paris");
    expect(calls[0]).toContain("lang=fr");
    expect(calls[1]).toContain("lang=en");
  });

  it("translates the last send failure of ntfy and the webhook", async () => {
    setLang("en", mem);
    stubFetch({ enabled: true, last: { at: 1, ok: false, error: "délai dépassé (5 s)" } });
    expect((await api.notify()).last?.error).toBe("timed out (5 s)");
    expect((await api.testWebhook()).last?.error).toBe("timed out (5 s)");
    stubFetch({ enabled: false, last: null });
    expect((await api.webhook()).last).toBeNull();
  });

  it("translates the board journal", async () => {
    setLang("en", mem);
    const calls = stubFetch({ events: [
      { id: 1, ts: 1, kind: "weak_signal", level: "warn", message: "Signal Wi-Fi faible (-82 dBm)" },
      { id: 2, ts: 2, kind: "reconnect", level: "info", message: "Reconnectée après 3 j 4 h sans contact" },
    ] });
    const { events } = await api.events("aqa-1", 50);
    expect(calls[0]).toBe("GET /api/v1/devices/aqa-1/events?limit=50");
    expect(events.map((e) => e.message)).toEqual(["Weak Wi-Fi signal (-82 dBm)", "Reconnected after 3 d 4 h without contact"]);
  });

  it("names alert rules and alerts in English", async () => {
    setLang("en", mem);
    const rule = { kind: "co2_high", label: "CO₂ élevé", unit: "ppm", metric: "co2", enabled: true, threshold: 1400, duration_s: 600 };
    let calls = stubFetch({ rules: [rule] });
    expect((await api.alertRules()).rules[0]?.label).toBe("High CO₂");
    expect((await api.resetAlertRules()).rules[0]?.label).toBe("High CO₂");
    expect(calls).toEqual(["GET /api/v1/alert-rules", "POST /api/v1/alert-rules/reset"]);

    calls = stubFetch(rule);
    expect((await api.updateAlertRule("co2_high", { threshold: 1200 })).label).toBe("High CO₂");
    expect(calls).toEqual(["PATCH /api/v1/alert-rules/co2_high"]);

    calls = stubFetch({ open: [rule], history: [rule] });
    const page = await api.alerts("aqa-1");
    expect([page.open[0]?.label, page.history[0]?.label]).toEqual(["High CO₂", "High CO₂"]);
    await api.alerts("aqa-1", 500);
    await api.alerts("aqa-1", 500, 7);
    expect(calls).toEqual([
      "GET /api/v1/devices/aqa-1/alerts",
      "GET /api/v1/devices/aqa-1/alerts?before=500",
      "GET /api/v1/devices/aqa-1/alerts?before=500&before_id=7",
    ]);
  });

  it("translates send failures after saving or testing", async () => {
    setLang("en", mem);
    stubFetch({ enabled: true, last: { at: 1, ok: false, error: "aucun sujet configuré" } });
    expect((await api.updateNotify({ enabled: true })).last?.error).toBe("no topic set");
    expect((await api.testNotify()).last?.error).toBe("no topic set");
    expect((await api.updateWebhook({ enabled: true })).last?.error).toBe("no topic set");
  });

  it("translates the French server errors", async () => {
    setLang("en", mem);
    stubFetch({ error: "v2.0.0 a été compilée pour aqa-1, pas pour aqa-2." }, 400);
    await expect(api.devices()).rejects.toThrow("v2.0.0 was built for aqa-1, not for aqa-2.");
  });
});
