// Routes called by the boards. Contract: EPITECH_ESP32/docs/api.md §2-3.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { bearerToken, DEVICE_ID_RE, newDeviceToken, safeEqual, sha256Hex } from "../auth.js";
import { all, get, now, run, tx, type Db } from "../db.js";
import { logEvent, onContact, onStatus, redactParams } from "../events.js";
import { SIM_ID_RE, simToken } from "../simkey.js";

const RESEND_AFTER_S = 600; // re-deliver a "sent" command never acked
const MAX_COMMANDS_PER_RESPONSE = 5;

const nullableInt = z.number().int().nullable().optional();
const nullableNum = z.number().nullable().optional();

const frameSchema = z.object({
  t: z.number().int().nonnegative().nullable(),
  age_s: z.number().int().nonnegative(),
  snd: nullableInt,
  co2: nullableInt,
  pm25: nullableInt,
  hum: nullableNum,
  temp: nullableNum,
  stale: z.boolean().optional().default(false),
});

const framesBody = z.object({
  geohash: z.string().max(16).optional(),
  frames: z.array(frameSchema).min(1).max(100),
});

const statusBody = z.object({
  boot_count: z.number().int(),
  firmware_version: z.string().max(32),
  // Firmware >= 2.3.0 (a token is stored in NVS); kept with the rest of the body.
  stored_credentials: z.boolean().optional(),
  // Firmware >= 2.4.0: saved Wi-Fi networks, most recent first (names only).
  saved_ssids: z.array(z.string().min(1).max(32)).max(5).optional(),
}).loose();

const ackBody = z.object({
  status: z.enum(["in_progress", "completed", "failed"]),
  progress: z.number().int().min(0).max(100).optional().default(0),
  detail: z.string().max(500).nullable().optional(),
});

type DeviceRequest = FastifyRequest<{ Params: { id: string; cid?: string } }>;

// Name of a board registered from the simulator key: its status body's `name` (the room), else its id.
function simName(body: unknown, id: string): string {
  const n = (body as { name?: unknown } | null)?.name;
  return typeof n === "string" && n.trim().length >= 1 && n.trim().length <= 60 ? n.trim() : id;
}

