import type { ScanResult } from "../types.js";
import type { RenderOpts } from "../fetch/browser.js";

/** I/O helpers injected into adapters (so tests can supply fixtures). */
export interface AdapterContext {
  getText(url: string): Promise<string>;
  /** Returns null on 404. */
  getJson<T = any>(url: string): Promise<T | null>;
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
  /** Product-level data is enough (add-site preview): skip per-size/colour requests. */
  skipVariants?: boolean;
}

export interface Adapter {
  id: string;
  name: string;
  description: string;
  configFields: ConfigField[];
  /** Cheap check whether this adapter can handle the URL. */
  detect(url: string, ctx: AdapterContext): Promise<boolean>;
  scan(url: string, config: Record<string, any>, ctx: AdapterContext, hints?: ScanHints): Promise<ScanResult>;
}
