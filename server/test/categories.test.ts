/**
 * Tracking one category, several, or the whole store: URL parsing, category-restricted scans
 * (fake Shopify / WooCommerce stores) and quiet handling when the user changes the categories later.
 */
import http from "node:http";
import { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { collectionFromUrl, shopifyAdapter } from "../src/adapters/shopify.js";
import { wooAdapter, wooCategoryFromUrl } from "../src/adapters/woocommerce.js";
import type { AdapterContext } from "../src/adapters/types.js";
import { diffProducts, KnownProduct } from "../src/diff/products.js";
import { openDb, setDb, getDb, Row } from "../src/db/index.js";
import { updateSettings } from "../src/settings.js";
import { buildApp } from "../src/app.js";

process.env.WEBWATCH_QUIET = "1";

/** Fake AdapterContext: answers getJson from a routing function and records every URL asked for. */
function fakeCtx(route: (u: URL) => any): AdapterContext & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    getText: async () => "",
    getJson: async (url: string) => {
      calls.push(url);
      return route(new URL(url)) ?? null;
    },
    getHtml: async () => ({ html: "" }),
  };
}

describe("category URLs", () => {
  it.each([
    ["https://7ohresellers.com/product-category/7-hydroxy-products/", ["7-hydroxy-products"]],
    ["https://shop.test/product-category/brands/7seas/", ["7seas"]],
    ["https://shop.test/product-category/kratom/page/3/", ["kratom"]],
    ["https://shop.test/fr/categorie-produit/chaussures/", ["chaussures"]],
    ["https://shop.test/shop/?product_cat=hats,caps", ["hats", "caps"]],
    ["https://shop.test/", []],
    ["https://shop.test/shop/", []],
    ["https://shop.test/product/some-thing/", []],
  ])("woocommerce %s", (url, slugs) => expect(wooCategoryFromUrl(url)).toEqual(slugs));

  it.each([
    ["https://shop.test/collections/sale", { handle: "sale", prefix: "/" }],
    ["https://shop.test/collections/Sale?page=2", { handle: "sale", prefix: "/" }],
    ["https://shop.test/en-ca/collections/new-arrivals", { handle: "new-arrivals", prefix: "/en-ca/" }],
    ["https://shop.test/collections/all", null],
    ["https://shop.test/", null],
    ["https://shop.test/products/tee", null],
  ])("shopify %s", (url, want) => expect(collectionFromUrl(url)).toEqual(want));
});

// ---------- Shopify ----------
const sp = (id: number) => ({ id, title: `P${id}`, handle: `p${id}`, variants: [{ id: id * 10, title: "Default Title", price: "10.00", available: true }] });
const shopCollections: Record<string, number[]> = { sale: [1, 2], shoes: [2, 3], hats: [4] };
const shopifyRoute = (u: URL) => {
  if (u.pathname === "/cart.js") return { currency: "USD" };
  if (u.pathname === "/collections.json") {
    return u.searchParams.get("page") === "1"
      ? { collections: Object.entries(shopCollections).map(([h, ids], i) => ({ id: 100 + i, handle: h, title: h.toUpperCase(), products_count: ids.length })) }
      : { collections: [] };
  }
  if (u.searchParams.get("page") !== "1") return { products: [] };
  if (u.pathname === "/products.json") return { products: [1, 2, 3, 4, 5].map(sp) };
  const m = u.pathname.match(/\/collections\/([^/]+)\/products\.json$/);
  return m ? { products: (shopCollections[m[1]] ?? []).map(sp) } : null;
};
const ids = (r: { products: { externalId: string }[] }) => r.products.map((p) => p.externalId).sort();

