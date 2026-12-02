// @vitest-environment jsdom
// Settings in English: the Wi-Fi and parameter forms say what is wrong before sending.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { DeviceSummary } from "../../../../server/src/types";
import { setLang } from "../../i18n/lang";
import type { Send } from "../device/DevicePage";
import { SettingsPage } from "./SettingsPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mem = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

const board = {
  id: "aqa-24A160B3C8F0", name: "Office", created_at: 0, last_seen: 900, online: true, status_at: 900,
  latest: null, sound_calibration: null, open_alerts: 0,
  status: {
    firmware_version: "9.0.0", hardware_version: 1, uptime_s: 3600, boot_count: 3, rssi: -85, ssid: "home", ip: "192.0.2.10",
    queue: { pending: 0, dropped: 0 }, free_heap: 120000, geohash: "u09tv", parameters: { period_s: 15 },
    sensors: { temperature: true, co2: "SCD41", pm: true, sound: false },
  },
} as unknown as DeviceSummary;

let el: HTMLDivElement;
let root: Root;
let send: Mock<Send>;
beforeEach(() => {
  setLang("en", mem);
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ firmware: [], keys: [] }), { status: 200 }));
  send = vi.fn<Send>(async () => true);
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  act(() => root.render(<SettingsPage device={board} next={null} send={send} reloadDevice={() => {}} onDeleted={() => {}} />));
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
  vi.unstubAllGlobals();
  setLang("fr", mem);
});

const section = (title: string) => {
  const h = [...el.querySelectorAll("h3")].find((x) => x.textContent === title);
  const box = h?.closest("section");
  if (!box) throw new Error(`no section ${title}`);
  return box;
};
const button = (box: HTMLElement, text: string) => {
  const b = [...box.querySelectorAll("button")].find((x) => x.textContent === text);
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
const submit = (box: HTMLElement) => act(() => box.querySelector("form")?.requestSubmit());
const alertText = (box: HTMLElement) => box.querySelector('[role="alert"]')?.textContent;

describe("Settings, Wi-Fi", () => {
  it("shows the current network and its weak signal", () => {
    expect(section("Wi-Fi").textContent).toContain("home · -85 dBm");
  });

  it("asks for 8 characters, then for the enterprise login", () => {
    const wifi = section("Wi-Fi");
    const inputs = () => [...wifi.querySelectorAll("input")];
    type(inputs()[0], "office");
    type(wifi.querySelector('input[type="password"]'), "short");
    submit(wifi);
    expect(wifi.textContent).toContain("A WPA2 password is at least 8 characters long.");

    act(() => button(wifi, "Enterprise (PEAP)").click());
    expect(inputs()).toHaveLength(4);
    type(wifi.querySelector('input[type="password"]'), "");
    submit(wifi);
    expect(wifi.textContent).toContain("Username and password required.");

    act(() => button(wifi, "Show").click());
    expect(wifi.querySelector('input[type="password"]')).toBeNull();
    act(() => button(wifi, "Hide").click());
    expect(send).not.toHaveBeenCalled();
  });
});

describe("Settings, parameters", () => {
  it("needs at least one numeric parameter with a short name", async () => {
    const params = section("Parameters");
    submit(params);
    expect(alertText(params)).toBe("Add at least one parameter.");

    act(() => button(params, "+ Add a row").click());
    const [key, value] = [...params.querySelectorAll("input")];
    type(key, "period_s");
    type(value, "abc");
    submit(params);
    expect(alertText(params)).toBe("“period_s”: a number is expected.");

    type(key, "a_name_too_long_x");
    type(value, "30");
    submit(params);
    expect(alertText(params)).toBe("“a_name_too_long_x”: 15 characters at most.");

    type(key, "period_s");
    await act(async () => { params.querySelector("form")?.requestSubmit(); });
    expect(send).toHaveBeenCalledWith("config", { period_s: 30 });
  });
});

const withStatus = (patch: Partial<NonNullable<DeviceSummary["status"]>>, top: Partial<DeviceSummary> = {}) =>
  ({ ...board, ...top, status: { ...board.status!, ...patch } }) as DeviceSummary;
const rerender = (device: DeviceSummary) =>
  act(() => root.render(<SettingsPage device={device} next={null} send={send} reloadDevice={() => {}} onDeleted={() => {}} />));

describe("Settings, temperature correction", () => {
  it("turns the reference thermometer into an offset", async () => {
    const latest = { ts: Math.floor(Date.now() / 1000), temp: 26.2 };
    vi.stubGlobal("fetch", async (url: string) => new Response(JSON.stringify(
      url.endsWith(`/devices/${board.id}`) ? { ...board, latest } : { firmware: [], keys: [] }), { status: 200 }));
    const box = section("Correct the temperature");
    expect(box.textContent).toContain("Current offset: none");
    type(box.querySelector("input"), "21,4");
    await act(async () => { box.querySelector("form")?.requestSubmit(); });
    expect(send).toHaveBeenCalledWith("config", { temp_offset: -4.8 });
  });

  it("shows the offset in place and warns an older firmware", () => {
    rerender(withStatus({ firmware_version: "2.1.0", parameters: { temp_offset: -4.8 } }));
    const box = section("Correct the temperature");
    expect(box.textContent).toContain("Current offset: -4.8 °C");
    expect(box.textContent).toContain("Needs firmware 2.2.0 or later (the board has v2.1.0)");
    expect(button(box, "Clear")).toBeTruthy();
  });
});

describe("Settings, sound sensor", () => {
  it("asks before stopping it", async () => {
    const box = section("Sound sensor");
    expect(box.textContent).toContain("State: on");
    await act(async () => button(box, "Stop the sound sensor").click());
    expect(send).not.toHaveBeenCalled(); // no confirm provider: the dialog says no
  });

  it("turns it back on in one click", async () => {
    rerender(withStatus({ parameters: { sound_enabled: 0 } }));
    const box = section("Sound sensor");
    expect(box.textContent).toContain("State: stopped");
    await act(async () => button(box, "Turn the sound sensor back on").click());
    expect(send).toHaveBeenCalledWith("config", { sound_enabled: 1 });
  });
});
