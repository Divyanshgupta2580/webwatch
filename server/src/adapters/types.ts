import type { ProductSnapshot, ScanResult } from "../types.js";
import type { RenderOpts } from "../fetch/browser.js";

/** I/O helpers injected into adapters (so tests can supply fixtures). */
export interface AdapterContext {
  getText(url: string): Promise<string>;
  /** Returns null on 404. `probe`: a detection guess, so fail fast (no retries, shorter timeout). */
  getJson<T = any>(url: string, opts?: { probe?: boolean }): Promise<T | null>;
  /** Fetch HTML, using the headless browser when `render` is true. */
  getHtml(url: string, opts?: { render?: boolean } & RenderOpts): Promise<{ html: string; screenshot?: Buffer }>;
}

export interface ConfigField {
  key: string;
  label: string;
  type: "text" | "number" | "boolean";
  placeholder?: string;
  help?: string;
}

/** Extra information from WebWatch that adapters may use to save requests. */
export interface ScanHints {
  /** externalIds the user is watching; undefined = all. */
  watchedIds?: Set<string>;
  /**
   * Quick look for the Add-a-site preview: read only the first page and skip per-product detail
   * requests (variations, product pages). The result is then usually incomplete.
   */
  quick?: boolean;
  /** Called with each batch of products as soon as it is read, so the first check can show them early. */
  onProducts?: (batch: ProductSnapshot[]) => void;
  /** Product-level data is enough: skip per-size/colour requests. */
  skipVariants?: boolean;
}

/** A store category (WooCommerce product category, Shopify collection). */
export interface StoreCategory {
  /** WooCommerce term id / Shopify collection id. */
  id: string;
  /** URL handle (Shopify scans by this). */
  slug: string;
  name: string;
  /** Product count reported by the store (WooCommerce may leave out sub-categories). */
  count?: number | null;
  parent?: string | null;
  url?: string;
}

/** Categories saved on a site as `config.categories`. */
export type CategoryScope = Pick<StoreCategory, "id" | "slug" | "name">[];

/** null = no choice saved (follow the URL: a category URL means that category); [] = the whole store. */
export function scopeOf(config: Record<string, any> | undefined): CategoryScope | null {
  const c = config?.categories;
  if (!Array.isArray(c)) return null;
  return c
    .filter((x) => x && (x.id != null || x.slug))
    .map((x) => ({ id: String(x.id ?? x.slug), slug: String(x.slug ?? x.id), name: String(x.name ?? x.slug ?? x.id) }));
}

export interface Adapter {
  id: string;
  name: string;
  description: string;
  configFields: ConfigField[];
  /** Cheap check whether this adapter can handle the URL. */
  detect(url: string, ctx: AdapterContext): Promise<boolean>;
  scan(url: string, config: Record<string, any>, ctx: AdapterContext, hints?: ScanHints): Promise<ScanResult>;
  /** Stores with categories: list them, plus the one(s) the URL points at. */
  categories?(url: string, ctx: AdapterContext): Promise<{ categories: StoreCategory[]; fromUrl: StoreCategory[] }>;
  /** Count every product in the store (cheap requests, no size/colour details). */
  countAll?(url: string, ctx: AdapterContext): Promise<{ count: number; complete: boolean }>;
}
