/**
 * Adding a site should feel fast: the preview is a quick first-page look, the first check reuses what
 * the preview downloaded, and products are saved as they're read so choosing can start early.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDb, setDb, getDb, Row } from "../src/db/index.js";
import { updateSettings } from "../src/settings.js";
import { buildApp } from "../src/app.js";
import { liveContext, type AdapterContext } from "../src/adapters/index.js";
import { runCheck } from "../src/engine/checker.js";
import { startFakeStore, FakeStore } from "./fakestores.js";

process.env.WEBWATCH_QUIET = "1";

let app: Awaited<ReturnType<typeof buildApp>>;
const stores: FakeStore[] = [];

beforeAll(async () => {
  setDb(openDb(":memory:"));
  updateSettings({ requestDelayMs: 0 });
  app = await buildApp();
});
afterAll(async () => {
  await app.close();
  await Promise.all(stores.map((s) => s.close()));
});

const api = async (method: string, url: string, payload?: any) => {
  const r = await app.inject({ method: method as any, url, payload });
  return { status: r.statusCode, body: r.json() };
};
const store = async (...args: Parameters<typeof startFakeStore>) => {
  const s = await startFakeStore(...args);
  stores.push(s);
  return s;
};
const waitIdle = async (id: number) => {
  for (let i = 0; i < 200; i++) {
    const { body } = await api("GET", `/api/sites/${id}`);
    if (!body.running && body.last_checked_at) return body;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("check never finished");
};

describe("quick preview", () => {
  it("Shopify: reads only the first page, then the first check doesn't fetch it again", async () => {
    const s = await store("shopify", { products: 600 });
    const { body } = await api("POST", "/api/sites/detect", { url: s.base });
    expect(body).toMatchObject({ adapter: "shopify", count: 250, more: true });
    expect(body.preview).toHaveLength(12);
    expect(s.hits.filter((h) => h.startsWith("/products.json"))).toEqual(["/products.json?limit=250&page=1"]);

    const created = await api("POST", "/api/sites", { url: body.url, adapter: "shopify", name: "Big" });
    const site = await waitIdle(created.body.id);
    expect(site.counts.total).toBe(600);
    expect(s.hits.filter((h) => h.startsWith("/products.json"))).toEqual([
      "/products.json?limit=250&page=1",
      "/products.json?limit=250&page=2",
      "/products.json?limit=250&page=3",
    ]);
    expect(s.hits.filter((h) => h === "/cart.js")).toHaveLength(1);
  });

  it("WooCommerce: skips the per-variation requests", async () => {
    const s = await store("woocommerce", { products: 150, variableEvery: 5 });
    const { body } = await api("POST", "/api/sites/detect", { url: s.base });
    expect(body).toMatchObject({ adapter: "woocommerce", count: 100, more: true });
    expect(s.hits.some((h) => /\/products\/\d+/.test(h))).toBe(false);

    // The first check still reads every page and the variations.
    const created = await api("POST", "/api/sites", { url: body.url, adapter: "woocommerce", name: "Woo" });
    const site = await waitIdle(created.body.id);
    expect(site.counts.total).toBe(150);
    const variants = getDb().prepare("SELECT COUNT(*) c FROM variants v JOIN products p ON p.id = v.product_id WHERE p.site_id = ?").get(created.body.id) as Row;
    expect(variants.c).toBe(30 * 3);
  });

  it("structured-data shops: samples a few product pages and estimates the total", async () => {
    const s = await store("jsonld", { products: 40 });
    const { body } = await api("POST", "/api/sites/detect", { url: s.base });
    expect(body).toMatchObject({ adapter: "jsonld", count: 3, more: true, estimatedTotal: 40 });
    expect(s.hits.filter((h) => h.startsWith("/product/"))).toHaveLength(3);

    const created = await api("POST", "/api/sites", { url: body.url, adapter: "jsonld", name: "LD" });
    const site = await waitIdle(created.body.id);
    expect(site.counts.total).toBe(40);
    // The three sampled pages (and the listing) weren't downloaded twice.
    expect(s.hits.filter((h) => h === "/product/p1")).toHaveLength(1);
    expect(s.hits.filter((h) => h === "/")).toHaveLength(1);
  });

  it("small stores are complete in the preview", async () => {
    const s = await store("shopify", { products: 5 });
    const { body } = await api("POST", "/api/sites/detect", { url: s.base });
    expect(body).toMatchObject({ adapter: "shopify", count: 5, more: false });
  });
});

describe("progressive first check", () => {
  it("saves products page by page, and bulk choices made meanwhile apply to later products", async () => {
    const s = await store("shopify", { products: 600 });
    const created = await api("POST", "/api/sites", { url: s.base, adapter: "shopify", name: "Slow" });
    const siteId = created.body.id;
    await waitIdle(siteId); // the automatic first check; start again from scratch with a controllable one
    getDb().prepare("DELETE FROM products WHERE site_id = ?").run(siteId);
    getDb().prepare("UPDATE sites SET baseline_done = 0 WHERE id = ?").run(siteId);

    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const real = liveContext();
    const ctx: AdapterContext = {
      ...real,
      async getJson(url, o) {
        if (url.includes("page=2")) await gate;
        return real.getJson(url, o);
      },
    };
    const check = runCheck(siteId, ctx);
    for (let i = 0; i < 100 && (await api("GET", `/api/sites/${siteId}`)).body.counts.total === 0; i++) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const midway = (await api("GET", `/api/sites/${siteId}`)).body;
    expect(midway.baseline_done).toBe(false);
    expect(midway.running).toBe(true);
    expect(midway.counts.total).toBe(250);

    // "Watch none", then tick one, while the rest is still loading.
    await api("POST", `/api/sites/${siteId}/products/watch`, { watched: false, filter: {} });
    const one = (await api("GET", `/api/sites/${siteId}/products?limit=1`)).body.items[0];
    await api("POST", `/api/sites/${siteId}/products/watch`, { watched: true, ids: [one.id] });

    release();
    expect((await check).status).toBe("ok");
    const done = (await api("GET", `/api/sites/${siteId}`)).body;
    expect(done.baseline_done).toBe(true);
    expect(done.counts.total).toBe(600);
    expect(done.counts.watched).toBe(1);
    // Products arriving in several batches during the first check are not "new" events.
    expect((await api("GET", "/api/events")).body).toEqual([]);
  });
});
