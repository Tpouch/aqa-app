// School mode: the Epitech course's campus network (one physical board and
// simulated ones). Normal by default; the choice stays in this browser, like the
// theme. The same rule runs inline in index.html before the bundle loads.
import { useSyncExternalStore } from "react";
import { storageSet } from "./storage";

export type Mode = "normal" | "school";
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const KEY = "aqa-mode";

export function readMode(store?: Pick<Storage, "getItem">): Mode {
  try {
    return (store ?? localStorage).getItem(KEY) === "school" ? "school" : "normal";
  } catch {
    return "normal";
  }
}

let current: Mode = readMode();
const listeners = new Set<() => void>();

export const getMode = (): Mode => current;

/** Switches the mode, keeps it in storage when it can, and marks <html data-mode>. */
export function setMode(m: Mode, store?: Store): void {
  current = m;
  storageSet(KEY, m, store);
  if (typeof document !== "undefined") document.documentElement.dataset.mode = m;
  for (const fn of listeners) fn();
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Re-renders the caller when the mode changes. */
export function useMode(): Mode {
  return useSyncExternalStore(subscribe, getMode, getMode);
}
