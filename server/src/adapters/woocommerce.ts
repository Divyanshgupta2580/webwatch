import type { Adapter, AdapterContext } from "./types.js";
import type { ProductSnapshot, Variant } from "../types.js";
import { cleanText, numberOrNull } from "./util.js";

const PATHS = ["/wp-json/wc/store/v1/products", "/wp-json/wc/store/products"];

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

async function fetchVariations(ctx: AdapterContext, base: string, variations: any[]): Promise<Variant[]> {
  const out: Variant[] = [];
  for (const v of variations) {
    const data = await ctx.getJson(`${base}/${v.id}`);
    if (!data) throw new Error(`variation ${v.id} not found`);
    const s = mapWooProduct(data);
    const attrs = (v.attributes ?? data.variation ?? [])
      .map((a: any) => a?.value ?? a?.option)
      .filter(Boolean)
      .join(" / ");
    out.push({
      id: String(v.id),
      title: attrs || s.title,
      price: s.price,
      compareAtPrice: s.compareAtPrice ?? null,
      available: s.available,
      quantity: s.quantity,
      sku: data.sku || undefined,
    });
  }
  return out;
}

export const wooAdapter: Adapter = {
  id: "woocommerce",
  name: "WooCommerce store",
  description: "Reads the public WooCommerce Store API. Paste the store's homepage.",
  configFields: [
    { key: "maxPages", label: "Max pages (100 products each)", type: "number", placeholder: "50" },
    { key: "category", label: "Category ID (optional)", type: "text", placeholder: "" },
    { key: "maxVariableProducts", label: "Max products with variants per check", type: "number", placeholder: "40", help: "Each size/colour needs its own request, so this keeps checks polite." },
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
    let complete = false;
    for (let page = 1; page <= maxPages; page++) {
      const q = `per_page=100&page=${page}${config.category ? `&category=${encodeURIComponent(config.category)}` : ""}`;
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
      const batch = list.map((p) => {
        raw.set(String(p.id), p);
        return mapWooProduct(p);
      });
      products.push(...batch);
      // Shown right away; size/colour details are filled in when the scan finishes.
      if (batch.length) hints?.onProducts?.(batch);
      if (list.length < 100) {
        complete = true;
        break;
      }
    }

    // Variable products only list variation IDs; fetch each variation's price/stock for watched products.
    const warnings: string[] = [];
    if (hints?.quick) return { products, complete, warnings };
    const maxVariable = Number(config.maxVariableProducts) || 40;
    let fetched = 0;
    for (const snap of products) {
      const variations: any[] = raw.get(snap.externalId)?.variations ?? [];
      if (variations.length < 2) continue;
      if (hints?.watchedIds && !hints.watchedIds.has(snap.externalId)) continue;
      if (fetched >= maxVariable) {
        warnings.push(`Size/colour details fetched for ${maxVariable} products this check; raise "Max products with variants" to cover more.`);
        break;
      }
      fetched++;
      try {
        snap.variants = await fetchVariations(ctx, `${origin}${path}`, variations);
      } catch {
        snap.variants = undefined; // keep product-level tracking if a variation request fails
      }
    }
    return { products, complete, warnings };
  },
};
