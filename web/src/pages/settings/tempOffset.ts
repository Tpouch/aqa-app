import type { FrameRow } from "../../../../server/src/types";
import { t } from "../../i18n/dict";
import { MAX_AGE_S } from "./calibration";

/** Largest offset the firmware accepts, in °C (EPITECH_ESP32 docs/api.md). */
export const MAX_OFFSET = 20;

export type OffsetResult = { ok: true; value: number } | { ok: false; error: string };

// The board already adds `current` to what it sends: undo it to get the raw
// reading, then pick the offset that makes it match the reference thermometer.
export function offsetFrom(latest: FrameRow | null, now: number, current: number, refInput: string): OffsetResult {
  if (latest?.temp == null) return { ok: false, error: t().settings.noRecentTemp };
  if (now - latest.ts > MAX_AGE_S) return { ok: false, error: t().settings.tooOld };
  const trimmed = refInput.trim().replace(",", ".");
  const ref = trimmed === "" ? Number.NaN : Number(trimmed);
  if (!Number.isFinite(ref) || ref < -20 || ref > 50) return { ok: false, error: t().settings.refRange };
  const offset = Math.round((ref - (latest.temp - current)) * 10) / 10;
  if (Math.abs(offset) > MAX_OFFSET) return { ok: false, error: t().settings.offsetRange(MAX_OFFSET) };
  return { ok: true, value: offset === 0 ? 0 : offset };
}
