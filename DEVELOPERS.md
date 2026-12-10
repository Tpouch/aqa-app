# Developer guide

Technical documentation for the AQA app. For what the project does, see the
[README](README.md).

The station is an ESP32 board with four sensors (firmware, wiring and build
instructions: [Tpouch/EPITECH_ESP32](https://github.com/Tpouch/EPITECH_ESP32)).
Every 15 seconds it measures the air and sends the readings to this app over
HTTPS. The app stores them, charts them over hours or weeks, and sends commands
back to the boards: restart, geohash, config, Wi-Fi, signed OTA update.

## Getting started

1. **Build the station** by following the
   [EPITECH_ESP32](https://github.com/Tpouch/EPITECH_ESP32) repository.
2. **Deploy this app** on a server with an admin password: one Docker container
   (see [Deployment](#deployment-docker-compose)).
3. **Register the board** in the app: it gives you a secret token to put in the
   firmware's `.env` before you flash it (see [Adding a board](#adding-a-board)).
   Boards already trying to connect show up in the list on their own.

## Security and privacy

- One admin account (`ADMIN_PASSWORD`), with a signed session cookie.
- Each board signs in with its own token; the database keeps only its hash.
- Firmware images are never public (even generic ones, which hold no secret):
  boards download them through signed, time-limited links (see [OTA updates](#ota-updates)).
- Nothing leaves the server, except alert notifications when they are turned
  on: they go to the ntfy server chosen in the UI (ntfy.sh by default).

The board ↔ server contract is defined in the firmware repository,
[`EPITECH_ESP32/docs/api.md`](https://github.com/Tpouch/EPITECH_ESP32/blob/main/docs/api.md),
and this server follows it exactly.

| | |
|---|---|
| `server/` | Fastify 5 + TypeScript, SQLite built into Node (`node:sqlite`), zod |
| `web/` | React 19 + Vite, charts with [uPlot](https://github.com/leeoniya/uPlot) |
| Deployment | Docker Compose, a single image (the API also serves the front end) |

## Development

Node ≥ 24 (Node 26 recommended).

```bash
npm install
cp .env.example .env          # fill in ADMIN_PASSWORD and SESSION_SECRET
npm run dev                   # API on :3000, Vite front end on :5173 (proxies /api)
PORT=3100 npm run dev         # API on another port: the front end's proxy follows PORT
npm test                      # server tests (board contract + app routes) and web tests (Vitest)
npm run typecheck
npm run build                 # web/dist + server/dist; `npm start` serves everything on :3000
```

To fill a local database with a demo board and five weeks of fake measurements:

```bash
npx tsx --env-file=.env server/scripts/seed-demo.ts http://localhost:3000
```

To test with a real board on your machine, put
`API_URL=http://<your PC's IP>:3000` and the `DEVICE_TOKEN` given by the app
(see [Adding a board](#adding-a-board)) in the board's `.env`.

## Deployment (Docker Compose)

```bash
git clone git@github.com:Tpouch/aqa-app.git && cd aqa-app
cp .env.example .env && nano .env
docker compose up -d --build
docker compose logs -f app
```

The app is published on every interface of the host, port `3090` by default
(set `HOST_PORT` to change it; port 3000 inside the container), so a reverse proxy on another machine can reach it at
`http://<host IP>:3090`. Don't forward that port on your router: only the proxy
should face the Internet. The data (SQLite database and firmware images) lives in the named
Docker volume `aqa-data`, mounted on `/data`. Docker creates it with the right
owner (the container runs as user `node`, uid 1000), so there is nothing to
prepare on the server. It persists across redeployments; back it up with:

```bash
docker run --rm -v <project>_aqa-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/aqa-data.tgz -C /data .
```

Don't replace it with a host folder (`./data:/data`) unless that folder is owned
by uid 1000: otherwise the app stops with "Cannot open /data/aqa.sqlite3".

Configuration comes only from environment variables (see
[Configuration](#configuration)). A platform like Coolify asks for them in its UI.
Locally, `docker compose` reads them from `.env`. `ADMIN_PASSWORD` and
`SESSION_SECRET` are required: the deployment stops if they are empty.

### Reverse proxy and Cloudflare

To expose `sensor.devgoblin.fr`, put a reverse proxy (Nginx Proxy Manager,
Caddy…) in front of the app. Give it a certificate (Let's Encrypt or a
Cloudflare origin certificate) and set Cloudflare's SSL mode to **Full
(strict)**. Point it at `http://<host IP>:3090`. If the proxy runs on the same
machine in Docker, you can instead put it on the app's Docker network and
target `app:3000`.

**On Cloudflare**, add a WAF *Skip* rule (Bot Fight Mode, Browser Integrity
Check, challenges) for
`starts_with(http.request.uri.path, "/api/v1/devices/") or starts_with(http.request.uri.path, "/firmware/") or http.request.uri.path eq "/mcp"`.
Without it, the ESP32 gets HTML 403 pages instead of the API, and an agent such
as Hermes cannot reach the MCP endpoint.

## Adding a board

1. Flash the board and note its id, `aqa-XXXXXXXXXXXX`. It is printed in the
   serial log at boot and shown in the firmware repo's TUI (`tools/aqa_tui.py`).
   A board that calls the API before it is registered also appears on its own in
   the app's add-a-board screen.
2. On the add-a-board screen, register the id. The app shows a token **once**.
   The screen opens by itself while no board is registered; afterwards, use
   **+ ajouter une carte** in the left column (`#/ajouter`, desktop only). The
   column also warns when an unregistered board keeps calling the API.
3. In the firmware's `.env`, set `DEVICE_TOKEN=<token>` (and
   `API_URL=https://sensor.devgoblin.fr`), then rebuild and flash.

The database only keeps a hash of the token. If you lose it, use
**Réglages → Zone sensible → Nouveau jeton** and flash the board again.

## OTA updates

1. In the firmware repo, run `pio run`, then `tools/sign_firmware.sh`.
2. **Réglages → Firmwares**: upload `firmware.bin`, `firmware.sig` and a version number.
3. **Carte → Mettre à jour**: pick the version and install.

The compiled firmware contains the Wi-Fi credentials and the `DEVICE_TOKEN`
from its `.env`, so build **one image per board**. The app never makes it
public. The board downloads it through an HMAC-signed link valid for 24 h and
checks the RSA signature before activating it.

The server finds which board an image belongs to by looking for a registered
board's token inside it. **Carte → Mettre à jour** only offers that board's
images, and an `ota` command for another board's image is refused: the board
would come back with the wrong token, be refused by the server and need a
reflash by cable. An image that matches no board (token replaced since the
build) is listed as *aucune carte* and cannot be installed. A version number
already used by one board cannot be reused for another (for example
`2.1.0-chambre` instead of `2.1.0`).

### Generic images (firmware ≥ 2.3.0)

From 2.3.0, a board stores its API URL, `DEVICE_TOKEN` and Wi-Fi in NVS the
first time it boots an image built with a `.env`, and reports
`"stored_credentials": true` in its status. A **generic** image (built without a
token, e.g. a GitHub release of the firmware repo, marked
`AQA_IMAGE_KIND:generic` inside the binary) then runs on those stored
credentials. The server detects the marker: a generic image has no owner, is
listed as *Générique (toutes les cartes)*, and is offered to and installable on
any board whose last status has `stored_credentials: true`. Any other board gets
a 422: it must first run a ≥ 2.3.0 image built with its `.env` (USB flash, or
OTA of an image built for that board), otherwise it would boot without a token. A version number is either one
board's image or a generic image, never both (409 on upload).

## Sound calibration

The board reports noise as a raw peak-to-peak ADC amplitude (0–4095, averaged
over 15 s), not as decibels. **Réglages → Calibrer le son** stores one reference
point per board on the server: `snd_ref` is the last amplitude received, and
`db_ref` is the level read on a sound meter at the same moment. The client then
shows `dB = db_ref + 20·log10(snd / snd_ref)`. Calibration is refused if the
last measurement is older than 2 minutes. Until a board is calibrated, sound is
shown as a raw amplitude with no zones. The CSV export keeps `snd` and adds
`snd_db` when calibrated.

## School mode simulator

For the Epitech IoT course, ten simulated boards can run next to the physical
one. They come from their own service, `simulator` in `docker-compose.yml` (same
image, its own process), and talk to the app **through the board API**, exactly
like the firmware: a simulated reading takes the same path as a real one.

- **Turning it on**: set `SIM_KEY` (at least 32 characters, e.g.
  `openssl rand -hex 32`; on Coolify, one variable feeds both services) and
  redeploy. Without it, the app works as before and the simulator logs
  `SIM_KEY not set: simulator off` and stays idle.
- **Detection**: each board's token is an HMAC of its id with `SIM_KEY`. The
  app registers a board on its first call with that token, as simulated, named
  after its room. Only the simulator's ids qualify (`aqa-51A000000001` to
  `aqa-51A00000000A`: Amphi A, Amphi B, Salle 101, Salle 102, Salle 203,
  Bibliothèque, Cafétéria, Labo IoT, Salle serveurs, Hall d'entrée), and a
  physical board's id is never taken over. "Nouveau jeton" does not cut a
  simulated board off: removing or changing `SIM_KEY` does. Simulated boards show only in
  School mode and never notify (ntfy, webhook).
- **Readings**: the simulator reads the physical board through
  `GET /api/v1/sim/source` (with the key; it never holds the admin password).
  Every 15 s, each room takes the physical board's reading from a few minutes
  ago (its own lag), applies its own scale and offset, and adds some noise.
  When the physical board has sent nothing for 15 minutes, the rooms keep using
  its last reading, marked stale. With several physical boards, set
  `SIM_SOURCE`.
- **Faults**: `offline` (the board goes silent), `sensor` (one metric missing),
  `co2_spike` (CO₂ up to about +1,600 ppm then back), `weak_wifi` (signal at
  −90 dBm, one post in three lost and sent later). At random, about one every
  `SIM_FAULT_EVERY_MIN` minutes across the fleet, 2 to 10 minutes long, at most
  two boards at once. By hand: **Carte → Simulation** on a simulated board. An
  `offline` fault opens an alert only past about 8 minutes (3 min to be seen
  offline, then the rule's 5 min).
- **Errors**: the simulator never gives up. AQA not answering yet, the source
  missing or ambiguous, a board refused: each is logged once, and retried at
  the next tick.
- **Stopping**: stop the service (or empty `SIM_KEY`); the boards stay
  registered and go offline. Delete them from the app **with the simulator
  stopped**, or they come back at its next call, empty.
- **By hand** (development, against a running app with the same key):
  `AQA_URL=http://127.0.0.1:3000 SIM_KEY=… npx tsx server/src/simulator/main.ts`.

## Configuration

| Variable | Default | |
|---|---|---|
| `ADMIN_PASSWORD` | — | Web UI password, ≥ 12 characters |
| `SESSION_SECRET` | — | ≥ 32 characters; signs session cookies and firmware links |
| `PUBLIC_URL` | `https://sensor.devgoblin.fr` | Base of the OTA links sent to the boards |
| `AQA_TZ` | `Europe/Paris` | IANA time zone that defines "today" for the agents (MCP tools) |
| `RETENTION_DAYS` | `0` | Delete older measurements (0 = never) |
| `DATA_DIR` | `./data` (`/data` in Docker) | SQLite and firmware images |
| `PORT`, `HOST` | `3000`, `0.0.0.0` | In dev, Vite's proxy also follows `PORT` (shell or `.env`) |
| `TRUST_PROXY` | `true` | Client IP taken from `X-Forwarded-For` |
| `WEBHOOK_ALLOWED_HOSTS` | empty | Hostnames the alert webhook may post to, comma-separated (bare hostnames). Empty = webhook off |
| `LOG_LEVEL` | `info` | |
| `HOST_PORT` | `3090` | Docker Compose only: host port the app is published on (container port 3000) |
| `SIM_KEY` | empty | App and simulator: shared key of the School mode simulator, at least 32 characters (see [School mode simulator](#school-mode-simulator)); empty = off |
| `AQA_URL` | `http://app:3000` in compose | Simulator only: where the app answers |
| `SIM_SOURCE` | empty | Simulator only: physical board the simulated readings derive from; empty = the only physical board |
| `SIM_COUNT` | `10` | Simulator only: simulated boards, 1 to 10 |
| `SIM_RANDOM_FAULTS` | `true` | Simulator only: random faults on simulated boards |
| `SIM_FAULT_EVERY_MIN` | `15` | Simulator only: mean minutes between two random faults across the fleet |

Alert notifications (ntfy) are not configured here: they are set in the web UI
(**Alertes → Notifications**) and stored in the database.

Generate a `SESSION_SECRET` with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

## Routes

The board routes follow `docs/api.md`: `POST /api/v1/devices/{id}/status`,
`/frames` and `/commands/{cid}/ack`, authenticated with a Bearer token. The app
routes require the admin session cookie. The routes marked **(key)** below (the
8 read routes, plus `GET /api/v1/webhook`)
also accept `Authorization: Bearer aqa_…`, an API key created in
Réglages → Clés d'API, with a shared limit of 120 requests per minute per IP.
Every other route refuses a key (401), including changing or testing the webhook.
On `GET /api/v1/webhook` a key never sees the failure detail of `last.error`,
only `échec : vérifie l'URL et le secret`:

| | |
|---|---|
| `POST/GET/DELETE /api/v1/session` | Log in (5 attempts per minute), state, log out |
| `GET/POST /api/v1/devices` (key: GET) | List (+ unknown boards), add → token. `simulated: true` on add registers a simulated board (default false): shown only in School mode, never notified (ntfy, webhook), hidden from the MCP tools |
| `GET/PATCH/DELETE /api/v1/devices/{id}` (key: GET) | Detail; update `name` and/or `sound_calibration` (`{ snd_ref, db_ref }` or `null`); delete (with its measurements) |
| `POST /api/v1/devices/{id}/token` | New token |
| `GET /api/v1/sim/source?id&from&to` | Only with `SIM_KEY` set, `Authorization: Bearer <SIM_KEY>`: the physical board the simulator derives from (`id`, else the only one; 409 if several) → `{ source: { id, name, geohash, latest }, frames }` |
| `GET /api/v1/devices/{id}/frames?from&to&limit` (key) | Raw measurements |
| `GET /api/v1/devices/{id}/frames/aggregate?from&to&step` (key) | Averages (`step`: 60, 300, 900, 3600, 10800, 21600, 86400) |
| `GET /api/v1/devices/{id}/report?from&to[&prev_from][&kind][&tz]` (key) | Report (*Bilan*) of the period [from, to), at most 32 days, compared with [prev_from, from) (default: the same length just before). `kind` = `week`, `month` or `custom` (only changes the wording), `tz` = IANA time zone for the heat map hours (default: the server's) |
| `GET /api/v1/devices/{id}/events` (key) | Journal |
| `GET/POST /api/v1/devices/{id}/commands`, `DELETE …/{cid}` | History, send, cancel (if `pending`). `fault` (`{ kind: offline \| sensor \| co2_spike \| weak_wifi, duration_s: 60–3600, metric }`, `metric` only and always for `sensor`) is refused (422) for physical boards |
| `GET/POST /api/v1/firmware`, `DELETE …/{version}` | Firmware images (multipart upload: `version`, `firmware`, `signature`) |
| `GET /firmware/{version}/firmware.bin\|sig?exp&sig` | Download by the board, signed link |
| `GET /api/v1/alert-rules` (key), `PATCH …/{kind}`, `POST …/reset` | Alert rules: list, update `enabled` / `threshold` / `duration_s`, restore defaults |
| `GET /api/v1/devices/{id}/alerts?limit&before&before_id` (key) | Alerts of a board: `{ open, history }` |
| `GET/PATCH /api/v1/notify` | ntfy settings: `enabled`, `server`, `topic`, `token` (string = replace, `null` = remove; never returned, only `token_set`), `notify_close`; `last` = last send |
| `POST /api/v1/notify/test` | Send a test notification with the saved settings (even when disabled) and return them with `last` |
| `GET /api/v1/webhook` (key), `PATCH /api/v1/webhook` | Webhook settings: `enabled`, `url`, `secret` (string = replace, `null` = remove and switch off; never returned, only `secret_set`), `notify_close`; `last` = last send, `allowed_hosts` = `WEBHOOK_ALLOWED_HOSTS`. Enabling needs a URL and a secret (422 otherwise); a `url` whose host is not allowed is refused (422) |
| `POST /api/v1/webhook/test` | Send a signed test event with the saved settings (even when disabled; 422 without URL or secret) and return them with `last` |
| `GET/POST /api/v1/api-keys` | API keys: list (name, prefix, dates), create → the `aqa_…` key, returned only by this POST (only its sha256 is stored). Session only |
| `DELETE /api/v1/api-keys/{id}` | Revoke a key (session only) |
| `GET /healthz` | Health check |

## Alert notifications (ntfy)

`server/src/alerts.ts` checks the rules every 30 s. `openAlert` and
`closeAlert` report an event, and `checkAlerts` returns these events after its
SQLite transaction commits. `buildApp` hands them to the `Notifier`
(`server/src/notify.ts`) without waiting, so a slow or unreachable ntfy server
never delays detection, and no notification goes out for a rolled-back
transaction.

`Notifier.publish()` is the only way out: a `POST` of JSON to the root of the
ntfy server (`topic`, `title`, `message`, `priority`, `tags`, `click`), with
`Authorization: Bearer <token>` when a token is set and a 5 s timeout. It never
throws. Each result (success or a short error such as `HTTP 403 : forbidden`)
is logged and stored as the "last send" shown in the UI.

| Event | Title | Priority |
|---|---|---|
| Alert opens | `<label> · <board name>`, body = value, threshold and tip | `high` for red alerts, `default` for amber ones |
| Alert ends (optional) | `Retour à la normale · <board name>`, body = duration | `low` |

Clicking a notification opens `PUBLIC_URL/#/alertes`. An alert closed because
its rule was switched off sends nothing.

## Alert webhook

`server/src/webhook.ts` sends the same events as ntfy to a URL of your choice
(an agent such as Hermes), through `Webhook.alerts()`, next to the `Notifier` and
also without waiting. A send happens when an alert opens, and when it closes
(unless "prévenir à la fin" is off). A rule switched off by hand sends nothing,
neither when it closes.

The body is JSON: `event` (`alert.opened`, `alert.closed` or `test`), `sent_at`
(unix seconds), `text` (title and message, as in ntfy), `device` (`id`, `name`),
`alert` (`kind`, `label`, `tone`, `value`, `threshold`, `unit`, `started_at`,
`ended_at`, `duration_s`, `end_value`, `advice`) and `url` (`PUBLIC_URL/#/alertes`).
`test` carries only `event`, `sent_at`, `text` and `url`.

The request is signed with Hermes' generic V2 scheme: `X-Webhook-Timestamp` is
`sent_at` and `X-Webhook-Signature-V2` is the lowercase hex HMAC-SHA256, keyed
with the secret, of `"<timestamp>.<raw body>"`. The secret is mandatory and
never returned by the API (only `secret_set`). The timeout is 5 s, there is no
retry, redirects are not followed (a 3xx is recorded as `HTTP 30x`, so the signed
body never reaches another origin), and the answer body is never read.

The webhook may only target the hostnames listed in `WEBHOOK_ALLOWED_HOSTS`
(server `.env`): the match is on the exact hostname (case-insensitive, port
ignored, no suffix or wildcard), and an empty list refuses every URL (fail
closed). The host is checked when the URL is saved (422) and again before each
send, so a host removed from `.env` stops receiving at once (the failure is
recorded as `hôte non autorisé`). Only the session can change or test the
webhook; API keys can only read it.

If the receiver sits behind Cloudflare, add a WAF *Skip* rule for its
`/webhooks/` path: otherwise Bot Fight Mode blocks AQA's POST.

## MCP server

`POST /mcp` exposes AQA to AI agents (Hermes…) as a read-only
[MCP](https://modelcontextprotocol.io) server, in `server/src/mcp/`.

- **Auth**: `Authorization: Bearer aqa_…` only (an API key from Réglages → Clés
  d'API). A session cookie alone gets 401. The route shares the 120 requests per
  minute per IP limit with the REST key routes.
- **Transport**: stateless Streamable HTTP, POST only. `GET` and `DELETE` answer
  405 for a caller with a key (some clients probe with a GET for SSE) and 401
  without one. JSON-RPC batches get 400 `{ error: "batch requests are not supported" }`.
- **Tools** (7, all read-only): `list_rooms`, `get_day_report`, `get_report`,
  `get_history` (at most 200 points), `list_alerts`, `get_alert_rules`,
  `get_webhook` (coarse view: no secret, no failure detail). None of them
  changes or tests the webhook: that stays session-only.
- **Timestamps** are ISO 8601 with offset, in `AQA_TZ` or in the tool's `tz`
  argument. Tool names and descriptions are English; values (zone words, labels,
  verdicts) are French, as the app produces them.

Connecting Hermes is described in the [README](README.md).

## Code structure (front end and shared modules)

| | |
|---|---|
| `server/src/apikeys.ts` | API keys: generation, sha256 storage, lookup and revocation; `requireAdminOrKey` in `auth.ts` accepts them on routes flagged `config: { agent: true }` |
| `server/src/mcp/` | The MCP server (`server.ts`) and its tools (`tools.ts`) |
| `server/src/queries.ts` | Read queries shared by the REST routes and the MCP tools |
| `server/src/zones.ts` | Zone bands of every measurement: the one definition, imported by the server and the web client |
| `server/src/report.ts`, `reportText.ts` | The Bilan: numbers from one-minute averages, then its sentences (pure, tested; reusable for a weekly notification) |
| `web/src/metrics.ts` | Zone words, dB conversion, y-axis range, period stats (pure, tested) |
| `web/src/components/ZoneChart.tsx` | uPlot chart with named zone bands; cursor synced across charts |
| `web/src/components/Sidebar.tsx` | Left column: live readings (also metric selectors), navigation, theme |
| `web/src/pages/measures/` | Mesures: banner, stats, single chart and grid |
| `web/src/compare.ts` | Comparing two rooms on the single chart: rooms offered (sound only between calibrated boards), both series merged on one time axis, tooltip values, end-of-curve labels (pure, tested). The compared room is kept per browser tab (`sessionStorage`, `aqa-compare`) |
| `web/src/pages/report/` | Bilan: week / month bounds (`period.ts`), page and view, shared with the phone tab |
| `web/src/pages/card/` | Carte: board status, actions, commands in progress, journal |
| `web/src/pages/alerts/` | Alertes: rules, ntfy notifications, journal |
| `web/src/pages/settings/` | Réglages, including sound calibration |
| `web/src/styles.css` | Design tokens (dark default + light) and every style |

Routes are hash-based (`#/mesures`, `#/bilan`, `#/alertes`, `#/carte`, `#/reglages`, `#/infos`). Old links
(`#/overview`, `#/sensor`, `#/commands`, `#/options`, `#/device/<id>/<tab>`)
redirect to the new ones.