export function deviceRoutes(app: FastifyInstance, db: Db, simKey?: string) {
  // Authenticates the board: the bearer token must match the id in the URL. With SIM_KEY,
  // a token derived from it is a simulated board's: registered on its first call.
  async function authenticate(request: DeviceRequest, reply: FastifyReply) {
    const { id } = request.params;
    if (!DEVICE_ID_RE.test(id)) {
      return reply.code(404).send({ error: "unknown device id format" });
    }
    const token = bearerToken(request);
    // Only the simulator's own id range: a real board's id is never claimed with the key.
    const keyOk = !!simKey && !!token && SIM_ID_RE.test(id) && safeEqual(token, simToken(simKey, id));
    let device = get<{ token_hash: string; last_seen: number | null; simulated: number }>(db,
      "SELECT token_hash, last_seen, simulated FROM devices WHERE id = ?", id);
    if (!device && keyOk) {
      // Stored token: a random one nobody holds, so the board passes only while its key
      // token is valid (removing or changing SIM_KEY cuts it off); "Nouveau jeton" still works.
      const tokenHash = sha256Hex(newDeviceToken());
      run(db, "INSERT INTO devices (id, name, token_hash, created_at, simulated) VALUES (?, ?, ?, ?, 1)",
          id, simName(request.body, id), tokenHash, now());
      run(db, "DELETE FROM unknown_devices WHERE id = ?", id);
      request.log.info({ device: id }, "simulated board registered from SIM_KEY");
      device = { token_hash: tokenHash, last_seen: null, simulated: 1 };
    }
    if (!device) {
      const t = now();
      run(db, `INSERT INTO unknown_devices (id, first_seen, last_seen, ip) VALUES (?, ?, ?, ?)
               ON CONFLICT(id) DO UPDATE SET last_seen = excluded.last_seen, ip = excluded.ip`,
          id, t, t, request.ip);
      return reply.code(401).send({ error: "device not registered" });
    }
    const own = !!token && safeEqual(sha256Hex(token), device.token_hash);
    if (!own && !(device.simulated && keyOk)) {
      return reply.code(401).send({ error: "invalid token" });
    }
    const t = now();
    onContact(db, id, device.last_seen, t);
    run(db, "UPDATE devices SET last_seen = ? WHERE id = ?", t, id);
  }

  function deliverableCommands(deviceId: string) {
    const t = now();
    return tx(db, () => {
      const rows = all<{ id: string; type: string; params_json: string }>(db,
        `SELECT id, type, params_json FROM commands
         WHERE device_id = ? AND (state = 'pending' OR (state = 'sent' AND sent_at < ?))
         ORDER BY created_at LIMIT ?`,
        deviceId, t - RESEND_AFTER_S, MAX_COMMANDS_PER_RESPONSE);
      for (const r of rows) {
        run(db, "UPDATE commands SET state = 'sent', sent_at = ?, updated_at = ? WHERE id = ?", t, t, r.id);
      }
      return rows.map((r) => ({ id: r.id, type: r.type, params: JSON.parse(r.params_json) }));
    });
  }

  const rateLimit = {
    max: 240,
    timeWindow: "1 minute",
    keyGenerator: (req: FastifyRequest) => (req.params as { id?: string }).id ?? req.ip,
  };

  app.post<{ Params: { id: string } }>("/api/v1/devices/:id/status",
    { preHandler: authenticate, config: { rateLimit } },
    async (request, reply) => {
      const body = statusBody.safeParse(request.body);
      if (!body.success) return reply.code(422).send({ error: body.error.issues[0]?.message });
      const { id } = request.params;
      const prev = get<{ status_json: string | null }>(db, "SELECT status_json FROM devices WHERE id = ?", id);
      onStatus(db, id, prev?.status_json ? JSON.parse(prev.status_json) : null, body.data, now());
      run(db, "UPDATE devices SET status_json = ?, status_at = ? WHERE id = ?",
          JSON.stringify(body.data), now(), id);
      return { commands: deliverableCommands(id) };
    });

  app.post<{ Params: { id: string } }>("/api/v1/devices/:id/frames",
    { preHandler: authenticate, config: { rateLimit } },
    async (request, reply) => {
      const body = framesBody.safeParse(request.body);
      if (!body.success) {
        const issue = body.error.issues[0];
        return reply.code(422).send({ error: `${issue?.path.join(".")}: ${issue?.message}` });
      }
      const { id } = request.params;
      const received = now();
      const insert = db.prepare(
        `INSERT OR IGNORE INTO frames
         (device_id, ts, ts_estimated, geohash, snd, co2, pm25, hum, temp, stale, received_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      const inserted = tx(db, () => {
        let n = 0;
        for (const f of body.data.frames) {
          const exact = f.t !== null && f.t > 0;
          const ts = exact ? f.t! : received - f.age_s;
          n += Number(insert.run(id, ts, exact ? 0 : 1, body.data.geohash ?? null,
            f.snd ?? null, f.co2 ?? null, f.pm25 ?? null, f.hum ?? null, f.temp ?? null,
            f.stale ? 1 : 0, received).changes);
        }
        return n;
      });
      request.log.debug({ device: id, received: body.data.frames.length, inserted }, "frames");
      return { accepted: body.data.frames.length, commands: deliverableCommands(id) };
    });

  app.post<{ Params: { id: string; cid: string } }>("/api/v1/devices/:id/commands/:cid/ack",
    { preHandler: authenticate, config: { rateLimit } },
    async (request, reply) => {
      const body = ackBody.safeParse(request.body);
      if (!body.success) return reply.code(422).send({ error: body.error.issues[0]?.message });
      const { id, cid } = request.params;
      const cmd = get<{ type: string; params_json: string; state: string }>(db,
        "SELECT type, params_json, state FROM commands WHERE id = ? AND device_id = ?", cid, id);
      if (!cmd) return reply.code(404).send({ error: "unknown command" });
      const final = body.data.status !== "in_progress";
      // Wipe secrets (Wi-Fi passwords) once the board no longer needs them.
      const params = final ? JSON.stringify(redactParams(JSON.parse(cmd.params_json))) : cmd.params_json;
      const t = now();
      run(db, `UPDATE commands SET state = ?, progress = ?, detail = ?, params_json = ?, updated_at = ? WHERE id = ?`,
          body.data.status, body.data.progress, body.data.detail ?? null, params, t, cid);
      if (final && cmd.state !== body.data.status) {
        const ok = body.data.status === "completed";
        logEvent(db, id, t, "command", ok ? "info" : "error",
          `Commande ${cmd.type} ${ok ? "terminée" : "en échec"}${body.data.detail ? ` : ${body.data.detail}` : ""}`);
      }
      return reply.code(204).send();
    });
}
