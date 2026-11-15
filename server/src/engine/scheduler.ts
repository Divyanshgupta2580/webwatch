import fs from "node:fs";
import path from "node:path";
import { getDb, nowIso, Row } from "../db/index.js";
import { getSettings } from "../settings.js";
import { paths } from "../config.js";
import { isRunning, runCheck } from "./checker.js";
import { log } from "../log.js";

let timer: NodeJS.Timeout | null = null;
let lastCleanup = 0;
const active = new Set<Promise<unknown>>();

async function tick() {
  const s = getSettings();
  const free = s.maxConcurrentChecks - active.size;
  if (free > 0) {
    const due = getDb()
      .prepare(
        `SELECT id FROM sites WHERE enabled = 1 AND (next_check_at IS NULL OR next_check_at <= ?)
         ORDER BY COALESCE(next_check_at, '') LIMIT ?`,
      )
      .all(nowIso(), free + active.size) as Row[];
    for (const { id } of due) {
      if (active.size >= s.maxConcurrentChecks) break;
      if (isRunning(id)) continue;
      const p = runCheck(id).catch((e) => log.error(e)).finally(() => active.delete(p));
      active.add(p);
    }
  }
  if (Date.now() - lastCleanup > 6 * 3600_000) {
    lastCleanup = Date.now();
    try {
      cleanup();
    } catch (e) {
      log.error("Cleanup failed", e);
    }
  }
}

/** Delete old events/snapshots/runs past the retention window. Price history is kept. */
export function cleanup() {
  const db = getDb();
  const cutoff = new Date(Date.now() - getSettings().retentionDays * 86400_000).toISOString();
  const snaps = db.prepare("SELECT snapshot FROM change_events WHERE at < ? AND snapshot IS NOT NULL").all(cutoff) as Row[];
  for (const { snapshot } of snaps) {
    const file = path.join(paths.snapshots, snapshot);
    if (file.startsWith(paths.snapshots)) fs.rmSync(file, { force: true });
  }
  db.prepare("DELETE FROM change_events WHERE at < ?").run(cutoff);
  db.prepare("DELETE FROM check_runs WHERE started_at < ?").run(cutoff);
  // keep the 20 most recent page states per site
  db.exec(`DELETE FROM page_states WHERE id NOT IN (
    SELECT id FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY site_id ORDER BY id DESC) rn FROM page_states) WHERE rn <= 20)`);
}

export function startScheduler() {
  if (timer) return;
  timer = setInterval(() => void tick(), 15_000);
  setTimeout(() => void tick(), 2_000);
  log.info("Scheduler started");
}

export function stopScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}
