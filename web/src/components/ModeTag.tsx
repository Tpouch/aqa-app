import { useMode } from "../mode";

/** "SCHOOL" next to the brand while School mode is on (same word in both languages). */
export function ModeTag() {
  return useMode() === "school" ? <span className="mode-tag">SCHOOL</span> : null;
}
