import type { EventType } from "./api";

export function money(v: number | string | null | undefined, currency?: string | null): string {
  if (v == null || v === "") return "—";
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return String(v);
  if (currency) {
    try {
      return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(n);
    } catch {
      /* unknown code */
    }
  }
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "never";
  const diff = Date.now() - new Date(iso).getTime();
  const future = diff < 0;
  const s = Math.abs(diff) / 1000;
  const unit =
    s < 60 ? `${Math.round(s)}s` : s < 3600 ? `${Math.round(s / 60)} min` : s < 86400 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} d`;
  if (s < 30) return future ? "any moment" : "just now";
  return future ? `in ${unit}` : `${unit} ago`;
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

export function interval(min: number): string {
  if (min < 60) return `every ${min} min`;
  if (min % 1440 === 0) return min === 1440 ? "daily" : `every ${min / 1440} days`;
  if (min % 60 === 0) return min === 60 ? "hourly" : `every ${min / 60} h`;
  return `every ${min} min`;
}

export const EVENT_LABEL: Record<EventType, string> = {
  NEW: "New product",
  REMOVED: "Removed",
  RELISTED: "Relisted",
  PRICE_DROP: "Price drop",
  PRICE_INCREASE: "Price increase",
  BACK_IN_STOCK: "Back in stock",
  OUT_OF_STOCK: "Sold out",
  QTY_CHANGE: "Stock level",
  VARIANT_ADDED: "New option",
  VARIANT_REMOVED: "Option removed",
  PAGE_CHANGED: "Page changed",
};

/** Tailwind text color class per event. */
export const EVENT_COLOR: Record<EventType, string> = {
  NEW: "text-new",
  REMOVED: "text-muted",
  RELISTED: "text-new",
  PRICE_DROP: "text-drop",
  PRICE_INCREASE: "text-rise",
  BACK_IN_STOCK: "text-stock",
  OUT_OF_STOCK: "text-sold",
  QTY_CHANGE: "text-stock",
  VARIANT_ADDED: "text-new",
  VARIANT_REMOVED: "text-muted",
  PAGE_CHANGED: "text-ink",
};

export const ADAPTER_LABEL: Record<string, string> = {
  shopify: "Shopify",
  woocommerce: "WooCommerce",
  jsonld: "Structured data",
  selector: "Custom selectors",
  page: "Page watch",
};

export const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** Names of the variants an event is about (older events stored plain strings). */
export function variantNames(details: Record<string, any> | undefined): string[] {
  const v = details?.variants;
  return Array.isArray(v) ? v.map((x: any) => (typeof x === "string" ? x : x?.title)).filter(Boolean) : [];
}

export function variantList(details: Record<string, any> | undefined, max = 3): string {
  const names = variantNames(details);
  return names.length <= max ? names.join(", ") : `${names.slice(0, max).join(", ")} +${names.length - max} more`;
}

/** "$12.00" or "$12.00–$20.00" for products with several options. */
export function priceRange(min: number | null | undefined, max: number | null | undefined, currency?: string | null): string {
  if (min == null) return money(max, currency);
  if (max == null || Math.abs(max - min) < 0.005) return money(min, currency);
  return `${money(min, currency)}–${money(max, currency)}`;
}
