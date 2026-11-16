import type { EventType, ProductSnapshot, Variant } from "../types.js";

export interface KnownVariant {
  id: number;
  externalId: string;
  title: string;
  price: number | null;
  available: boolean | null;
  quantity: number | null;
  removedAt: string | null;
  missingCount: number;
}

export interface KnownProduct {
  id: number;
  externalId: string;
  title: string;
  price: number | null;
  available: boolean | null;
  quantity: number | null;
  /** Rows from the variants table (empty = never tracked per variant yet). */
  variants: KnownVariant[];
  removedAt: string | null;
  missingCount: number;
  /** Unwatched products only report NEW (and RELISTED); everything else is recorded silently. */
  watched?: boolean;
  /** Set aside (removedAt also set) because the user's category choice no longer covers it. */
  outOfScope?: boolean;
}

/** One affected variant inside a grouped event. */
export interface VariantChange {
  id: string;
  title: string;
  old?: number | string | null;
  new?: number | string | null;
  pct?: number;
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
  /** product externalId -> variant externalId -> new missing_count */
  variantMissing: Map<string, Map<string, number>>;
  /** product externalId -> variant externalIds now removed */
  variantRemoved: Map<string, string[]>;
  /** externalIds no longer covered after the user changed the tracked categories */
  outOfScope: string[];
}

/** A product (or variant) must be missing from this many consecutive complete scans before it counts as removed. */
export const REMOVAL_CONFIRMATIONS = 2;

const fmt = (n: number | null | undefined) => (n == null ? null : n.toFixed(2));
const pctChange = (from: number, to: number) => (from > 0 ? Math.round(((to - from) / from) * 1000) / 10 : 0);
const priceChanged = (a: number | null, b: number | null) => a != null && b != null && Math.abs(a - b) >= 0.005;

function diffVariants(k: KnownProduct, p: ProductSnapshot, events: DetectedEvent[], res: DiffResult, complete: boolean) {
  const scanned = p.variants ?? [];
  const known = new Map(k.variants.map((v) => [v.externalId, v]));
  const seen = new Set<string>();
  const drops: VariantChange[] = [];
  const rises: VariantChange[] = [];
  const restocked: VariantChange[] = [];
  const soldOut: VariantChange[] = [];
  const qty: VariantChange[] = [];
  const added: VariantChange[] = [];
  const removed: VariantChange[] = [];

  for (const v of scanned) {
    seen.add(v.id);
    const kv = known.get(v.id);
    if (!kv || kv.removedAt) {
      added.push({ id: v.id, title: v.title, new: v.price });
      continue;
    }
    if (priceChanged(kv.price, v.price)) {
      const c = { id: v.id, title: v.title, old: kv.price, new: v.price, pct: pctChange(kv.price!, v.price!) };
      (v.price! < kv.price! ? drops : rises).push(c);
    }
    let stock = false;
    if (kv.available != null && v.available != null && kv.available !== v.available) {
      stock = true;
      (v.available ? restocked : soldOut).push({ id: v.id, title: v.title });
    }
    if (!stock && kv.quantity != null && v.quantity != null && kv.quantity !== v.quantity) {
      qty.push({ id: v.id, title: v.title, old: kv.quantity, new: v.quantity });
    }
  }
  if (complete) {
    const missing = new Map<string, number>();
    const gone: string[] = [];
    for (const kv of k.variants) {
      if (seen.has(kv.externalId) || kv.removedAt) continue;
      const count = kv.missingCount + 1;
      if (count >= REMOVAL_CONFIRMATIONS) {
        gone.push(kv.externalId);
        removed.push({ id: kv.externalId, title: kv.title, old: kv.price });
      } else missing.set(kv.externalId, count);
    }
    if (missing.size) res.variantMissing.set(p.externalId, missing);
    if (gone.length) res.variantRemoved.set(p.externalId, gone);
  }

  const base = { externalId: p.externalId, title: p.title };
  const min = (xs: (number | string | null | undefined)[]) => {
    const ns = xs.filter((x): x is number => typeof x === "number");
    return ns.length ? Math.min(...ns) : null;
  };
  if (drops.length) {
    events.push({
      ...base,
      type: "PRICE_DROP",
      oldValue: fmt(min(drops.map((d) => d.old))),
      newValue: fmt(min(drops.map((d) => d.new))),
      details: { pct: Math.min(...drops.map((d) => d.pct!)), variants: drops, totalVariants: scanned.length },
    });
  }
  if (rises.length) {
    events.push({
      ...base,
      type: "PRICE_INCREASE",
      oldValue: fmt(min(rises.map((d) => d.old))),
      newValue: fmt(min(rises.map((d) => d.new))),
      details: { pct: Math.max(...rises.map((d) => d.pct!)), variants: rises, totalVariants: scanned.length },
    });
  }
  const anyBefore = k.variants.some((v) => !v.removedAt && v.available);
  if (restocked.length) {
    events.push({
      ...base,
      type: "BACK_IN_STOCK",
      oldValue: anyBefore ? "some variants in stock" : "out of stock",
      newValue: "in stock",
      details: { variants: restocked, totalVariants: scanned.length },
    });
  }
  if (soldOut.length) {
    const allGone = scanned.every((v) => v.available === false);
    events.push({
      ...base,
      type: "OUT_OF_STOCK",
      oldValue: "in stock",
      newValue: allGone ? "out of stock" : "some variants sold out",
      details: { variants: soldOut, all: allGone, totalVariants: scanned.length },
    });
  }
  if (qty.length) {
    const delta = qty.reduce((s, q) => s + (Number(q.new) - Number(q.old)), 0);
    events.push({ ...base, type: "QTY_CHANGE", oldValue: null, newValue: null, details: { variants: qty, delta } });
  }
  if (added.length) {
    events.push({ ...base, type: "VARIANT_ADDED", newValue: fmt(min(added.map((a) => a.new))), details: { variants: added } });
  }
  if (removed.length) {
    events.push({ ...base, type: "VARIANT_REMOVED", details: { variants: removed } });
  }
}

