// The simulator on its own, against a running app (development):
//   npx tsx --env-file=.env server/src/simulator/main.ts
// AQA_URL defaults to http://127.0.0.1:<PORT>.
import { loadConfig } from "../config.js";
import { startSimulator } from "./index.js";

const cfg = loadConfig();
const log = {
  info: (o: object | string, m?: string) => console.log(m ?? "", typeof o === "string" ? o : JSON.stringify(o)),
  warn: (o: object | string, m?: string) => console.warn(m ?? "", typeof o === "string" ? o : JSON.stringify(o)),
  error: (o: object | string, m?: string) => console.error(m ?? "", typeof o === "string" ? o : JSON.stringify(o)),
};
const sim = await startSimulator({
  baseUrl: (process.env.AQA_URL ?? `http://127.0.0.1:${cfg.PORT}`).replace(/\/$/, ""),
  password: cfg.ADMIN_PASSWORD,
  source: cfg.SIM_SOURCE,
  count: cfg.SIM_COUNT,
  randomFaults: cfg.SIM_RANDOM_FAULTS,
  faultEveryMin: cfg.SIM_FAULT_EVERY_MIN,
  log,
});
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => { void sim.stop().then(() => process.exit(0)); });
}
