// @vitest-environment jsdom
// Wi-Fi settings: several saved networks on firmware >= 2.4.0, the old single network before.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { DeviceSummary } from "../../../../server/src/types";
import { setLang } from "../../i18n/lang";
import type { Send } from "../device/DevicePage";
import { SettingsPage } from "./SettingsPage";

const asked = vi.hoisted(() => ({ last: null as null | { title: string; confirmLabel: string } }));
vi.mock("../../components/ui", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../components/ui")>(),
  useConfirm: () => async (o: { title: string; confirmLabel: string }) => { asked.last = o; return true; },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mem = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

const board = (patch: Record<string, unknown>) => ({
  id: "aqa-24A160B3C8F0", name: "Office", created_at: 0, last_seen: 900, online: true, status_at: 900,
  latest: null, sound_calibration: null, open_alerts: 0,
  status: {
    firmware_version: "2.4.0", hardware_version: 1, uptime_s: 3600, boot_count: 3, rssi: -61, ssid: "home", ip: "192.0.2.10",
    queue: { pending: 0, dropped: 0 }, free_heap: 120000, geohash: "u09tv", parameters: {},
    sensors: { temperature: true, co2: "SCD41", pm: true, sound: true }, ...patch,
  },
}) as unknown as DeviceSummary;

let el: HTMLDivElement;
let root: Root;
let send: Mock<Send>;
const render = (d: DeviceSummary) =>
  act(() => root.render(<SettingsPage device={d} next={null} send={send} reloadDevice={() => {}} onDeleted={() => {}} />));
beforeEach(() => {
  setLang("en", mem);
  asked.last = null;
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ firmware: [], keys: [] }), { status: 200 }));
  send = vi.fn<Send>(async () => true);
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

const wifi = () => {
  const box = [...el.querySelectorAll("h3")].find((x) => x.textContent === "Wi-Fi")?.closest("section");
  if (!box) throw new Error("no Wi-Fi section");
  return box;
};
const button = (text: string) => {
  const b = [...wifi().querySelectorAll("button")].find((x) => x.textContent === text);
  if (!b) throw new Error(`no button ${text}`);
  return b;
};
function type(input: Element | null | undefined, value: string) {
  if (!(input instanceof HTMLInputElement)) throw new Error("no input");
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const checkbox = () => wifi().querySelector<HTMLInputElement>('input[type="checkbox"]');
const fill = (ssid: string, password: string) => {
  type(wifi().querySelector("input"), ssid);
  type(wifi().querySelector('input[type="password"]'), password);
};
const submit = () => act(async () => { wifi().querySelector("form")?.requestSubmit(); });

describe("Settings, Wi-Fi with saved networks (firmware 2.4.0)", () => {
  beforeEach(() => render(board({ saved_ssids: ["home"] })));

  it("saves a network without trying it", async () => {
    act(() => checkbox()?.click());
    expect(button("Save network")).toBeTruthy();
    fill("Office 5G", "longenough");
    await submit();
    expect(asked.last?.title).toBe("Save “Office 5G” without trying it?");
    expect(send).toHaveBeenCalledWith("wifi", { ssid: "Office 5G", password: "longenough", save_only: true });
  });

  it("tries a network as before when the box is not ticked", async () => {
    expect(checkbox()?.checked).toBe(false);
    fill("Office 5G", "longenough");
    await submit();
    expect(asked.last?.confirmLabel).toBe("Change network");
    expect(send).toHaveBeenCalledWith("wifi", { ssid: "Office 5G", password: "longenough" });
  });

  it("sends save_only with enterprise credentials too", async () => {
    act(() => button("Enterprise (PEAP)").click());
    act(() => checkbox()?.click());
    const [ssid, username] = [...wifi().querySelectorAll("input:not([type=checkbox])")];
    type(ssid, "eduroam");
    type(username, "me");
    type(wifi().querySelector('input[type="password"]'), "secret");
    await submit();
    expect(send).toHaveBeenCalledWith("wifi", { ssid: "eduroam", eap_username: "me", eap_password: "secret", save_only: true });
  });

  it("says the reset forgets every saved network", async () => {
    await act(async () => button("Forget all saved networks").click());
    expect(asked.last?.title).toBe("Forget all saved networks?");
    expect(send).toHaveBeenCalledWith("wifi", { reset: true });
  });
});

describe("Settings, Wi-Fi on firmware < 2.4.0 (no saved_ssids)", () => {
  beforeEach(() => render(board({ firmware_version: "2.3.0" })));

  it("offers neither save_only nor the multi-network reset", async () => {
    expect(checkbox()).toBeNull();
    expect(wifi().textContent).not.toContain("Save without trying");
    await act(async () => button("Go back to the firmware's Wi-Fi").click());
    expect(asked.last?.title).toBe("Go back to the firmware's Wi-Fi?");
    expect(send).toHaveBeenCalledWith("wifi", { reset: true });
  });
});
