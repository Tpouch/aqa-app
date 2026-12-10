// The campus of the School mode simulator: ten rooms, each deriving its air
// from the physical board's (scale and offset per metric, a lag, some noise).

/** Board id of simulated room n (1-based): aqa-51A000000001 … aqa-51A00000000A. */
export const simId = (n: number): string => `aqa-51A0000000${n.toString(16).toUpperCase().padStart(2, "0")}`;

export interface RoomProfile {
  name: string;
  co2: { scale: number; offset: number };
  pm25: { scale: number; offset: number };
  temp: { offset: number };
  hum: { offset: number };
  snd: { scale: number };
  lag_s: number; // reads the source as it was this many seconds ago
  noise: number; // 0..1, share of each metric's noise span
  rssi: number;  // Wi-Fi signal reported in status
}

const room = (name: string, p: Omit<RoomProfile, "name">): RoomProfile => ({ name, ...p });

export const ROOMS: RoomProfile[] = [
  room("Amphi A", { co2: { scale: 1.6, offset: 150 }, pm25: { scale: 1.1, offset: 0 }, temp: { offset: 1.2 }, hum: { offset: 4 }, snd: { scale: 1.4 }, lag_s: 60, noise: 0.06, rssi: -64 }),
  room("Amphi B", { co2: { scale: 1.4, offset: 80 }, pm25: { scale: 1, offset: 0 }, temp: { offset: 0.8 }, hum: { offset: 3 }, snd: { scale: 1.2 }, lag_s: 180, noise: 0.05, rssi: -70 }),
  room("Salle 101", { co2: { scale: 1.15, offset: 40 }, pm25: { scale: 0.9, offset: 0 }, temp: { offset: 0.3 }, hum: { offset: 1 }, snd: { scale: 1 }, lag_s: 120, noise: 0.05, rssi: -58 }),
  room("Salle 102", { co2: { scale: 1.1, offset: 20 }, pm25: { scale: 0.9, offset: 1 }, temp: { offset: -0.2 }, hum: { offset: 2 }, snd: { scale: 0.9 }, lag_s: 240, noise: 0.05, rssi: -66 }),
  room("Salle 203", { co2: { scale: 1, offset: 0 }, pm25: { scale: 0.8, offset: 0 }, temp: { offset: 0.6 }, hum: { offset: -2 }, snd: { scale: 0.8 }, lag_s: 300, noise: 0.04, rssi: -74 }),
  room("Bibliothèque", { co2: { scale: 0.8, offset: 0 }, pm25: { scale: 0.6, offset: 0 }, temp: { offset: 0 }, hum: { offset: -1 }, snd: { scale: 0.3 }, lag_s: 420, noise: 0.03, rssi: -61 }),
  room("Cafétéria", { co2: { scale: 1.2, offset: 60 }, pm25: { scale: 1.8, offset: 4 }, temp: { offset: 1.5 }, hum: { offset: 6 }, snd: { scale: 1.8 }, lag_s: 90, noise: 0.08, rssi: -69 }),
  room("Labo IoT", { co2: { scale: 1.05, offset: 30 }, pm25: { scale: 1, offset: 0 }, temp: { offset: 1 }, hum: { offset: -3 }, snd: { scale: 1.1 }, lag_s: 30, noise: 0.05, rssi: -55 }),
  room("Salle serveurs", { co2: { scale: 0.7, offset: 0 }, pm25: { scale: 0.5, offset: 0 }, temp: { offset: 4.5 }, hum: { offset: -15 }, snd: { scale: 1.5 }, lag_s: 600, noise: 0.03, rssi: -78 }),
  room("Hall d'entrée", { co2: { scale: 0.85, offset: 0 }, pm25: { scale: 1.3, offset: 2 }, temp: { offset: -2.5 }, hum: { offset: 5 }, snd: { scale: 1.6 }, lag_s: 150, noise: 0.07, rssi: -72 }),
];
