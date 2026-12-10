// One simulated board: identity, boot, fault, unsent frames, and what it does
// with each command. No I/O here: the runtime (index.ts) does the HTTP.
import type { Metric } from "../types.js";
import type { SimFrame } from "./derive.js";
import { co2SpikeBoost, faultFromCommand, type Fault } from "./faults.js";
import { simId, type RoomProfile } from "./rooms.js";

const RESTART_SILENCE_S = 20;
const QUEUE_MAX = 100; // like the firmware's queue
const WEAK_RSSI = -90;

export interface Ack { status: "completed" | "failed"; detail: string }
export interface Reply { id: string; ack: Ack; due: number; sendStatus: boolean }

export class SimBoard {
  readonly id: string;
  boot_count = 1;
  fault: Fault | null = null;
  private bootAt: number;
  private silentUntil = 0;
  private queue: SimFrame[] = [];
  private dropped = 0;

  constructor(readonly index: number, readonly room: RoomProfile, bootAt: number) {
    this.id = simId(index);
    this.bootAt = bootAt;
  }

  /** Not calling the server: unplugged (offline fault) or restarting. */
  silent(now: number): boolean {
    return now < this.silentUntil || (this.fault?.kind === "offline" && now < this.fault.ends_at);
  }

  muted(): Metric | null {
    return this.fault?.kind === "sensor" ? this.fault.metric : null;
  }

  co2Boost(now: number): number {
    return this.fault ? co2SpikeBoost(this.fault, now) : 0;
  }

  /** Clears a fault whose time is up; true when it did (the board then reports its status). */
  endFaultIfDue(now: number): boolean {
    if (!this.fault || now < this.fault.ends_at) return false;
    this.fault = null;
    return true;
  }

  status(now: number, geohash: string | null): Record<string, unknown> {
    const muted = this.muted();
    return {
      t: now,
      uptime_s: Math.max(0, now - this.bootAt),
      boot_count: this.boot_count,
      firmware_version: "sim-1.0.0",
      name: this.room.name, // AQA names the board after its room on first contact
      hardware_version: 0,
      ip: `10.51.0.${this.index}`,
      rssi: this.fault?.kind === "weak_wifi" ? WEAK_RSSI : this.room.rssi,
      ssid: "campus-sim",
      geohash: geohash ?? "",
      free_heap: 150000,
      sensors: {
        temperature: muted !== "temp" && muted !== "hum",
        co2: muted === "co2" ? null : "simulated",
        pm: muted !== "pm25",
        sound: muted !== "snd",
      },
      queue: { pending: this.queue.length, dropped: this.dropped },
      parameters: {},
      last_command_id: null,
    };
  }

  handleCommand(cmd: { id: string; type: string; params: Record<string, unknown> }, now: number): Reply {
    const reply = (status: Ack["status"], detail: string, sendStatus: boolean, due = now): Reply =>
      ({ id: cmd.id, ack: { status, detail }, due, sendStatus });
    switch (cmd.type) {
      case "status":
        return reply("completed", "", true);
      case "restart":
        this.boot_count += 1;
        this.silentUntil = now + RESTART_SILENCE_S;
        this.bootAt = now + RESTART_SILENCE_S;
        return reply("completed", "", true, now + RESTART_SILENCE_S);
      case "fault": {
        const f = faultFromCommand(cmd.params, now);
        if (!f) return reply("failed", "invalid fault", false);
        this.fault = f;
        const what = f.metric ? `${f.kind} (${f.metric})` : f.kind;
        return reply("completed", `${what} until ${new Date(f.ends_at * 1000).toISOString()}`, true);
      }
      default:
        return reply("failed", "not supported on a simulated board", false);
    }
  }

  enqueue(f: SimFrame): void {
    this.queue.push(f);
    if (this.queue.length > QUEUE_MAX) {
      this.dropped += this.queue.length - QUEUE_MAX;
      this.queue.splice(0, this.queue.length - QUEUE_MAX);
    }
  }

  /** The frames waiting to be sent, oldest first, aged for a post at `now`. */
  batch(now: number): SimFrame[] {
    return this.queue.map((f) => ({ ...f, age_s: Math.max(0, now - f.t) }));
  }

  /** The first `n` frames reached the server. */
  sent(n: number): void {
    this.queue.splice(0, n);
  }
}
