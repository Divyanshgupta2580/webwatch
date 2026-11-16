import { scopeOf, type Adapter, type AdapterContext, type StoreCategory } from "./types.js";
import type { ProductSnapshot, Variant } from "../types.js";
import { cleanText, numberOrNull } from "./util.js";

const PATHS = ["/wp-json/wc/store/v1/products", "/wp-json/wc/store/products"];

/** Category archive bases: WooCommerce's default plus common translations. */
const CATEGORY_BASES = ["product-category", "categorie-produit", "produkt-kategorie", "categoria-producto", "categoria-prodotto", "categoria-produto", "productcategorie", "kategoria-produktu", "tuotekategoria", "produktkategori"];

/**
 * Category slugs a WooCommerce URL points at: /product-category/parent/child/ → ["child"],
 * ?product_cat=a,b → ["a", "b"]. Empty for the shop, homepage or a product.
 */
export function wooCategoryFromUrl(url: string): string[] {
  const u = new URL(url);
  const q = u.searchParams.get("product_cat");
  if (q) return q.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const parts = u.pathname.split("/").filter(Boolean).map((p) => decodeURIComponent(p).toLowerCase());
  const i = parts.findIndex((p) => CATEGORY_BASES.includes(p));
  if (i < 0) return [];
  let rest = parts.slice(i + 1);
  const pg = rest.indexOf("page"); // pagination: /product-category/x/page/2/
  if (pg >= 0) rest = rest.slice(0, pg);
  return rest.length ? [rest[rest.length - 1]] : [];
}

const decodeEntities = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

const trimPath = (p: string) => p.replace(/\/page\/\d+\/?$/i, "").replace(/\/+$/, "").toLowerCase();

async function loadCategories(ctx: AdapterContext, origin: string): Promise<StoreCategory[]> {
  let data: any[] | null = null;
  for (const p of PATHS) {
    try {
      data = await ctx.getJson(`${origin}${p}/categories`); // returns every category in one response
      if (Array.isArray(data)) break;
    } catch {
      /* try the older path */
    }
  }
  if (!Array.isArray(data)) return [];
  return data
    .filter((c) => c?.id != null)
    .map((c) => ({
      id: String(c.id),
      slug: String(c.slug ?? c.id),
      name: cleanText(decodeEntities(String(c.name ?? c.slug ?? c.id))),
      count: numberOrNull(c.count),
      parent: c.parent ? String(c.parent) : null,
      url: typeof c.permalink === "string" ? c.permalink : undefined,
    }));
}

/** Match a URL to categories: by permalink first (custom category bases), then by slug. */
function categoriesForUrl(url: string, all: StoreCategory[]): StoreCategory[] {
  const path = trimPath(new URL(url).pathname);
  if (path) {
    const byLink = all.find((c) => {
      try {
        return c.url && trimPath(new URL(c.url).pathname) === path;
      } catch {
        return false;
      }
    });
    if (byLink) return [byLink];
  }
  return wooCategoryFromUrl(url)
    .map((slug) => all.find((c) => c.slug.toLowerCase() === slug))
    .filter((c): c is StoreCategory => !!c);
}

function minorToMajor(v: unknown, minorUnit: number): number | null {
  const n = numberOrNull(v);
  return n == null ? null : Math.round((n / 10 ** minorUnit) * 100) / 100;
}

export function mapWooProduct(p: any): ProductSnapshot {
  const prices = p.prices ?? {};
  const unit = Number(prices.currency_minor_unit ?? 2);
  const price = minorToMajor(prices.price, unit);
  const regular = minorToMajor(prices.regular_price, unit);
  return {
    externalId: String(p.id),
    title: cleanText(String(p.name ?? "").replace(/<[^>]+>/g, "")),
    url: p.permalink,
    image: p.images?.[0]?.src,
    currency: prices.currency_code,
    price,
    compareAtPrice: regular != null && price != null && regular > price ? regular : null,
    available: typeof p.is_in_stock === "boolean" ? p.is_in_stock : null,
    // WooCommerce only reveals the count when stock is low ("Only 3 left").
    quantity: numberOrNull(p.low_stock_remaining),
    productType: p.categories?.[0]?.name ? cleanText(String(p.categories[0].name)) : undefined,
    tags: (p.tags ?? []).map((x: any) => cleanText(String(x?.name ?? ""))).filter(Boolean),
  };
}

