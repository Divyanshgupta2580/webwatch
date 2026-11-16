/**
 * Times the Add-a-site flow against local fake stores with the default polite delay (1 s per host).
 *   npx tsx --disable-warning=ExperimentalWarning server/scripts/time-add-site.ts [shopify|woocommerce|jsonld ...]
 */
import { openDb, setDb } from "../src/db/index.js";
import { buildApp } from "../src/app.js";
import { startFakeStore, StoreKind } from "../test/fakestores.js";

process.env.WEBWATCH_QUIET = "1";
setDb(openDb(":memory:"));
const app = await buildApp();
const api = async (method: string, url: string, payload?: any) => (await app.inject({ method: method as any, url, payload })).json();

const kinds = (process.argv.slice(2).length ? process.argv.slice(2) : ["shopify", "woocommerce", "jsonld"]) as StoreKind[];
const sizes: Record<StoreKind, { products: number; variableEvery?: number }> = {
  shopify: { products: 1000 },
  woocommerce: { products: 300, variableEvery: 5 },
  jsonld: { products: 40 },
};
const s = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

for (const kind of kinds) {
  const store = await startFakeStore(kind, { ...sizes[kind], latencyMs: 80 });
  let t = Date.now();
  const d = await api("POST", "/api/sites/detect", { url: store.base });
  const detectMs = Date.now() - t;
  const detectHits = store.hits.length;
  t = Date.now();
  const site = await api("POST", "/api/sites", { url: d.url, adapter: d.adapter, name: kind });
  let firstMs = 0;
  let detail: any;
  for (;;) {
    detail = await api("GET", `/api/sites/${site.id}`);
    if (!firstMs && detail.counts.total > 0) firstMs = Date.now() - t;
    if (detail.baseline_done || detail.last_status === "error") break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const baseMs = Date.now() - t;
  console.log(
    `${kind.padEnd(12)} detect ${s(detectMs)} (${detectHits} req, adapter=${d.adapter}, count=${d.count}${d.more ? "+" : ""}) | ` +
      `after "Start watching": first products ${s(firstMs)}, all ${detail.counts.total} in ${s(baseMs)} (${store.hits.length - detectHits} req)`,
  );
  await store.close();
}
await app.close();
