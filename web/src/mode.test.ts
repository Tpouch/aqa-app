// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { getMode, readMode, setMode } from "./mode";

const throwing = {
  getItem: () => { throw new Error("denied"); },
  setItem: () => { throw new Error("denied"); },
  removeItem: () => { throw new Error("denied"); },
};
const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};

afterEach(() => setMode("normal", mem()));

describe("mode School", () => {
  it("vaut normal par défaut", () => expect(readMode({ getItem: () => null })).toBe("normal"));
  it("relit School", () => expect(readMode({ getItem: () => "school" })).toBe("school"));
  it("ignore une valeur inconnue", () => expect(readMode({ getItem: () => "other" })).toBe("normal"));
  it("survit à un stockage qui lève", () => {
    expect(readMode(throwing)).toBe("normal");
    expect(() => setMode("school", throwing)).not.toThrow();
    expect(getMode()).toBe("school");
    expect(document.documentElement.dataset.mode).toBe("school");
  });
  it("garde le choix sous aqa-mode", () => {
    const s = mem();
    setMode("school", s);
    expect(s.m.get("aqa-mode")).toBe("school");
  });
});
