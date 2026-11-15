import type { EventType } from "../types.js";

export interface NotifyEvent {
  id: number;
  type: EventType;
  title: string;
  siteId: number;
  siteName: string;
  productId: number | null;
  oldValue: string | null;
  newValue: string | null;
  currency: string | null;
  url: string | null;
  image: string | null;
  details: Record<string, any>;
  at: string;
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

/** "$20.00 → $15.00 (-25%)" style detail for one event. */
export function eventDetail(e: NotifyEvent): string {
  switch (e.type) {
    case "NEW":
    case "RELISTED":
      return e.newValue ? money(e.newValue, e.currency) : "";
    case "PRICE_DROP":
    case "PRICE_INCREASE":
      return `${money(e.oldValue, e.currency)} → ${money(e.newValue, e.currency)}${
        e.details?.pct != null ? ` (${e.details.pct > 0 ? "+" : ""}${e.details.pct}%)` : ""
      }`;
    case "BACK_IN_STOCK":
      return e.details?.variants ? `Variants: ${e.details.variants.join(", ")}` : "";
    case "QTY_CHANGE":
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

export function dashboardLink(base: string, e?: NotifyEvent): string {
  const b = base.replace(/\/$/, "");
  if (!e) return `${b}/changes`;
  return e.productId ? `${b}/products/${e.productId}` : `${b}/sites/${e.siteId}`;
}
