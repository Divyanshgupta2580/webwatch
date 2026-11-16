export interface Variant {
  id: string;
  title: string;
  price: number | null;
  compareAtPrice?: number | null;
  available: boolean | null;
  quantity: number | null;
  sku?: string;
}

/** Normalised product as returned by every adapter. */
export interface ProductSnapshot {
  externalId: string;
  title: string;
  url?: string;
  image?: string;
  currency?: string;
  price: number | null;
  compareAtPrice?: number | null;
  available: boolean | null;
  /** Only present when the store publishes stock counts. */
  quantity: number | null;
  variants?: Variant[];
  /** Store category / product type, used for filtering when choosing products. */
  productType?: string;
  tags?: string[];
}

export interface ScanResult {
  products: ProductSnapshot[];
  /** For whole-page / region watches. */
  page?: { text: string; html?: string; screenshot?: Buffer };
  /** False if the scan hit a page limit, so missing products must not count as removed. */
  complete: boolean;
  warnings?: string[];
  /** Quick scans only: how many products the full scan will probably find, when the adapter can tell. */
  estimatedTotal?: number;
}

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

export const EVENT_TYPES: EventType[] = [
  "NEW",
  "REMOVED",
  "RELISTED",
  "PRICE_DROP",
  "PRICE_INCREASE",
  "BACK_IN_STOCK",
  "OUT_OF_STOCK",
  "QTY_CHANGE",
  "VARIANT_ADDED",
  "VARIANT_REMOVED",
  "PAGE_CHANGED",
];

export interface SiteRow {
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
  /** scopeSignature() of the last successful check. */
  scanned_scope?: string | null;
  last_checked_at: string | null;
  next_check_at: string | null;
  last_status: string | null;
  last_error: string | null;
  created_at: string;
}
