/** Background "add many sites" jobs: detect each URL's store type, add it, and stagger first checks. */
import crypto from "node:crypto";
import { getDb, Row } from "../db/index.js";
import { detectAdapter, liveContext } from "../adapters/index.js";
import { getSettings } from "../settings.js";
import { log } from "../log.js";

export interface BulkItem {
  url: string;
  status: "waiting" | "detecting" | "added" | "skipped" | "failed";
  siteId?: number;
  adapter?: string;
  message?: string;
}
export interface BulkJob {
  id: string;
  done: boolean;
  items: BulkItem[];
}

export const bulkJobs = new Map<string, BulkJob>();
const PARALLEL = 3;
const FIRST_CHECK_SPACING_S = 20;

const host = (u: string) => new URL(u).hostname.replace(/^www\./, "");

export function startBulkAdd(urls: string[], intervalMinutes: number, tags: string, detect = detectAdapter): string {
  const id = crypto.randomUUID();
  const job: BulkJob = { id, done: false, items: urls.map((url) => ({ url, status: "waiting" })) };
  bulkJobs.set(id, job);
  // forget finished jobs after an hour
  setTimeout(() => bulkJobs.delete(id), 3600_000).unref();

  const interval = Math.max(getSettings().minIntervalMinutes, intervalMinutes);
  const cleanTags = tags
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
    .join(", ");
  let next = 0;
  let added = 0;

  const worker = async () => {
    while (next < job.items.length) {
      const item = job.items[next++];
      const db = getDb();
      const existing = db.prepare("SELECT id FROM sites WHERE url = ?").get(item.url) as Row | undefined;
      if (existing) {
        Object.assign(item, { status: "skipped", siteId: existing.id, message: "Already watching this address" });
        continue;
      }
      item.status = "detecting";
      try {
        const adapter = await detect(item.url, liveContext());
        // Spread first checks out so a big import doesn't hit everything at once.
        const first = new Date(Date.now() + added++ * FIRST_CHECK_SPACING_S * 1000).toISOString();
        const r = db
          .prepare("INSERT INTO sites (name, url, adapter, config, interval_minutes, enabled, next_check_at, tags) VALUES (?, ?, ?, '{}', ?, 1, ?, ?)")
          .run(host(item.url), item.url, adapter.id, interval, first, cleanTags);
        Object.assign(item, {
          status: "added",
          siteId: Number(r.lastInsertRowid),
          adapter: adapter.id,
          message: adapter.id === "page" ? "No product feed found; watching the page text (you can pick products later)" : undefined,
        });
      } catch (e: any) {
        Object.assign(item, { status: "failed", message: String(e?.message ?? e) });
      }
    }
  };

  void Promise.all(Array.from({ length: Math.min(PARALLEL, urls.length) }, worker)).then(() => {
    job.done = true;
    log.info(`Bulk add finished: ${job.items.filter((i) => i.status === "added").length} of ${job.items.length} added`);
  });
  return id;
}
