import type { Adapter, AdapterContext } from "./types.js";
import { shopifyAdapter } from "./shopify.js";
import { wooAdapter } from "./woocommerce.js";
import { jsonLdAdapter } from "./jsonld.js";
import { selectorAdapter } from "./selector.js";
import { pageAdapter } from "./page.js";
import { fetchJson, fetchText } from "../fetch/http.js";
import { renderPage } from "../fetch/browser.js";

/** Order matters: auto-detection tries them top to bottom. New adapters plug in here. */
export const adapters: Adapter[] = [shopifyAdapter, wooAdapter, jsonLdAdapter, selectorAdapter, pageAdapter];

export function getAdapter(id: string): Adapter {
  const a = adapters.find((x) => x.id === id);
  if (!a) throw new Error(`Unknown adapter "${id}"`);
  return a;
}

export async function detectAdapter(url: string, ctx: AdapterContext = liveContext()): Promise<Adapter> {
  for (const a of adapters) {
    if (await a.detect(url, ctx)) return a;
  }
  return pageAdapter;
}

/** Real network context; caches plain-HTTP HTML within one scan. */
export function liveContext(): AdapterContext {
  const cache = new Map<string, string>();
  return {
    getText: (url) => fetchText(url),
    getJson: (url) => fetchJson(url, { allow404: true }),
    async getHtml(url, opts = {}) {
      if (opts.render || opts.screenshot) return renderPage(url, opts);
      if (!cache.has(url)) cache.set(url, await fetchText(url));
      return { html: cache.get(url)! };
    },
  };
}

export type { Adapter, AdapterContext };
