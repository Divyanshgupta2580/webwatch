/**
 * Load test: 300 sites (30 fake stores × 10 collections, 200 products × 2 options each) through the real
 * scheduler, checker and API. Run:  npx tsx --disable-warning=ExperimentalWarning server/scripts/loadtest.ts
 *
 * Checks: every site completes a cycle, no store ever sees two requests at once (per-host limit),
 * and dashboard API calls stay fast with ~60k products / 120k variants in the database.
 */
import http from "node:http";
import { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

process.env.WEBWATCH_QUIET = "1";
process.env.WEBWATCH_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "webwatch-load-"));

const { openDb, setDb, getDb } = await import("../src/db/index.js");
const { updateSettings } = await import("../src/settings.js");
const { buildApp } = await import("../src/app.js");
const { tick } = await import("../src/engine/scheduler.js");

const STORES = 30;
const COLLECTIONS = 10;
const PRODUCTS = 200;
let round = 0;

interface Store {
  server: http.Server;
  base: string;
  inFlight: number;
  maxInFlight: number;
  requests: number;
}

function products(storeIdx: number, coll: number) {
  return Array.from({ length: PRODUCTS }, (_, i) => {
    const id = storeIdx * 1_000_000 + coll * 1000 + i;
    // round 2: every 10th product changes price, every 25th sells out, one new product per collection
    const bump = round > 0 && i % 10 === 0 ? 5 : 0;
    const out = round > 0 && i % 25 === 0;
    return {
      id,
      title: `Item ${storeIdx}-${coll}-${i}`,
      handle: `item-${id}`,
      images: [],
      variants: [
        { id: id * 10 + 1, title: "S", price: (20 + (i % 50) + bump).toFixed(2), available: !out },
        { id: id * 10 + 2, title: "M", price: (22 + (i % 50)).toFixed(2), available: true },
      ],
    };
  }).concat(round > 0 ? [{ id: storeIdx * 1_000_000 + coll * 1000 + 999, title: "Fresh drop", handle: "fresh", images: [], variants: [{ id: 1, title: "Default Title", price: "99.00", available: true }] } as any] : []);
}

async function startStore(idx: number): Promise<Store> {
  const store: Store = { server: null as any, base: "", inFlight: 0, maxInFlight: 0, requests: 0 };
  store.server = http.createServer(async (req, res) => {
    store.inFlight++;
    store.requests++;
    store.maxInFlight = Math.max(store.maxInFlight, store.inFlight);
    await new Promise((r) => setTimeout(r, 15)); // pretend network latency
    const m = req.url?.match(/^\/collections\/c(\d+)\/products\.json\?.*page=(\d+)/);
    if (m) {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ products: m[2] === "1" ? products(idx, Number(m[1])) : [] }));
    } else if (req.url?.includes("cart.js")) {
      res.setHeader("Content-Type", "application/json");
      res.end('{"currency":"USD"}');
    } else {
      res.statusCode = 404;
      res.end();
    }
    store.inFlight--;
  });
  await new Promise<void>((r) => store.server.listen(0, "127.0.0.1", () => r()));
  store.base = `http://127.0.0.1:${(store.server.address() as AddressInfo).port}`;
  return store;
}

const ms = (t: number) => `${(performance.now() - t).toFixed(0)} ms`;

async function cycle(label: string, sites: number) {
  const t = performance.now();
  getDb().prepare("UPDATE sites SET next_check_at = ?").run(new Date(0).toISOString());
  const checked = () => (getDb().prepare("SELECT COUNT(*) c FROM sites WHERE next_check_at > ?").get(new Date().toISOString()) as any).c as number;
  while (checked() < sites) {
    await tick();
    await new Promise((r) => setTimeout(r, 50));
  }
  console.log(`${label}: ${sites} sites checked in ${ms(t)}`);
}

const stores = await Promise.all(Array.from({ length: STORES }, (_, i) => startStore(i)));
setDb(openDb(path.join(process.env.WEBWATCH_DATA_DIR!, "load.db")));
updateSettings({ requestDelayMs: 0, maxConcurrentChecks: 4, respectRobots: false });
const app = await buildApp();
const api = async (url: string) => {
  const t = performance.now();
  const r = await app.inject({ url });
  if (r.statusCode !== 200) throw new Error(`${url} -> ${r.statusCode}`);
  return { ms: performance.now() - t, body: r.json() };
};

// Add 300 sites
const insert = getDb().prepare("INSERT INTO sites (name, url, adapter, config, interval_minutes, enabled, next_check_at, tags) VALUES (?, ?, 'shopify', '{}', 60, 1, ?, ?)");
for (const [i, s] of stores.entries())
  for (let c = 0; c < COLLECTIONS; c++) insert.run(`Store ${i} / c${c}`, `${s.base}/collections/c${c}`, new Date(0).toISOString(), i % 2 ? "even" : "odd");
const total = STORES * COLLECTIONS;

await cycle("Baseline", total);
round = 1;
await cycle("Change cycle", total);

const counts = getDb()
  .prepare("SELECT (SELECT COUNT(*) FROM products) p, (SELECT COUNT(*) FROM variants) v, (SELECT COUNT(*) FROM change_events) e, (SELECT COUNT(*) FROM sites WHERE last_status = 'error') err")
  .get() as any;
console.log(`Database: ${counts.p} products, ${counts.v} variants, ${counts.e} change events, ${counts.err} failed sites`);

const timings: [string, number][] = [];
for (const url of ["/api/sites", "/api/stats", "/api/events?limit=100", "/api/sites/150/products?limit=100", "/api/sites/150/product-facets", "/api/products/30000", "/api/tags"]) {
  // warm once, then measure
  await api(url);
  const { ms: t } = await api(url);
  timings.push([url, t]);
}
console.table(timings.map(([u, t]) => ({ endpoint: u, ms: Number(t.toFixed(1)) })));

const worstHost = Math.max(...stores.map((s) => s.maxInFlight));
const slowest = Math.max(...timings.map((t) => t[1]));
const expectedEvents = total * (PRODUCTS / 10 + PRODUCTS / 25 + 1); // grouped per product per type
console.log(`Max simultaneous requests seen by any one store: ${worstHost}`);
const ok = worstHost === 1 && counts.err === 0 && counts.e === expectedEvents && slowest < 300;
console.log(ok ? "PASS" : `FAIL (expected ${expectedEvents} events, max 1 request per store, API < 300 ms)`);

await app.close();
for (const s of stores) s.server.close();
getDb().close(); // Windows can't delete an open database file
fs.rmSync(process.env.WEBWATCH_DATA_DIR!, { recursive: true, force: true });
process.exit(ok ? 0 : 1);