function diffSingle(k: KnownProduct, p: ProductSnapshot, events: DetectedEvent[]) {
  const base = { externalId: p.externalId, title: p.title };
  if (priceChanged(k.price, p.price)) {
    events.push({
      ...base,
      type: p.price! < k.price! ? "PRICE_DROP" : "PRICE_INCREASE",
      oldValue: fmt(k.price),
      newValue: fmt(p.price),
      details: { pct: pctChange(k.price!, p.price!) },
    });
  }
  let stock = false;
  if (k.available != null && p.available != null && k.available !== p.available) {
    stock = true;
    events.push({
      ...base,
      type: p.available ? "BACK_IN_STOCK" : "OUT_OF_STOCK",
      oldValue: k.available ? "in stock" : "out of stock",
      newValue: p.available ? "in stock" : "out of stock",
    });
  }
  if (!stock && k.quantity != null && p.quantity != null && k.quantity !== p.quantity) {
    events.push({ ...base, type: "QTY_CHANGE", oldValue: String(k.quantity), newValue: String(p.quantity), details: { delta: p.quantity - k.quantity } });
  }
}

export function diffProducts(
  known: KnownProduct[],
  scanned: ProductSnapshot[],
  opts: { complete: boolean; baseline: boolean; scopeChanged?: boolean },
): DiffResult {
  const res: DiffResult = { events: [], removed: [], missing: new Map(), variantMissing: new Map(), variantRemoved: new Map(), outOfScope: [] };
  const byId = new Map(known.map((k) => [k.externalId, k]));
  const seen = new Set<string>();
  const newEvent = (p: ProductSnapshot): DetectedEvent => ({
    externalId: p.externalId,
    type: "NEW",
    title: p.title,
    newValue: fmt(p.price),
    details: { available: p.available, quantity: p.quantity, image: p.image, url: p.url, variantCount: p.variants?.length ?? 1 },
  });

  for (const p of scanned) {
    seen.add(p.externalId);
    const k = byId.get(p.externalId);
    // The user just changed which categories to track: products it brings in are a silent baseline.
    if (!k) {
      if (!opts.baseline && !opts.scopeChanged) res.events.push(newEvent(p));
      continue;
    }
    if (k.removedAt && (k.outOfScope || opts.scopeChanged)) {
      // Back inside the tracked categories. Its old prices are stale, so compare nothing. If the store moved it
      // into the category (not the user widening the choice) it is new to the user.
      if (k.outOfScope && !opts.scopeChanged && !opts.baseline) res.events.push(newEvent(p));
      continue;
    }
    if (k.removedAt) {
      res.events.push({ externalId: p.externalId, type: "RELISTED", title: p.title, newValue: fmt(p.price) });
    }
    // Unwatched products: history is still recorded by the caller, but no change alerts.
    if (k.watched === false) continue;

    const multi = (p.variants?.length ?? 0) > 1;
    if (multi && k.variants.length > 0) {
      diffVariants(k, p, res.events, res, opts.complete);
    } else if (!multi) {
      diffSingle(k, p, res.events);
    }
    // multi-variant product seen per-variant for the first time: rows are created silently (baseline).
  }

  if (opts.complete) {
    for (const k of known) {
      if (seen.has(k.externalId) || k.removedAt) continue;
      if (opts.scopeChanged) {
        res.outOfScope.push(k.externalId); // left the chosen categories: not a removal, no alert
        continue;
      }
      const count = k.missingCount + 1;
      if (count >= REMOVAL_CONFIRMATIONS) {
        res.removed.push(k.externalId);
        if (k.watched !== false) res.events.push({ externalId: k.externalId, type: "REMOVED", title: k.title, oldValue: fmt(k.price) });
      } else {
        res.missing.set(k.externalId, count);
      }
    }
  }
  return res;
}

/** Keep TS happy for callers that only need the variant type. */
export type { Variant };