describe("shopify categories", () => {
  it("a collection URL with no saved choice scans just that collection", async () => {
    const ctx = fakeCtx(shopifyRoute);
    expect(ids(await shopifyAdapter.scan("https://shop.test/collections/sale", {}, ctx))).toEqual(["1", "2"]);
  });

  it("several collections are merged without duplicates", async () => {
    const ctx = fakeCtx(shopifyRoute);
    const r = await shopifyAdapter.scan("https://shop.test/collections/sale", { categories: [{ id: "100", slug: "sale", name: "Sale" }, { id: "101", slug: "shoes", name: "Shoes" }] }, ctx);
    expect(ids(r)).toEqual(["1", "2", "3"]);
    expect(r.complete).toBe(true);
  });

  it("an empty choice means the whole store, even from a collection URL", async () => {
    const ctx = fakeCtx(shopifyRoute);
    expect(ids(await shopifyAdapter.scan("https://shop.test/collections/sale", { categories: [] }, ctx))).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("lists collections and finds the one in the URL", async () => {
    const ctx = fakeCtx(shopifyRoute);
    const r = await shopifyAdapter.categories!("https://shop.test/collections/shoes", ctx);
    expect(r.categories.map((c) => c.name)).toEqual(["HATS", "SALE", "SHOES"]);
    expect(r.fromUrl).toEqual([expect.objectContaining({ id: "101", slug: "shoes", count: 2 })]);
    // a hidden collection that isn't listed still works by its handle
    const hidden = await shopifyAdapter.categories!("https://shop.test/collections/secret-drop", ctx);
    expect(hidden.fromUrl).toEqual([{ id: "secret-drop", slug: "secret-drop", name: "Secret Drop" }]);
    expect(await shopifyAdapter.countAll!("https://shop.test/collections/shoes", ctx)).toEqual({ count: 5, complete: true });
  });
});

// ---------- WooCommerce ----------
const wp = (id: number) => ({ id, name: `W${id}`, permalink: `https://woo.test/product/w${id}/`, prices: { price: "1000", currency_minor_unit: 2 }, is_in_stock: true, variations: [] });
const wooCats = [
  { id: 1208, name: "7-Hydroxy Products", slug: "7-hydroxy-products", parent: 0, count: 2, permalink: "https://woo.test/product-category/7-hydroxy-products/" },
  { id: 3003, name: "Extract &amp; Tablets", slug: "tablets", parent: 1208, count: 2, permalink: "https://woo.test/product-category/7-hydroxy-products/tablets/" },
  { id: 936, name: "Brands", slug: "brands", parent: 0, count: 1, permalink: "https://woo.test/shop-by/brands/" },
];
const wooMembers: Record<string, number[]> = { "1208": [1, 2], "3003": [2, 3], "936": [4] };
const wooRoute = (u: URL) => {
  if (u.pathname === "/wp-json/wc/store/v1/products/categories") return wooCats;
  if (u.pathname !== "/wp-json/wc/store/v1/products") return null;
  if (u.searchParams.get("page") !== "1") return [];
  const cat = u.searchParams.get("category");
  // Like a sloppy store: products in several categories are listed more than once.
  return cat ? cat.split(",").flatMap((c) => (wooMembers[c] ?? []).map(wp)) : [1, 2, 3, 4, 5].map(wp);
};

describe("woocommerce categories", () => {
  it("a category URL resolves to its id and only that category is scanned", async () => {
    const ctx = fakeCtx(wooRoute);
    const r = await wooAdapter.scan("https://woo.test/product-category/7-hydroxy-products/", {}, ctx);
    expect(ids(r)).toEqual(["1", "2"]);
    expect(ctx.calls.some((c) => c.includes("category=1208"))).toBe(true);
  });

  it("several categories in one request, duplicates dropped", async () => {
    const ctx = fakeCtx(wooRoute);
    const r = await wooAdapter.scan("https://woo.test/", { categories: [{ id: "1208", slug: "7-hydroxy-products", name: "7-Hydroxy" }, { id: "3003", slug: "tablets", name: "Tablets" }] }, ctx);
    expect(ids(r)).toEqual(["1", "2", "3"]);
    expect(ctx.calls.filter((c) => c.includes("/categories"))).toEqual([]); // saved ids: no lookup needed
  });

  it("whole store when the choice is empty or the URL is the homepage", async () => {
    expect(ids(await wooAdapter.scan("https://woo.test/product-category/brands/", { categories: [] }, fakeCtx(wooRoute)))).toEqual(["1", "2", "3", "4", "5"]);
    expect(ids(await wooAdapter.scan("https://woo.test/", {}, fakeCtx(wooRoute)))).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("an unknown category slug falls back to the whole store with a warning", async () => {
    const r = await wooAdapter.scan("https://woo.test/product-category/nope/", {}, fakeCtx(wooRoute));
    expect(r.products).toHaveLength(5);
    expect(r.warnings?.[0]).toMatch(/whole store/);
  });

  it("lists categories with decoded names; matches nested and custom-base URLs", async () => {
    const ctx = fakeCtx(wooRoute);
    const nested = await wooAdapter.categories!("https://woo.test/product-category/7-hydroxy-products/tablets/", ctx);
    expect(nested.categories.find((c) => c.id === "3003")).toMatchObject({ name: "Extract & Tablets", parent: "1208", count: 2 });
    expect(nested.fromUrl.map((c) => c.id)).toEqual(["3003"]);
    expect((await wooAdapter.categories!("https://woo.test/shop-by/brands/", ctx)).fromUrl.map((c) => c.id)).toEqual(["936"]);
    expect((await wooAdapter.categories!("https://woo.test/", ctx)).fromUrl).toEqual([]);
  });
});

// ---------- changing categories later ----------
const known = (id: string, over: Partial<KnownProduct> = {}): KnownProduct => ({
  id: Number(id), externalId: id, title: `P${id}`, price: 10, available: true, quantity: null, variants: [], removedAt: null, missingCount: 0, ...over,
});
const snap = (id: string, price = 10) => ({ externalId: id, title: `P${id}`, price, available: true, quantity: null });

describe("diff when the categories change", () => {
  it("products entering are silent and products leaving are set aside, not removed", () => {
    const d = diffProducts([known("1"), known("2", { missingCount: 1 })], [snap("1"), snap("3")], { complete: true, baseline: false, scopeChanged: true });
    expect(d.events).toEqual([]);
    expect(d.outOfScope).toEqual(["2"]);
    expect(d.removed).toEqual([]);
  });

  it("a set-aside product coming back compares nothing (its old price is stale)", () => {
    const back = known("2", { removedAt: "2026-01-01", outOfScope: true, price: 50 });
    expect(diffProducts([back], [snap("2", 10)], { complete: true, baseline: false, scopeChanged: true }).events).toEqual([]);
    // the store moving it into the tracked category later is news to the user
    expect(diffProducts([back], [snap("2", 10)], { complete: true, baseline: false }).events.map((e) => e.type)).toEqual(["NEW"]);
  });

  it("an incomplete scan sets nothing aside", () => {
    expect(diffProducts([known("1")], [], { complete: false, baseline: false, scopeChanged: true }).outOfScope).toEqual([]);
  });
});

describe("changing categories on a site (fake Shopify store)", () => {
  let server: http.Server;
  let base = "";
  let app: Awaited<ReturnType<typeof buildApp>>;
  let siteId: number;
  const cols: Record<string, number[]> = { sale: [1, 2], shoes: [2, 3] };
  let all = [1, 2, 3, 4];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const u = new URL(req.url ?? "/", "http://x");
      res.setHeader("Content-Type", "application/json");
      const page = u.searchParams.get("page") ?? "1";
      if (u.pathname === "/collections.json") {
        return res.end(JSON.stringify({ collections: page === "1" ? Object.entries(cols).map(([h, l], i) => ({ id: i + 1, handle: h, title: h, products_count: l.length })) : [] }));
      }
      if (u.pathname === "/products.json") return res.end(JSON.stringify({ products: page === "1" ? all.map(sp) : [] }));
      const m = u.pathname.match(/^\/collections\/([^/]+)\/products\.json$/);
      if (m && cols[m[1]]) return res.end(JSON.stringify({ products: page === "1" ? cols[m[1]].map(sp) : [] }));
      res.statusCode = 404;
      res.end();
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    setDb(openDb(":memory:"));
    updateSettings({ requestDelayMs: 0 });
    app = await buildApp();
  });
  afterAll(async () => {
    await app.close();
    server.close();
  });

  const api = async (method: string, url: string, payload?: any) => {
    const r = await app.inject({ method: method as any, url, payload });
    return { status: r.statusCode, body: r.json() };
  };
  const check = async () => (await api("POST", `/api/sites/${siteId}/check`)).body;
  const events = async () => (await api("GET", `/api/events?site_id=${siteId}`)).body.map((e: any) => `${e.type}:${e.title}`).sort();
  const active = async () => (await api("GET", `/api/sites/${siteId}/products`)).body.items.map((p: any) => p.title).sort();
  const setCategories = (categories: any[]) => api("PATCH", `/api/sites/${siteId}`, { config: { categories } });

  it("the categories endpoint lists collections and the one in the URL", async () => {
    const { body } = await api("POST", "/api/stores/categories", { url: `${base}/collections/sale`, adapter: "shopify" });
    expect(body.supported).toBe(true);
    expect(body.fromUrl.map((c: any) => c.slug)).toEqual(["sale"]);
    expect((await api("POST", "/api/stores/count", { url: base, adapter: "shopify" })).body).toEqual({ count: 4, complete: true });
  });

  it("baseline of one collection", async () => {
    const { body } = await api("POST", "/api/sites", { url: `${base}/collections/sale`, adapter: "shopify", name: "Cats", config: { categories: [{ id: "1", slug: "sale", name: "sale" }] } });
    siteId = body.id;
    for (let i = 0; i < 100 && !(await api("GET", `/api/sites/${siteId}`)).body.last_checked_at; i++) await new Promise((r) => setTimeout(r, 30));
    expect(await active()).toEqual(["P1", "P2"]);
    expect(await check()).toMatchObject({ status: "ok", changes: 0 });
  });

  it("switching to another collection raises no new/removed alerts, now or on later checks", async () => {
    await setCategories([{ id: "2", slug: "shoes", name: "shoes" }]);
    expect(await check()).toMatchObject({ status: "ok", changes: 0 });
    expect(await active()).toEqual(["P2", "P3"]);
    // P1 left the selection: not listed as removed from the store either
    expect((await api("GET", `/api/sites/${siteId}/products?filter=removed`)).body.items).toEqual([]);
    expect((await api("GET", `/api/sites/${siteId}`)).body.counts.removed).toBe(0);
    expect(await check()).toMatchObject({ changes: 0 });
    expect(await check()).toMatchObject({ changes: 0 }); // well past REMOVAL_CONFIRMATIONS
    expect(await events()).toEqual([]);
  });

  it("after the switch, real changes in the chosen collection still alert", async () => {
    cols.shoes = [2, 3, 1, 9]; // P1 moved in by the store, P9 brand new
    all = [1, 2, 3, 4, 9];
    expect(await check()).toMatchObject({ changes: 2 });
    expect(await events()).toEqual(["NEW:P1", "NEW:P9"]);
  });

  it("widening to the whole store is a silent baseline too", async () => {
    await setCategories([]);
    expect(await check()).toMatchObject({ changes: 0 });
    expect(await active()).toEqual(["P1", "P2", "P3", "P4", "P9"]);
    const p4 = getDb().prepare("SELECT out_of_scope_at, removed_at FROM products WHERE site_id = ? AND external_id = '4'").get(siteId) as Row;
    expect(p4).toMatchObject({ out_of_scope_at: null, removed_at: null });
  });
});
