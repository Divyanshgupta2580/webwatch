import { DatabaseSync } from "node:sqlite";
import { migrations } from "./migrations.js";

export type DB = DatabaseSync;
export type Row = Record<string, any>;

let db: DatabaseSync | null = null;

export function openDb(file: string): DatabaseSync {
  const d = new DatabaseSync(file);
  d.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  migrate(d);
  return d;
}

export function setDb(d: DatabaseSync) {
  db = d;
}

export function getDb(): DatabaseSync {
  if (!db) throw new Error("Database not initialised");
  return db;
}

export function migrate(d: DatabaseSync) {
  d.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY, name TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`);
  const applied = new Set(
    (d.prepare("SELECT version FROM schema_migrations").all() as Row[]).map((r) => r.version),
  );
  for (const m of [...migrations].sort((a, b) => a.version - b.version)) {
    if (applied.has(m.version)) continue;
    tx(d, () => {
      d.exec(m.sql);
      d.prepare("INSERT INTO schema_migrations (version, name) VALUES (?, ?)").run(m.version, m.name);
    });
  }
}

export function tx<T>(d: DatabaseSync, fn: () => T): T {
  d.exec("BEGIN");
  try {
    const r = fn();
    d.exec("COMMIT");
    return r;
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  }
}

export const nowIso = () => new Date().toISOString();

export function parseJson<T>(s: unknown, fallback: T): T {
  if (typeof s !== "string" || !s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}
