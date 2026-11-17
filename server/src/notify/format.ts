import type { EventType } from "../types.js";

export interface NotifyEvent {
  id: number;
  type: EventType;
  title: string;
  siteId: number;
  siteName: string;
  /** The URL the site was added with (the store, a category, or a watched page). */
  siteUrl?: string | null;
  productId: number | null;
  oldValue: string | null;
  newValue: string | null;
  currency: string | null;
  url: string | null;
  image: string | null;
  details: Record<string, any>;
  at: string;
  siteTags?: string[];
}

export const EVENT_META: Record<EventType, { label: string; emoji: string; color: number; tag: string }> = {
  NEW: { label: "New product", emoji: "🆕", color: 0x3b82f6, tag: "new" },
  REMOVED: { label: "Removed", emoji: "🗑️", color: 0x6b7280, tag: "wastebasket" },
  RELISTED: { label: "Relisted", emoji: "♻️", color: 0x8b5cf6, tag: "recycle" },
  PRICE_DROP: { label: "Price drop", emoji: "📉", color: 0x16a34a, tag: "chart_with_downwards_trend" },
  PRICE_INCREASE: { label: "Price increase", emoji: "📈", color: 0xdc2626, tag: "chart_with_upwards_trend" },
  BACK_IN_STOCK: { label: "Back in stock", emoji: "✅", color: 0x22c55e, tag: "white_check_mark" },
  OUT_OF_STOCK: { label: "Sold out", emoji: "⛔", color: 0xf97316, tag: "no_entry" },
  QTY_CHANGE: { label: "Stock level", emoji: "🔢", color: 0x0ea5e9, tag: "1234" },
  VARIANT_ADDED: { label: "New option", emoji: "➕", color: 0x3b82f6, tag: "heavy_plus_sign" },
  VARIANT_REMOVED: { label: "Option removed", emoji: "➖", color: 0x6b7280, tag: "heavy_minus_sign" },
  PAGE_CHANGED: { label: "Page changed", emoji: "📝", color: 0xeab308, tag: "memo" },
};

export function money(v: string | null, currency: string | null): string {
  if (v == null) return "";
  const n = Number(v);
  if (!Number.isFinite(n)) return v;
  if (currency) {
    try {
      return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);
    } catch {
      /* unknown currency code */
    }
  }
  return n.toFixed(2);
}

/** Variant names from an event (older events stored plain strings). */
export function variantNames(e: { details?: Record<string, any> }): string[] {
  const v = e.details?.variants;
  return Array.isArray(v) ? v.map((x: any) => (typeof x === "string" ? x : x?.title)).filter(Boolean) : [];
}

/** "S, M, L" or "S, M and 4 more". */
export function variantList(e: { details?: Record<string, any> }, max = 3): string {
  const names = variantNames(e);
  if (names.length <= max) return names.join(", ");
  return `${names.slice(0, max).join(", ")} and ${names.length - max} more`;
}

/** "$20.00 → $15.00 (-25%)" style detail for one event. */
export function eventDetail(e: NotifyEvent): string {
  const which = variantList(e);
  switch (e.type) {
    case "NEW":
    case "RELISTED":
      return e.newValue ? money(e.newValue, e.currency) : "";
    case "PRICE_DROP":
    case "PRICE_INCREASE": {
      const vs = e.details?.variants as any[] | undefined;
      const sameChange = vs?.length && vs.every((v) => v.old === vs[0].old && v.new === vs[0].new);
      const range =
        vs?.length && !sameChange
          ? `${vs.length} options, up to ${e.details!.pct > 0 ? "+" : ""}${e.details!.pct}%`
          : `${money(e.oldValue, e.currency)} → ${money(e.newValue, e.currency)}${
              e.details?.pct != null ? ` (${e.details.pct > 0 ? "+" : ""}${e.details.pct}%)` : ""
            }`;
      return which ? `${which}: ${range}` : range;
    }
    case "BACK_IN_STOCK":
      return which ? `Restocked: ${which}` : "";
    case "OUT_OF_STOCK":
      return which ? (e.details?.all ? "All options sold out" : `Sold out: ${which}`) : "";
    case "VARIANT_ADDED":
      return which;
    case "VARIANT_REMOVED":
      return which;
    case "QTY_CHANGE":
      if (which) {
        const d = Number(e.details?.delta ?? 0);
        return `${which}: ${d > 0 ? "+" : ""}${d} in stock`;
      }
      return `${e.oldValue} → ${e.newValue} left`;
    case "PAGE_CHANGED":
      return `+${e.details?.added ?? 0} / -${e.details?.removed ?? 0} lines`;
    default:
      return "";
  }
}

export function eventLine(e: NotifyEvent): string {
  const m = EVENT_META[e.type];
  const d = eventDetail(e);
  return `${m.emoji} ${m.label}: ${e.title}${d ? ` — ${d}` : ""}`;
}

export function summaryTitle(events: NotifyEvent[]): string {
  const sites = [...new Set(events.map((e) => e.siteName))];
  if (events.length === 1) return `${EVENT_META[events[0].type].label} · ${events[0].siteName}`;
  return `${events.length} changes on ${sites.length === 1 ? sites[0] : `${sites.length} sites`}`;
}

/** Only http(s) links leave WebWatch; anything else from a store is ignored. */
function safeUrl(u: string | null | undefined): string | null {
  if (!u) return null;
  try {
    const url = new URL(u);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** The store's homepage for an event, e.g. "https://kith.com/". */
export function storeLink(e: NotifyEvent): string | null {
  const u = safeUrl(e.siteUrl) ?? safeUrl(e.url);
  return u ? new URL(u).origin + "/" : null;
}

/**
 * Where a notification about this event should take you: the product page on the store,
 * or the store itself when the product was removed (its page is usually gone).
 * Page-watch events go to the watched page.
 */
export function eventLink(e: NotifyEvent): string | null {
  if (e.type === "REMOVED") return storeLink(e);
  if (e.type === "PAGE_CHANGED") return safeUrl(e.siteUrl) ?? safeUrl(e.url);
  return safeUrl(e.url) ?? storeLink(e);
}

/** One link for a whole message: the event's own link, or the store when every change is from one store. */
export function messageLink(events: NotifyEvent[]): string | null {
  if (events.length === 1) return eventLink(events[0]);
  const stores = [...new Set(events.map(storeLink).filter(Boolean))];
  return stores.length === 1 && events.every((e) => e.siteId === events[0].siteId) ? stores[0] : null;
}
