import type { EventType, ProductSnapshot, Variant } from "../types.js";

export interface KnownProduct {
  id: number;
  externalId: string;
  title: string;
  price: number | null;
  available: boolean | null;
  quantity: number | null;
  variants: Variant[] | null;
  removedAt: string | null;
  missingCount: number;
}

export interface DetectedEvent {
  externalId: string;
  type: EventType;
  title: string;
  oldValue?: string | null;
  newValue?: string | null;
  details?: Record<string, any>;
}

export interface DiffResult {
  events: DetectedEvent[];
  /** externalIds now considered removed */
  removed: string[];
  /** externalId -> new missing_count for products not seen this scan (not yet removed) */
  missing: Map<string, number>;
}

/** A product must be missing from this many consecutive complete scans before it counts as removed. */
export const REMOVAL_CONFIRMATIONS = 2;

const fmt = (n: number | null) => (n == null ? null : n.toFixed(2));

export function diffProducts(
  known: KnownProduct[],
  scanned: ProductSnapshot[],
  opts: { complete: boolean; baseline: boolean },
): DiffResult {
  const events: DetectedEvent[] = [];
  const removed: string[] = [];
  const missing = new Map<string, number>();
  const byId = new Map(known.map((k) => [k.externalId, k]));
  const seen = new Set<string>();

  for (const p of scanned) {
    seen.add(p.externalId);
    const k = byId.get(p.externalId);
    if (!k) {
      if (!opts.baseline) {
        events.push({
          externalId: p.externalId,
          type: "NEW",
          title: p.title,
          newValue: fmt(p.price),
          details: { available: p.available, quantity: p.quantity, image: p.image, url: p.url },
        });
      }
      continue;
    }
    if (k.removedAt) {
      events.push({ externalId: p.externalId, type: "RELISTED", title: p.title, newValue: fmt(p.price) });
    }
    if (k.price != null && p.price != null && Math.abs(k.price - p.price) >= 0.005) {
      const pct = k.price > 0 ? ((p.price - k.price) / k.price) * 100 : 0;
      events.push({
        externalId: p.externalId,
        type: p.price < k.price ? "PRICE_DROP" : "PRICE_INCREASE",
        title: p.title,
        oldValue: fmt(k.price),
        newValue: fmt(p.price),
        details: { pct: Math.round(pct * 10) / 10 },
      });
    }
    let stockEvent = false;
    if (k.available != null && p.available != null && k.available !== p.available) {
      stockEvent = true;
      events.push({
        externalId: p.externalId,
        type: p.available ? "BACK_IN_STOCK" : "OUT_OF_STOCK",
        title: p.title,
        oldValue: k.available ? "in stock" : "out of stock",
        newValue: p.available ? "in stock" : "out of stock",
      });
    }
    // Individual variants (sizes/colours) coming back while the product overall was already in stock.
    if (!stockEvent && k.variants?.length && p.variants?.length) {
      const before = new Map(k.variants.map((v) => [v.id, v]));
      const restocked = p.variants.filter((v) => v.available === true && before.get(v.id)?.available === false);
      if (restocked.length) {
        stockEvent = true;
        events.push({
          externalId: p.externalId,
          type: "BACK_IN_STOCK",
          title: p.title,
          oldValue: "variant out of stock",
          newValue: restocked.map((v) => v.title).join(", "),
          details: { variants: restocked.map((v) => v.title) },
        });
      }
    }
    if (!stockEvent && k.quantity != null && p.quantity != null && k.quantity !== p.quantity) {
      events.push({
        externalId: p.externalId,
        type: "QTY_CHANGE",
        title: p.title,
        oldValue: String(k.quantity),
        newValue: String(p.quantity),
        details: { delta: p.quantity - k.quantity },
      });
    }
  }

  if (opts.complete) {
    for (const k of known) {
      if (seen.has(k.externalId) || k.removedAt) continue;
      const count = k.missingCount + 1;
      if (count >= REMOVAL_CONFIRMATIONS) {
        removed.push(k.externalId);
        events.push({ externalId: k.externalId, type: "REMOVED", title: k.title, oldValue: fmt(k.price) });
      } else {
        missing.set(k.externalId, count);
      }
    }
  }
  return { events, removed, missing };
}