/** Size/flavour label, e.g. "Mint / Large". Some stores send `variation` as text ("Flavor: Mint, Size: Large"). */
function variantLabel(v: any, data: any): string {
  const list = Array.isArray(v?.attributes) ? v.attributes : Array.isArray(data?.variation) ? data.variation : null;
  if (list) return list.map((a: any) => a?.value ?? a?.option).filter(Boolean).join(" / ");
  if (typeof data?.variation === "string") {
    return data.variation
      .split(",")
      .map((part: string) => cleanText(part.includes(":") ? part.slice(part.indexOf(":") + 1) : part))
      .filter(Boolean)
      .join(" / ");
  }
  return "";
}

export function toVariant(v: any, data: any): Variant {
  const s = mapWooProduct(data);
  const attrs = variantLabel(v, data);
  return {
    id: String(v.id),
    title: attrs || s.title,
    price: s.price,
    compareAtPrice: s.compareAtPrice ?? null,
    available: s.available,
    quantity: s.quantity,
    sku: data.sku || undefined,
  };
}

/** One request per variation — the slow fallback for stores whose Store API can't list variations. */
async function fetchVariations(ctx: AdapterContext, base: string, variations: any[]): Promise<Variant[]> {
  const out: Variant[] = [];
  for (const v of variations) {
    const data = await ctx.getJson(`${base}/${v.id}`);
    if (!data) throw new Error(`variation ${v.id} not found`);
    out.push(toVariant(v, data));
  }
  return out;
}

/** Parents per batched variation request (keeps the URL short). */
const PARENTS_PER_REQUEST = 20;

/**
 * Fetch the variations of many variable products with a few list requests
 * (`?type=variation&parent=1,2,3`) instead of one request per variation — a store with
 * 40 variable products × 7 sizes would otherwise need ~280 requests (minutes, and risks rate limits).
 * Returns variation data keyed by variation id. Stops at the first request that fails or that the
 * store answers wrongly, keeping what earlier requests returned; the caller fetches the rest one by one.
 */
async function fetchVariationsBatched(ctx: AdapterContext, base: string, parentIds: string[]): Promise<Map<string, any>> {
  const byId = new Map<string, any>();
  for (let i = 0; i < parentIds.length; i += PARENTS_PER_REQUEST) {
    const chunk = parentIds.slice(i, i + PARENTS_PER_REQUEST);
    const wanted = new Set(chunk);
    for (let page = 1; page <= 20; page++) {
      let data: any;
      try {
        data = await ctx.getJson(`${base}?type=variation&parent=${chunk.join(",")}&per_page=100&page=${page}`);
      } catch {
        return byId;
      }
      if (!Array.isArray(data)) return byId;
      // Older Store APIs ignore these filters and return ordinary products — don't trust that.
      if (data.some((x) => x?.type !== "variation" || !wanted.has(String(x?.parent)))) return byId;
      for (const x of data) byId.set(String(x.id), x);
      if (data.length < 100) break;
    }
  }
  return byId;
}

