import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { startSimulator } from "./simulator/index.js";

const cfg = loadConfig();
const { app } = await buildApp(cfg);
let simulator: { stop(): Promise<void> } | null = null;

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    app.log.info(`${signal}: shutting down`);
    (simulator?.stop() ?? Promise.resolve())
      .then(() => app.close())
      .then(() => process.exit(0), () => process.exit(1));
  });
}

await app.listen({ host: cfg.HOST, port: cfg.PORT });

// School mode: ten simulated boards talking to this app over loopback. A start
// failure (e.g. SIM_SOURCE ambiguous) is logged and the app keeps running.
if (cfg.SIMULATOR) {
  const log = app.log.child({ module: "simulator" });
  startSimulator({
    baseUrl: `http://127.0.0.1:${cfg.PORT}`,
    password: cfg.ADMIN_PASSWORD,
    source: cfg.SIM_SOURCE,
    count: cfg.SIM_COUNT,
    randomFaults: cfg.SIM_RANDOM_FAULTS,
    faultEveryMin: cfg.SIM_FAULT_EVERY_MIN,
    log: {
      info: (o, m) => log.info(o, m),
      warn: (o, m) => log.warn(o, m),
      error: (o, m) => log.error(o, m),
    },
  }).then((s) => { simulator = s; }, (err: unknown) => log.error({ err: String(err) }, "simulator not started"));
}
