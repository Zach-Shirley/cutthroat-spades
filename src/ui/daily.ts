import { load, save } from "./storage";

export const DAILY_PLAYED_KEY = "cutthroat-spades.dailyPlayed";

/** Local calendar date as "YYYY-MM-DD". */
export function dateKey(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Deterministic uint32 seed for a date key (FNV-1a), so everyone gets the same deals that day. */
export function dailySeed(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** "Dec 4" for "2026-12-04". */
export function dailyLabel(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function dailyPlayed(key: string = dateKey()): boolean {
  return load<string | null>(DAILY_PLAYED_KEY, null) === key;
}

export function markDailyPlayed(key: string) {
  save(DAILY_PLAYED_KEY, key);
}
