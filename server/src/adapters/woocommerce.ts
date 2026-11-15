import type { Adapter } from "./types.js";
import type { ProductSnapshot } from "../types.js";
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
  };
}

export const wooAdapter: Adapter = {
  id: "woocommerce",
  name: "WooCommerce store",
  description: "Reads the public WooCommerce Store API. Paste the store's homepage.",
  configFields: [
    { key: "maxPages", label: "Max pages (100 products each)", type: "number", placeholder: "50" },
    { key: "category", label: "Category ID (optional)", type: "text", placeholder: "" },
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
  async scan(url, config, ctx) {
    const origin = new URL(url).origin;
    const maxPages = Number(config.maxPages) || 50;
    let path = PATHS[0];
    const products: ProductSnapshot[] = [];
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
      products.push(...list.map(mapWooProduct));
      if (list.length < 100) {
        complete = true;
        break;
      }
    }
    return { products, complete };
  },
};
