import { describe, expect, it } from "vitest";
import type { FrameRow } from "../../../../server/src/types";
import { offsetFrom } from "./tempOffset";

const f = (temp: number | null, ts: number) => ({ ts, temp } as FrameRow);

describe("offsetFrom", () => {
  it("compare la mesure brute au thermomètre", () =>
    expect(offsetFrom(f(26.2, 1000), 1010, 0, "21,4")).toEqual({ ok: true, value: -4.8 }));
  it("retire le décalage déjà appliqué par la carte", () =>
    expect(offsetFrom(f(22.4, 1000), 1010, -3.8, "21.4")).toEqual({ ok: true, value: -4.8 }));
  it("donne 0 quand la carte est juste", () =>
    expect(offsetFrom(f(21.4, 1000), 1010, 0, "21.4")).toEqual({ ok: true, value: 0 }));
  it("refuse une mesure absente ou trop ancienne", () => {
    expect(offsetFrom(f(null, 1000), 1010, 0, "21").ok).toBe(false);
    expect(offsetFrom(null, 1010, 0, "21").ok).toBe(false);
    expect(offsetFrom(f(26, 1000), 1121, 0, "21")).toEqual({
      ok: false, error: "Dernière mesure trop ancienne (plus de 2 min) : attends que la carte envoie une mesure.",
    });
  });
  it("refuse une température de référence invalide", () => {
    expect(offsetFrom(f(26, 1000), 1010, 0, "abc")).toEqual({ ok: false, error: "Saisis une température entre −20 et 50 °C." });
    expect(offsetFrom(f(26, 1000), 1010, 0, "80").ok).toBe(false);
  });
  it("refuse un écart de plus de 20 °C", () =>
    expect(offsetFrom(f(45, 1000), 1010, 0, "20")).toEqual({ ok: false, error: "Écart de plus de 20 °C : vérifie la saisie et le capteur." }));
});