export const wooAdapter: Adapter = {
  id: "woocommerce",
  name: "WooCommerce store",
  description: "Reads the public WooCommerce Store API. Paste the store's homepage or a category page.",
  configFields: [
    { key: "maxPages", label: "Max pages (100 products each)", type: "number", placeholder: "50" },
    { key: "maxVariableProducts", label: "Max products with variants per check", type: "number", placeholder: "40", help: "Sizes/colours are fetched in batches of 20 products; stores that don't support that need one request per size/colour, so this keeps checks polite." },
  ],
  async detect(url, ctx) {
    const origin = new URL(url).origin;
    for (const p of PATHS) {
      try {
        const data = await ctx.getJson(`${origin}${p}?per_page=1`);
        if (Array.isArray(data)) return true;
      } catch {
        /* try next */
      }
    }
    return false;
  },
  async scan(url, config, ctx, hints) {
    const origin = new URL(url).origin;
    const maxPages = hints?.quick ? 1 : Number(config.maxPages) || 50;
    let path = PATHS[0];
    const products: ProductSnapshot[] = [];
    const raw = new Map<string, any>();
    // Which categories: the saved choice ([] = whole store), the older "category" setting, or the one the URL points at.
    const scopeWarnings: string[] = [];
    let categoryIds: string[] = [];
    const scope = scopeOf(config);
    if (scope) categoryIds = scope.map((c) => c.id);
    else if (config.category) categoryIds = [String(config.category)];
    else if (wooCategoryFromUrl(url).length) {
      const found = categoriesForUrl(url, await loadCategories(ctx, origin));
      if (found.length) categoryIds = found.map((c) => c.id);
      else scopeWarnings.push("Couldn't find the category from the address, so the whole store is shown.");
    }
    const catQuery = categoryIds.length ? `&category=${encodeURIComponent(categoryIds.join(","))}&category_operator=in` : "";
    let complete = false;
    for (let page = 1; page <= maxPages; page++) {
      const q = `per_page=100&page=${page}${catQuery}`;
      let data: any[] | null;
      try {
        data = await ctx.getJson(`${origin}${path}?${q}`);
      } catch (e) {
        if (page === 1 && path === PATHS[0]) {
          path = PATHS[1];
          data = await ctx.getJson(`${origin}${path}?${q}`);
        } else throw e;
      }
      const list = Array.isArray(data) ? data : [];
      const batch: ProductSnapshot[] = [];
      for (const p of list) {
        if (raw.has(String(p.id))) continue; // listed under several chosen categories
        raw.set(String(p.id), p);
        batch.push(mapWooProduct(p));
      }
      products.push(...batch);
      // Shown right away; size/colour details are filled in when the scan finishes.
      if (batch.length) hints?.onProducts?.(batch);
      if (list.length < 100) {
        complete = true;
        break;
      }
    }

    // Variable products only list variation IDs; fetch each variation's price/stock for watched products.
    const warnings: string[] = [...scopeWarnings];
    if (hints?.quick) return { products, complete, warnings };
    const maxVariable = Number(config.maxVariableProducts) || 40;
    const todo: ProductSnapshot[] = [];
    for (const snap of products) {
      if (hints?.skipVariants) break;
      const variations: any[] = raw.get(snap.externalId)?.variations ?? [];
      if (variations.length < 2) continue;
      if (hints?.watchedIds && !hints.watchedIds.has(snap.externalId)) continue;
      if (todo.length >= maxVariable) {
        warnings.push(`Size/colour details fetched for ${maxVariable} products this check; raise "Max products with variants" to cover more.`);
        break;
      }
      todo.push(snap);
    }
    const batched = todo.length ? await fetchVariationsBatched(ctx, `${origin}${path}`, todo.map((p) => p.externalId)) : new Map<string, any>();
    for (const snap of todo) {
      const variations: any[] = raw.get(snap.externalId).variations;
      try {
        snap.variants =
          variations.every((v) => batched.has(String(v.id)))
            ? variations.map((v) => toVariant(v, batched.get(String(v.id))))
            : await fetchVariations(ctx, `${origin}${path}`, variations);
      } catch {
        snap.variants = undefined; // keep product-level tracking if a variation request fails
      }
    }
    return { products, complete, warnings };
  },
  async categories(url, ctx) {
    const all = await loadCategories(ctx, new URL(url).origin);
    return { categories: all, fromUrl: categoriesForUrl(url, all) };
  },
  async countAll(url, ctx) {
    const origin = new URL(url).origin;
    let count = 0;
    for (let page = 1; page <= 50; page++) {
      // _fields keeps each page tiny: only the ids are needed to count.
      const data = await ctx.getJson(`${origin}${PATHS[0]}?per_page=100&page=${page}&_fields=id`);
      const list = Array.isArray(data) ? data : [];
      count += list.length;
      if (list.length < 100) return { count, complete: true };
    }
    return { count, complete: false };
  },
};
