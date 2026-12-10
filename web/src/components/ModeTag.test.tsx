import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { setMode } from "../mode";
import { ModeTag } from "./ModeTag";

const mem = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
afterEach(() => setMode("normal", mem));

describe("ModeTag", () => {
  it("affiche SCHOOL en mode School", () => {
    setMode("school", mem);
    expect(renderToStaticMarkup(<ModeTag />)).toContain("SCHOOL");
  });
  it("n'affiche rien en mode normal", () => {
    setMode("normal", mem);
    expect(renderToStaticMarkup(<ModeTag />)).toBe("");
  });
});
