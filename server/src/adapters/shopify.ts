import type { Adapter } from "./types.js";
import type { ProductSnapshot, Variant } from "../types.js";
import { numberOrNull, parsePrice } from "./util.js";

/** Shopify stores expose /products.json (and /collections/<handle>/products.json). */
function endpoint(url: string): { base: string; json: string } {
  const u = new URL(url);
  const m = u.pathname.match(/^(\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?collections\/[^/]+)/i);
  const base = u.origin;
  return { base, json: `${base}${m ? m[1] : ""}/products.json` };
}

const pageUrl = (json: string, page: number) => `${json}?limit=250&page=${page}`;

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
    let complete = false;
    for (let page = 1; page <= maxPages; page++) {
      const data = await ctx.getJson(pageUrl(json, page));
      const list: any[] = data?.products ?? [];
      const batch = list.map((p) => {
        const snap = mapShopifyProduct(p, base);
        if (currency) snap.currency = currency;
        return snap;
      });
      products.push(...batch);
      if (batch.length) hints?.onProducts?.(batch);
      if (list.length < 250) {
        complete = true;
        break;
      }
    }
    return {
      products,
      complete,
      warnings: complete || hints?.quick ? [] : [`Stopped after ${maxPages} pages; raise "Max pages" to see every product.`],
    };
  },
};
