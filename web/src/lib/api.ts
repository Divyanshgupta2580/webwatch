export type EventType =
  | "NEW"
  | "REMOVED"
  | "RELISTED"
  | "PRICE_DROP"
  | "PRICE_INCREASE"
  | "BACK_IN_STOCK"
  | "OUT_OF_STOCK"
  | "QTY_CHANGE"
  | "VARIANT_ADDED"
  | "VARIANT_REMOVED"
  | "PAGE_CHANGED";

export interface ConfigField {
  key: string;
  label: string;
  type: "text" | "number" | "boolean" | "password";
  placeholder?: string;
  help?: string;
  required?: boolean;
}

export interface SystemInfo {
  version: string;
  browser: boolean;
  adapters: { id: string; name: string; description: string; configFields: ConfigField[] }[];
  channelTypes: { id: string; name: string; description: string; free: boolean; fields: ConfigField[] }[];
  eventTypes: EventType[];
}

export interface Site {
  id: number;
  name: string;
  url: string;
  adapter: string;
  config: Record<string, any>;
  interval_minutes: number;
  enabled: boolean;
  baseline_done: boolean;
  auto_watch_new: boolean;
  tags: string[];
  error_count?: number;
  last_checked_at: string | null;
  next_check_at: string | null;
  last_status: "ok" | "error" | null;
  last_error: string | null;
  running: boolean;
  product_count?: number;
  in_stock_count?: number;
  watched_count?: number;
  unseen_count?: number;
  last_change_at?: string | null;
}

export interface SiteDetail extends Site {
  runs: { id: number; started_at: string; finished_at: string; status: string; error: string | null; item_count: number; change_count: number }[];
  counts: { total: number; in_stock: number; out_of_stock: number; new_7d: number; removed: number; watched: number };
  page?: { at: string; text: string };
}

export interface Variant {
  id: number;
  external_id: string;
  title: string;
  sku: string | null;
  price: number | null;
  compare_at_price: number | null;
  available: boolean | null;
  quantity: number | null;
  first_seen_at: string;
  removed_at: string | null;
  low: number | null;
  high: number | null;
  history: { at: string; price: number | null; available: boolean | null; quantity: number | null }[];
}

export interface Product {
  id: number;
  site_id: number;
  external_id: string;
  title: string;
  url: string | null;
  image: string | null;
  currency: string | null;
  price: number | null;
  compare_at_price: number | null;
  available: boolean | null;
  quantity: number | null;
  price_max?: number | null;
  variant_count?: number;
  watched: boolean;
  product_type: string | null;
  tags: string | null;
  first_seen_at: string;
  last_seen_at: string;
  removed_at: string | null;
}

export interface ProductPage {
  total: number;
  items: Product[];
}

export interface ProductFacets {
  total: number;
  watched: number;
  types: { name: string; count: number }[];
}

export interface ProductDetail extends Product {
  variants: Variant[] | null;
  site_name: string;
  history: { at: string; price: number | null; available: boolean | null; quantity: number | null }[];
  events: ChangeEvent[];
  priceStats: { min: number; max: number; first: number } | null;
}

export interface ChangeEvent {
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
  snapshot: string | null;
  seen: boolean;
  at: string;
}

export interface Channel {
  id: number;
  name: string;
  type: string;
  config: Record<string, any>;
  enabled: boolean;
  last_sent_at: string | null;
  last_error: string | null;
  digest_minutes: number;
  rules: { id: number; site_id: number | null; event_types: EventType[] | null; min_change_pct: number | null; keywords: string | null; tag: string | null }[];
}

export interface Stats {
  sites: number;
  sitesWithErrors: number;
  products: number;
  inStock: number;
  changes24h: number;
  unseen: number;
  byType: Partial<Record<EventType, number>>;
  daily: { day: string; count: number }[];
}

export interface ScanPreview {
  url?: string;
  adapter?: string;
  name?: string;
  count: number;
  /** The quick look stopped early; the first check will read the rest. */
  more?: boolean;
  /** Roughly how many products the full read will find, when known. */
  estimatedTotal?: number;
  preview:{ externalId: string; title: string; url?: string; image?: string; price: number | null; currency?: string; available: boolean | null; quantity: number | null }[];
  page?: { text: string };
  complete?: boolean;
  warnings: string[];
}

/** A store category (WooCommerce category / Shopify collection). */
export interface StoreCategory {
  id: string;
  slug: string;
  name: string;
  count?: number | null;
  parent?: string | null;
  url?: string;
}
/** What a site saves in `config.categories` ([] = whole store). */
export type CategoryRef = Pick<StoreCategory, "id" | "slug" | "name">;

export interface StoreCategories {
  supported: boolean;
  categories: StoreCategory[];
  fromUrl: StoreCategory[];
}

export type Settings = Record<string, any>;

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>("GET", url),
  post: <T>(url: string, body?: unknown) => request<T>("POST", url, body ?? {}),
  patch: <T>(url: string, body: unknown) => request<T>("PATCH", url, body),
  put: <T>(url: string, body: unknown) => request<T>("PUT", url, body),
  del: <T>(url: string) => request<T>("DELETE", url),
};
