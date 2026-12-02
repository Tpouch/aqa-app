// @vitest-environment jsdom
// The banner's controls, clicked: day navigation, display, processing and the free range form.
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Range } from "../../range";
import { setLang } from "../../i18n/lang";
import { Banner } from "./Banner";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mem = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

let el: HTMLDivElement;
let root: Root;
beforeEach(() => {
  setLang("en", mem);
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
  setLang("fr", mem);
});

const handlers = () => ({ onRange: vi.fn(), onView: vi.fn(), onSmoothing: vi.fn() });

function show(range: Range, h: ReturnType<typeof handlers>) {
  act(() => root.render(
    <Banner headRef={createRef()} title="CO₂" subtitle="24 h" range={range} onRange={h.onRange} today="2026-11-24"
            view="single" onView={h.onView} onCsv={() => {}} csvDisabled={false} smoothing="band" onSmoothing={h.onSmoothing} />));
}

const button = (text: string) => {
  const b = [...el.querySelectorAll("button")].find((x) => x.textContent === text || x.getAttribute("aria-label") === text);
  if (!b) throw new Error(`no button ${text}`);
  return b;
};
const click = (text: string) => act(() => button(text).click());

function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("Banner controls", () => {
  it("moves one day back, and to today", () => {
    const h = handlers();
    show({ kind: "day", date: "2026-11-20" }, h);
    click("Previous day");
    click("day");
    expect(h.onRange.mock.calls).toEqual([[{ kind: "day", date: "2026-11-19" }], [{ kind: "day", date: "2026-11-24" }]]);
  });

  it("switches the display and the processing", () => {
    const h = handlers();
    show({ kind: "preset", seconds: 86400 }, h);
    click("grid");
    click("1 chart");
    click("raw");
    expect(h.onView.mock.calls).toEqual([["grid"], ["single"]]);
    expect(h.onSmoothing).toHaveBeenCalledWith("raw");
  });

  it("checks the free range before applying it", () => {
    const h = handlers();
    show({ kind: "custom", from: Date.UTC(2026, 0, 1) / 1000, to: Date.UTC(2026, 0, 2) / 1000 }, h);
    click("range…");
    const [from, to] = [...el.querySelectorAll<HTMLInputElement>('input[type="datetime-local"]')];
    if (!from || !to) throw new Error("no date inputs");
    const submit = () => act(() => el.querySelector("form")?.requestSubmit());
    const error = () => el.querySelector('[role="alert"]')?.textContent;

    type(to, "");
    submit();
    expect(error()).toBe("Fill in both dates.");

    type(from, "2026-01-02T10:00");
    type(to, "2026-01-01T10:00");
    submit();
    expect(error()).toBe("The end must be after the start.");

    type(to, "2027-06-01T10:00");
    submit();
    expect(error()).toBe("One year at most.");

    type(to, "2026-01-03T10:00");
    submit();
    expect(h.onRange).toHaveBeenCalledWith(expect.objectContaining({ kind: "custom" }));
    expect(el.querySelector("form")).toBeNull();
  });
});
