import { describe, expect, it } from "vitest";
import type { FirmwareRow } from "../../server/src/types";
import { firmwareFor } from "./firmware";

const row = (version: string, device_id: string | null, generic = false): FirmwareRow =>
  ({ version, size: 1, uploaded_at: 0, generic, device_id, device_name: device_id && "x" });

describe("firmwareFor", () => {
  it("ne garde que les images de la carte, dans l'ordre", () => {
    const list = [row("3", "aqa-A"), row("2", "aqa-B"), row("1", null), row("0", "aqa-A")];
    expect(firmwareFor(list, "aqa-A", false).map((f) => f.version)).toEqual(["3", "0"]);
  });

  it("ajoute les images génériques seulement si la carte garde ses identifiants", () => {
    const list = [row("2.3.0", null, true), row("2.2.0", "aqa-A"), row("2.1.0", "aqa-B")];
    expect(firmwareFor(list, "aqa-A", true).map((f) => f.version)).toEqual(["2.3.0", "2.2.0"]);
    expect(firmwareFor(list, "aqa-A", false).map((f) => f.version)).toEqual(["2.2.0"]);
  });
});
