// School mode simulator, AQA side: a board whose token is derived from the shared
// SIM_KEY is a simulated board, registered on its first call (routes/device.ts).
import crypto from "node:crypto";

/** Ids the simulator uses (simulator/rooms.ts simId): the key registers no other id. */
export const SIM_ID_RE = /^aqa-51A0000000[0-9A-F]{2}$/;

/** Token of a simulated board: HMAC-SHA256(SIM_KEY, board id), hex. Both sides compute it. */
export function simToken(key: string, id: string): string {
  return crypto.createHmac("sha256", key).update(id).digest("hex");
}

/** The physical board the simulated readings derive from. */
export function chooseSource(devices: { id: string; name: string; simulated: boolean }[], wanted?: string): string {
  const physical = devices.filter((d) => !d.simulated);
  if (wanted) {
    if (!physical.some((d) => d.id === wanted)) throw new Error(`SIM_SOURCE ${wanted} is not a physical board`);
    return wanted;
  }
  if (physical.length === 1) return physical[0]!.id;
  const list = physical.map((d) => `${d.name} (${d.id})`).join(", ") || "none";
  throw new Error(`set SIM_SOURCE to one physical board: ${list}`);
}
