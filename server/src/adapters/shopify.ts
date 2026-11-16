import { scopeOf, type Adapter, type AdapterContext, type StoreCategory } from "./types.js";
import type { ProductSnapshot, Variant } from "../types.js";
import { cleanText, numberOrNull, parsePrice } from "./util.js";

const COLLECTION_RE = /^(\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?)collections\/([^/?#]+)/i;

/** Shopify stores expose /products.json (and /collections/<handle>/products.json). */
function endpoint(url: string): { base: string; json: string } {
  const u = new URL(url);
  const m = u.pathname.match(COLLECTION_RE);
  const base = u.origin;
  return { base, json: `${base}${m ? `${m[1]}collections/${m[2]}` : ""}/products.json` };
}

/** The collection a URL points at (".../collections/sale"), or null for the whole store ("/", "/collections/all"). */
export function collectionFromUrl(url: string): { handle: string; prefix: string } | null {
  const m = new URL(url).pathname.match(COLLECTION_RE);
  if (!m) return null;
  const handle = decodeURIComponent(m[2]).toLowerCase();
  if (handle === "all") return null;
  return { handle, prefix: m[1] };
}

const titleFromHandle = (h: string) => h.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

const pageUrl = (json: string, page: number) => `${json}?limit=250&page=${page}`;

/** Page through one products.json feed. */
async function readFeed(ctx: AdapterContext, json: string, maxPages: number, onPage: (list: any[]) => void): Promise<boolean> {
  for (let page = 1; page <= maxPages; page++) {
    const data = await ctx.getJson(pageUrl(json, page));
    const list: any[] = data?.products ?? [];
    onPage(list);
    if (list.length < 250) return true;
  }
  return false;
}


export function mapShopifyProduct(p: any, base: string): ProductSnapshot {
  const variants: Variant[] = (p.variants ?? []).map((v: any) => ({
    id: String(v.id),
    title: v.title === "Default Title" ? p.title : String(v.title ?? ""),
    price: parsePrice(v.price),
    compareAtPrice: parsePrice(v.compare_at_price),
    available: typeof v.available === "boolean" ? v.available : null,
    quantity: numberOrNull(v.inventory_quantity),
    sku: v.sku || undefined,
  }));
  const prices = variants.map((v) => v.price).filter((x): x is number => x != null);
  const avail = variants.map((v) => v.available).filter((x): x is boolean => x != null);
  const qtys = variants.map((v) => v.quantity);
  const compare = (p.variants ?? []).map((v: any) => parsePrice(v.compare_at_price)).filter((x: any) => x != null);
  return {
    externalId: String(p.id),
    title: String(p.title ?? "").trim(),
    url: `${base}/products/${p.handle}`,
    image: p.images?.[0]?.src ?? p.image?.src,
    price: prices.length ? Math.min(...prices) : null,
    compareAtPrice: compare.length ? Math.min(...compare) : null,
    available: avail.length ? avail.some(Boolean) : null,
    quantity: qtys.length && qtys.every((q) => q != null) ? qtys.reduce((a, b) => a! + b!, 0) : null,
    variants: variants.length ? variants : undefined,
    productType: p.product_type ? String(p.product_type) : undefined,
    tags: (Array.isArray(p.tags) ? p.tags : String(p.tags ?? "").split(",")).map((x: string) => String(x).trim()).filter(Boolean),
  };
}

export const shopifyAdapter: Adapter = {
  id: "shopify",
  name: "Shopify store",
  description: "Reads the store's public products.json feed. Paste the store homepage or a /collections/... URL.",
  configFields: [
    { key: "maxPages", label: "Max pages (250 products each)", type: "number", placeholder: "40" },
    { key: "currency", label: "Currency code", type: "text", placeholder: "auto", help: "Detected automatically; set it only if prices show the wrong currency." },
  ],
  async detect(url, ctx) {
    try {
      const { json } = endpoint(url);
      // Ask for the same URL the scan starts with, so the answer doubles as the first page (the context caches it).
      const data = await ctx.getJson(pageUrl(json, 1), { probe: true });
      return !!data && Array.isArray(data.products);
    } catch {
      return false;
    }
  },
  async scan(url, config, ctx, hints) {
    const { base, json } = endpoint(url);
    const maxPages = hints?.quick ? 1 : Number(config.maxPages) || 40;
    const products: ProductSnapshot[] = [];
    // products.json has no currency; the public cart endpoint reports the store's currency.
    let currency: string | undefined = config.currency || undefined;
    if (!currency) {
      try {
        const cart = await ctx.getJson(`${base}/cart.js`);
        if (typeof cart?.currency === "string" && /^[A-Z]{3}$/.test(cart.currency)) currency = cart.currency;
      } catch {
        /* not available — prices show without a symbol */
      }
    }
    // Feeds to read: the saved collections, the whole store ([]), or whatever the URL points at (no choice saved).
    const scope = scopeOf(config);
    const prefix = collectionFromUrl(url)?.prefix ?? "/";
    const feeds = scope == null ? [json] : scope.length ? scope.map((c) => `${base}${prefix}collections/${encodeURIComponent(c.slug)}/products.json`) : [`${base}/products.json`];
    const seen = new Set<string>();
    let complete = true;
    for (const feed of feeds) {
      const done = await readFeed(ctx, feed, maxPages, (list) => {
        const batch: ProductSnapshot[] = [];
        for (const p of list) {
          const snap = mapShopifyProduct(p, base);
          if (seen.has(snap.externalId)) continue; // a product can sit in several collections
          seen.add(snap.externalId);
          if (currency) snap.currency = currency;
          batch.push(snap);
        }
        products.push(...batch);
        if (batch.length) hints?.onProducts?.(batch);
      });
      complete &&= done;
    }
    return {
      products,
      complete,
      warnings: complete || hints?.quick ? [] : [`Stopped after ${maxPages} pages; raise "Max pages" to see every product.`],
    };
  },
  async categories(url, ctx) {
    const base = new URL(url).origin;
    const categories: StoreCategory[] = [];
    for (let page = 1; page <= 10; page++) {
      const data = await ctx.getJson(`${base}/collections.json?limit=250&page=${page}`);
      const list: any[] = data?.collections ?? [];
      for (const c of list) {
        if (!c?.handle) continue;
        categories.push({
          id: String(c.id ?? c.handle),
          slug: String(c.handle),
          name: cleanText(String(c.title ?? c.handle)) || String(c.handle),
          count: numberOrNull(c.products_count),
          url: `${base}/collections/${c.handle}`,
        });
      }
      if (list.length < 250) break;
    }
    categories.sort((a, b) => a.name.localeCompare(b.name));
    const want = collectionFromUrl(url);
    const fromUrl: StoreCategory[] = [];
    if (want) {
      // Hidden collections can be missing from collections.json but still work, so fall back to the handle.
      fromUrl.push(categories.find((c) => c.slug.toLowerCase() === want.handle) ?? { id: want.handle, slug: want.handle, name: titleFromHandle(want.handle) });
    }
    return { categories, fromUrl };
  },
  async countAll(url, ctx) {
    let count = 0;
    const complete = await readFeed(ctx, `${new URL(url).origin}/products.json`, 40, (list) => (count += list.length));
    return { count, complete };
  },
};
