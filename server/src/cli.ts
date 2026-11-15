/**
 * Quick command-line test of an adapter, without touching the database.
 *   npm run check -w server -- https://some-store.com [adapter]
 */
import { openDb, setDb } from "./db/index.js";
import { detectAdapter, getAdapter, liveContext } from "./adapters/index.js";
import { closeBrowser } from "./fetch/browser.js";

setDb(openDb(":memory:"));
const [url, adapterId] = process.argv.slice(2);
if (!url) {
  console.log("Usage: npm run check -w server -- <url> [shopify|woocommerce|jsonld|page]");
  process.exit(1);
}
const ctx = liveContext();
const adapter = adapterId ? getAdapter(adapterId) : await detectAdapter(url, ctx);
console.log(`Adapter: ${adapter.name}`);
const res = await adapter.scan(url, {}, ctx);
if (res.page) console.log(res.page.text.slice(0, 1500));
console.table(
  res.products.slice(0, 25).map((p) => ({ title: p.title.slice(0, 50), price: p.price, available: p.available, qty: p.quantity })),
);
console.log(`${res.products.length} products, complete=${res.complete}`, res.warnings ?? "");
await closeBrowser();
