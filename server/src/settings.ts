import { getDb, Row } from "./db/index.js";

export interface Settings {
  defaultIntervalMinutes: number;
  minIntervalMinutes: number;
  retentionDays: number;
  userAgent: string;
  respectRobots: boolean;
  maxConcurrentChecks: number;
  /** Delay between requests to the same site (ms) — keeps us polite. */
  requestDelayMs: number;
  /** Take Playwright screenshots of newly found products (needs the browser installed). */
  screenshotNewProducts: boolean;
  /** Base URL used for links in notifications. */
  publicUrl: string;
  /** Max individual events per notification before collapsing into a summary. */
  maxEventsPerMessage: number;
}

export const defaultSettings: Settings = {
  defaultIntervalMinutes: 60,
  minIntervalMinutes: 5,
  retentionDays: 90,
  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 WebWatch/0.1",
  respectRobots: true,
  maxConcurrentChecks: 2,
  requestDelayMs: 1000,
  screenshotNewProducts: false,
  publicUrl: "http://localhost:8000",
  maxEventsPerMessage: 8,
};

export function getSettings(): Settings {
  const rows = getDb().prepare("SELECT key, value FROM settings").all() as Row[];
  const s: any = { ...defaultSettings };
  for (const r of rows) {
    if (r.key in defaultSettings) {
      try {
        s[r.key] = JSON.parse(r.value);
      } catch {
        /* ignore corrupt value */
      }
    }
  }
  return s;
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const db = getDb();
  const stmt = db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  );
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in defaultSettings)) continue;
    const def = (defaultSettings as any)[k];
    if (typeof v !== typeof def) continue;
    stmt.run(k, JSON.stringify(v));
  }
  return getSettings();
}
