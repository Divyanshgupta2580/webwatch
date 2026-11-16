import * as cheerio from "cheerio";
import type { ProductSnapshot } from "../types.js";

/**
 * Parse a human price string: "$1,299.99", "1.299,99 €", "£12", "USD 5.50".
 * Returns null when no number is present.
 */
export function parsePrice(input: unknown): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  if (typeof input !== "string") return null;
  const m = input.replace(/\s/g, "").match(/-?\d[\d.,']*/);
  if (!m) return null;
  let s = m[0].replace(/'/g, "");
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    // whichever comes last is the decimal separator
    if (lastComma > lastDot) s = s.replace(/\./g, "").replace(",", ".");
    else s = s.replace(/,/g, "");
  } else if (lastComma >= 0) {
    // one comma followed by 1-2 digits ("12,99") is a decimal comma; otherwise thousands ("1,299")
    const single = s.indexOf(",") === lastComma;
    const decimals = s.length - lastComma - 1;
    s = single && decimals <= 2 ? s.replace(",", ".") : s.replace(/,/g, "");
  } else if (lastDot >= 0 && s.indexOf(".") !== lastDot) {
    // several dots ("1.299.000") are thousands separators
    s = s.replace(/\./g, "");
  }
  const n = parseFloat(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

export function absUrl(href: string | undefined | null, base: string): string | undefined {
  if (!href) return undefined;
  try {
    return new URL(href, base).toString();
  } catch {
    return undefined;
  }
}

export function cleanText(s: string | undefined | null): string {
  return (s ?? "").replace(/\s+/g, " ").trim();
}

const OUT_RE = /(out[\s_-]?of[\s_-]?stock|sold[\s_-]?out|discontinued|unavailable)/i;
const IN_RE = /(in[\s_-]?stock|limitedavailability|preorder|pre-order|onlineonly|instoreonly|backorder|available)/i;

/** Map schema.org availability URLs or free text to true/false/null. */
export function parseAvailability(v: unknown): boolean | null {
  if (typeof v !== "string" || !v) return null;
  if (OUT_RE.test(v)) return false;
  if (IN_RE.test(v)) return true;
  return null;
}

function asArray<T>(v: T | T[] | undefined | null): T[] {
  return v == null ? [] : Array.isArray(v) ? v : [v];
}

function hasType(node: any, type: string): boolean {
  return asArray(node?.["@type"]).some((t: any) => typeof t === "string" && t.toLowerCase() === type.toLowerCase());
}

/** Collect every JSON-LD node from a page, flattening @graph and arrays. */
export function jsonLdNodes(html: string): any[] {
  const $ = cheerio.load(html);
  const out: any[] = [];
  const walk = (n: any) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(walk);
    out.push(n);
    if (n["@graph"]) walk(n["@graph"]);
    if (n.itemListElement) asArray(n.itemListElement).forEach((e: any) => walk(e?.item ?? e));
    if (n.hasVariant) walk(n.hasVariant);
  };
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).text().trim();
    if (!raw) return;
    try {
      walk(JSON.parse(raw));
    } catch {
      // Some sites put multiple objects or trailing commas — try a lenient fix.
      try {
        walk(JSON.parse(raw.replace(/,\s*([}\]])/g, "$1")));
      } catch {
        /* skip */
      }
    }
  });
  return out;
}

/** Turn a schema.org Product / ProductGroup node into a ProductSnapshot. */
export function productFromJsonLd(node: any, pageUrl: string): ProductSnapshot | null {
  if (!hasType(node, "Product") && !hasType(node, "ProductGroup")) return null;
  const title = cleanText(typeof node.name === "string" ? node.name : "");
  if (!title) return null;

  const offers: any[] = [];
  for (const o of asArray(node.offers)) {
    if (hasType(o, "AggregateOffer")) {
      if (o.offers) offers.push(...asArray(o.offers));
      else offers.push({ price: o.lowPrice ?? o.price, priceCurrency: o.priceCurrency, availability: o.availability });
    } else offers.push(o);
  }
  // ProductGroup: variants carry the offers
  const variants = asArray(node.hasVariant)
    .map((v: any, i: number) => {
      const vo = asArray(v?.offers)[0] ?? {};
      return {
        id: String(v?.sku ?? v?.["@id"] ?? i),
        title: cleanText(v?.name ?? ""),
        price: parsePrice(vo.price ?? vo.lowPrice),
        available: parseAvailability(vo.availability),
        quantity: numberOrNull(vo.inventoryLevel?.value ?? vo.inventoryLevel),
        sku: v?.sku,
      };
    })
    .filter((v) => v.title || v.price != null);
  if (!offers.length && variants.length) {
    offers.push(...variants.map((v) => ({ price: v.price, availability: v.available ? "InStock" : "OutOfStock" })));
  }
  // Several offers on one Product (e.g. one per size) are tracked as variants.
  if (!variants.length && offers.length > 1) {
    offers.forEach((o: any, i: number) => {
      const price = parsePrice(o?.price ?? o?.lowPrice);
      variants.push({
        id: String(o?.sku ?? o?.["@id"] ?? o?.gtin13 ?? o?.url ?? i),
        title: cleanText(o?.name ?? o?.itemOffered?.name ?? o?.sku ?? `Option ${i + 1}`),
        price,
        available: parseAvailability(o?.availability),
        quantity: numberOrNull(o?.inventoryLevel?.value ?? o?.inventoryLevel),
        sku: o?.sku,
      });
    });
  }

  const prices = offers.map((o) => parsePrice(o?.price ?? o?.lowPrice)).filter((p): p is number => p != null);
  const avail = offers.map((o) => parseAvailability(o?.availability)).filter((a): a is boolean => a != null);
  const qtys = offers.map((o) => numberOrNull(o?.inventoryLevel?.value ?? o?.inventoryLevel));
  const image = asArray(node.image)
    .map((i: any) => (typeof i === "string" ? i : i?.url ?? i?.contentUrl))
    .find((i: any) => typeof i === "string");
  const url = absUrl(typeof node.url === "string" ? node.url : asArray(offers)[0]?.url, pageUrl) ?? pageUrl;

  return {
    externalId: String(node.sku ?? node.productGroupID ?? node.productID ?? node.mpn ?? node.gtin13 ?? url),
    title,
    url,
    image: absUrl(image, pageUrl),
    currency: offers.find((o) => o?.priceCurrency)?.priceCurrency,
    price: prices.length ? Math.min(...prices) : null,
    available: avail.length ? avail.some(Boolean) : null,
    quantity: qtys.length && qtys.every((q) => q != null) ? qtys.reduce((a, b) => a! + b!, 0) : null,
    variants: variants.length ? variants : undefined,
  };
}

export function numberOrNull(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** De-duplicate by externalId, keeping the first occurrence. */
export function dedupe(products: ProductSnapshot[]): ProductSnapshot[] {
  const seen = new Set<string>();
  return products.filter((p) => (seen.has(p.externalId) ? false : (seen.add(p.externalId), true)));
}
