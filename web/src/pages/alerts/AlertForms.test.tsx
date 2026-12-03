// @vitest-environment jsdom
// The alert forms in English: they say what is wrong before saving, and send
// only valid settings.
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AlertRule } from "../../../../server/src/types";
import { setLang } from "../../i18n/lang";
import { NotifySection } from "./NotifySection";
import { RuleList } from "./RuleList";
import { WebhookSection } from "./WebhookSection";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mem = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

const notify = { enabled: false, server: "https://ntfy.sh", topic: "", token_set: false, notify_close: false, last: null };
const webhook = { enabled: false, url: "", secret_set: false, notify_close: false, last: null, allowed_hosts: ["hermes.example.com"] };
const rule: AlertRule = {
  kind: "co2_high", label: "CO₂ élevé", unit: "ppm", metric: "co2", enabled: true, threshold: 1400, duration_s: 600,
  defaults: { enabled: true, threshold: 1400, duration_s: 600 },
};

let el: HTMLDivElement;
let root: Root;
let calls: { method: string; url: string; body: unknown }[];

// Answers like the server: the settings, the patch applied, a failed test send,
// and a threshold out of range.
function server() {
  calls = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    if (url.endsWith("/test")) return json({ ...notify, last: { at: 1, ok: false, error: "délai dépassé (5 s)" } });
    if (url.startsWith("/api/v1/notify")) return json({ ...notify, ...body });
    if (url.startsWith("/api/v1/webhook")) return json({ ...webhook, ...body, secret_set: Boolean(body?.secret) });
    if (url.startsWith("/api/v1/alert-rules/")) {
      return body.threshold > 5000 ? json({ error: "threshold must be between 400 and 5000" }, 400) : json({ ...rule, ...body });
    }
    return json({});
  });
}

beforeEach(() => {
  setLang("en", mem);
  server();
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
  vi.unstubAllGlobals();
  setLang("fr", mem);
});

async function show(node: ReactNode) {
  await act(async () => { root.render(node); });
  await act(async () => {});
}
const button = (text: string) => {
  const b = [...el.querySelectorAll("button")].find((x) => x.textContent === text);
  if (!b) throw new Error(`no button ${text}`);
  return b;
};
const input = (selector: string) => {
  const i = el.querySelector(selector);
  if (!(i instanceof HTMLInputElement)) throw new Error(`no input ${selector}`);
  return i;
};
function type(i: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    set?.call(i, value);
    i.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const submit = () => act(async () => { el.querySelector("form")?.requestSubmit(); });
const sent = (method: string) => calls.filter((c) => c.method === method);

describe("ntfy settings", () => {
  it("checks the server and the topic, then saves", async () => {
    await show(<NotifySection now={1000} />);
    await act(async () => button("send a test").click());
    expect(el.textContent).toContain("Pick a topic to send a test.");

    type(input('input[type="url"]'), "ntfy.sh");
    type(input('input[placeholder="aqa-…"]'), "my topic!");
    await submit();
    expect(el.textContent).toContain("A full address is expected, for example https://ntfy.sh.");
    expect(el.textContent).toContain("Letters, digits, - and _ only (64 at most).");

    type(input('input[type="url"]'), "https://ntfy.sh");
    type(input('input[placeholder="aqa-…"]'), "");
    act(() => input('input[type="checkbox"]').click());
    await submit();
    expect(el.textContent).toContain("Pick a topic to turn notifications on.");
    expect(sent("PATCH")).toHaveLength(0);

    act(() => button("random").click());
    await submit();
    expect(sent("PATCH")[0]?.body).toMatchObject({ enabled: true });

    await act(async () => button("send a test").click());
    expect(sent("POST").map((c) => c.url)).toEqual(["/api/v1/notify/test"]);
    expect(el.textContent).toContain("timed out (5 s)");
  });
});

describe("webhook settings", () => {
  it("needs a listed host and a long enough secret", async () => {
    await show(<WebhookSection now={1000} />);
    const url = () => input('input[type="url"]');
    const secret = () => input('input[autocomplete="new-password"]');

    type(url(), "hermes");
    await submit();
    expect(el.textContent).toContain("A full address is expected");

    type(url(), "https://elsewhere.example.org/hook");
    type(secret(), "short");
    await submit();
    expect(el.textContent).toContain("This host isn't in WEBHOOK_ALLOWED_HOSTS.");
    expect(el.textContent).toContain("16 characters at least.");

    type(url(), "https://hermes.example.com/webhooks/aqa");
    type(secret(), "");
    act(() => input('input[type="checkbox"]').click());
    await submit();
    expect(el.textContent).toContain("A secret is required");
    expect(sent("PATCH")).toHaveLength(0);

    type(secret(), "0123456789abcdef0123");
    await submit();
    expect(sent("PATCH")[0]?.body).toMatchObject({ enabled: true, url: "https://hermes.example.com/webhooks/aqa" });
  });
});

describe("alert rule form", () => {
  it("checks the threshold and duration, and explains an out-of-range threshold", async () => {
    let rules: AlertRule[] | null = [rule];
    const onChange = (next: AlertRule[] | null | ((rs: AlertRule[] | null) => AlertRule[] | null)) => {
      rules = typeof next === "function" ? next(rules) : next;
    };
    await show(<RuleList rules={[rule]} error={null} calibrated onChange={onChange} />);
    act(() => button("CO₂ élevé").click());
    const [threshold, minutes] = [...el.querySelectorAll<HTMLInputElement>("form input")];
    if (!threshold || !minutes) throw new Error("no rule form");

    type(threshold, "abc");
    type(minutes, "999");
    await submit();
    expect(el.textContent).toContain("A number is expected.");
    expect(el.textContent).toContain("Between 1 and 240 minutes.");

    type(threshold, "9000");
    type(minutes, "10");
    await submit();
    expect(el.textContent).toContain("Between 400 and 5000 ppm.");

    type(threshold, "1200.5");
    await submit();
    expect(sent("PATCH").at(-1)?.body).toEqual({ threshold: 1200.5, duration_s: 600 });
    expect(rules?.[0]?.threshold).toBe(1200.5);
  });
});
