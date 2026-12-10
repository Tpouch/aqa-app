// The simulator service (docker compose service "simulator"), or by hand against a running app:
//   AQA_URL=http://127.0.0.1:3000 SIM_KEY=<same as the app> npx tsx server/src/simulator/main.ts
import { loadSimConfig } from "./config.js";
import { startSimulator } from "./index.js";

const line = (o: object | string, m?: string) =>
  [new Date().toISOString(), m ?? "", typeof o === "string" ? o : JSON.stringify(o)].filter(Boolean).join(" ");
const log = {
  info: (o: object | string, m?: string) => console.log(line(o, m)),
  warn: (o: object | string, m?: string) => console.warn(line(o, m)),
  error: (o: object | string, m?: string) => console.error(line(o, m)),
};

const cfg = loadSimConfig();
let stop = async () => {};
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => { void stop().then(() => process.exit(0)); });
}

if (!cfg.SIM_KEY) {
  // Off, but alive: an exit would be restarted in a loop by `restart: unless-stopped`.
  log.info("SIM_KEY not set: simulator off");
  setInterval(() => {}, 2 ** 31 - 1);
} else {
  const sim = await startSimulator({
    baseUrl: cfg.AQA_URL,
    key: cfg.SIM_KEY,
    source: cfg.SIM_SOURCE,
    count: cfg.SIM_COUNT,
    randomFaults: cfg.SIM_RANDOM_FAULTS,
    faultEveryMin: cfg.SIM_FAULT_EVERY_MIN,
    log,
  });
  stop = () => sim.stop();
}
