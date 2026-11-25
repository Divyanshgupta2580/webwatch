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
  // Detection requests are guesses (most 404), so they fail fast instead of retrying.
  const probing: AdapterContext = { ...ctx, getJson: (u, o) => ctx.getJson(u, { probe: true, ...o }) };
  for (const a of adapters) {
    if (await a.detect(url, probing)) return a;
  }
  return pageAdapter;
}

/** Responses a context has already fetched (plain HTTP only), keyed by URL. */
interface ContextCache {
  html: Map<string, string>;
  json: Map<string, unknown>;
}
const CACHE = Symbol("cache");
type LiveContext = AdapterContext & { [CACHE]: ContextCache };

/**
 * Real network context. With `record`, responses are kept (for the Add-a-site preview, see rememberContext);
 * otherwise a pre-filled response is used once.
 */
export function liveContext(opts: { cache?: ContextCache; record?: boolean } = {}): AdapterContext {
  const cache = opts.cache ?? { html: new Map(), json: new Map() };
  const ctx: LiveContext = {
    [CACHE]: cache,
    getText: (url) => fetchText(url),
    async getJson(url, o = {}) {
      if (cache.json.has(url)) {
        const hit = cache.json.get(url);
        if (!opts.record) cache.json.delete(url); // big catalogue pages: don't hold them for the whole scan
        return hit as any;
      }
      const data = await fetchJson(url, { allow404: true, probe: o.probe });
      if (opts.record) cache.json.set(url, data);
      return data;
    },
    async getHtml(url, o = {}) {
      if (o.render || o.screenshot) return renderPage(url, o);
      // Like JSON: a real check uses a pre-filled page once and keeps nothing (one scan can read hundreds of pages).
      const hit = cache.html.get(url);
      if (!opts.record) cache.html.delete(url);
      const html = hit ?? (await fetchText(url));
      if (opts.record) cache.html.set(url, html);
      return { html };
    },
  };
  return ctx;
}

/**
 * What the Add-a-site preview already downloaded, kept briefly so the first full check right after
 * "Start watching" doesn't fetch the same pages again (each one costs a polite delay).
 */
const remembered = new Map<string, { at: number; cache: ContextCache }>();
const REMEMBER_MS = 10 * 60_000;

export function rememberContext(url: string, ctx: AdapterContext) {
  const cache = (ctx as Partial<LiveContext>)[CACHE];
  if (!cache) return;
  const now = Date.now();
  for (const [k, v] of remembered) if (now - v.at > REMEMBER_MS) remembered.delete(k);
  remembered.delete(url);
  remembered.set(url, { at: now, cache });
  // Bounded, in case someone previews lots of stores without adding them.
  while (remembered.size > 5) remembered.delete(remembered.keys().next().value!);
}

/** A live context pre-filled with the preview's responses for this URL (used once), or a fresh one. */
export function takeRememberedContext(url: string): AdapterContext {
  const r = remembered.get(url);
  remembered.delete(url);
  return liveContext({ cache: r && Date.now() - r.at <= REMEMBER_MS ? r.cache : undefined });
}

export type { Adapter, AdapterContext };
