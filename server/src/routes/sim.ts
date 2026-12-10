// Read side of the School mode simulator: the physical board's readings, for the
// holder of SIM_KEY only. The route does not exist when SIM_KEY is unset.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { bearerToken, safeEqual } from "../auth.js";
import { all, now, type Db } from "../db.js";
import { deviceSummary, findDevice, listDeviceRows, toFrame, type FrameDbRow } from "../queries.js";
import { chooseSource } from "../simkey.js";

const WINDOW_S = 900;
const query = z.object({
  id: z.string().optional().transform((v) => v || undefined),
  from: z.coerce.number().int().nonnegative().optional(),
  to: z.coerce.number().int().nonnegative().optional(),
});

export function simRoutes(app: FastifyInstance, db: Db, simKey: string | undefined) {
  if (!simKey) return;
  app.get("/api/v1/sim/source", { config: { rateLimit: { max: 600, timeWindow: "1 minute" } } }, async (request, reply) => {
    const key = bearerToken(request);
    if (!key || !safeEqual(key, simKey)) return reply.code(401).send({ error: "invalid simulator key" });
    const q = query.safeParse(request.query);
    if (!q.success) return reply.code(400).send({ error: q.error.issues[0]?.message });
    let id: string;
    try {
      id = chooseSource(listDeviceRows(db).map((d) => ({ id: d.id, name: d.name, simulated: !!d.simulated })), q.data.id);
    } catch (err) {
      return reply.code(q.data.id ? 404 : 409).send({ error: (err as Error).message });
    }
    const to = q.data.to ?? now();
    const from = q.data.from ?? to - WINDOW_S;
    const d = deviceSummary(db, findDevice(db, id)!);
    const frames = all<FrameDbRow>(db,
      `SELECT ts, ts_estimated, geohash, snd, co2, pm25, hum, temp, stale FROM frames
       WHERE device_id = ? AND ts BETWEEN ? AND ? ORDER BY ts`, id, from, to).map(toFrame);
    return { source: { id, name: d.name, geohash: d.status?.geohash || d.latest?.geohash || null, latest: d.latest }, frames };
  });
}
