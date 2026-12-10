// Configuration of the simulator service (its own container, not the app's config).
import { z } from "zod";

const flag = (d: "true" | "false") => z.enum(["true", "false"]).default(d).transform((v) => v === "true");
const optional = z.string().optional().transform((v) => v || undefined);

const schema = z.object({
  // Where AQA answers, e.g. http://app:3000 inside docker compose.
  AQA_URL: z.url("AQA_URL must be the app's URL, e.g. http://app:3000").transform((v) => v.replace(/\/+$/, "")),
  // Shared with AQA: its boards are registered automatically. Empty = simulator off.
  SIM_KEY: optional.pipe(z.string().min(32, "SIM_KEY must be at least 32 characters").optional()),
  // Physical board the readings derive from; empty = the only physical board.
  SIM_SOURCE: optional,
  SIM_COUNT: z.coerce.number().int().min(1).max(10).default(10),
  SIM_RANDOM_FAULTS: flag("true"),
  // Mean minutes between two random faults across the fleet.
  SIM_FAULT_EVERY_MIN: z.coerce.number().positive().default(15),
});

export type SimConfig = z.infer<typeof schema>;

export function loadSimConfig(env: NodeJS.ProcessEnv = process.env): SimConfig {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid simulator configuration:\n${issues}`);
  }
  return parsed.data;
}
