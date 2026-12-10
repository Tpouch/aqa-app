// HTTP to AQA with the shared key: as a board (token derived from the key) or to read the source board.
import { simToken } from "../simkey.js";
import type { FrameRow } from "../types.js";

export interface Res<T> { status: number; body: T }
export interface SourceAnswer {
  source: { id: string; name: string; geohash: string | null; latest: FrameRow | null };
  frames: FrameRow[];
}

async function read<T>(r: Response): Promise<Res<T>> {
  const text = await r.text();
  return { status: r.status, body: (text ? JSON.parse(text) : null) as T };
}

export class AqaClient {
  // timeoutMs: a request that hangs must not freeze the simulator (one tick waits for all boards).
  constructor(private readonly baseUrl: string, private readonly key: string, private readonly timeoutMs = 10_000) {}

  /** A board call (POST /api/v1/devices/{id}{path}); AQA registers the board on its first call. */
  async device<T>(id: string, path: string, body: unknown): Promise<Res<T>> {
    const r = await fetch(`${this.baseUrl}/api/v1/devices/${id}${path}`, {
      method: "POST",
      signal: AbortSignal.timeout(this.timeoutMs),
      headers: { authorization: `Bearer ${simToken(this.key, id)}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return read<T>(r);
  }

  /** The physical board's readings between from and to (GET /api/v1/sim/source). */
  async source(id: string | undefined, from: number, to: number): Promise<Res<SourceAnswer | { error?: string } | null>> {
    const q = new URLSearchParams({ from: String(from), to: String(to), ...(id ? { id } : {}) });
    const r = await fetch(`${this.baseUrl}/api/v1/sim/source?${q}`, {
      signal: AbortSignal.timeout(this.timeoutMs),
      headers: { authorization: `Bearer ${this.key}` },
    });
    return read(r);
  }
}
