/**
 * Small fake stores on localhost (Shopify, WooCommerce, plain JSON-LD shop) for tests and timing.
 * Every store has its own port, so WebWatch's per-host polite delay applies to each separately.
 */
import http from "node:http";
import { AddressInfo } from "node:net";

export type StoreKind = "shopify" | "woocommerce" | "jsonld";

export interface FakeStore {
  base: string;
  /** Paths requested, in order (query strings included). */
  hits: string[];
  close(): Promise<void>;
}

export interface FakeStoreOpts {
  products: number;
  /** Simulated server latency per response. */
  latencyMs?: number;
  /** WooCommerce: every Nth product is variable with 3 variations. */
  variableEvery?: number;
}

export async function startFakeStore(kind: StoreKind, opts: FakeStoreOpts): Promise<FakeStore> {
  const hits: string[] = [];
  const n = opts.products;
  const ids = Array.from({ length: n }, (_, i) => i + 1);
  const shopify = (id: number) => ({
    id, title: `Product ${id}`, handle: `p${id}`, product_type: id % 2 ? "Odd" : "Even", tags: [],
    images: [{ src: `https://cdn.test/${id}.jpg` }],
    variants: [{ id: id * 10, title: "Default Title", price: `${id}.00`, available: id % 5 !== 0 }],
  });
  const wooVariable = (id: number) => !!opts.variableEvery && id % opts.variableEvery === 0;
  const woo = (id: number) => ({
    id, name: `Product ${id}`, permalink: `http://store/product/p${id}`, images: [],
    prices: { price: String(id * 100), regular_price: String(id * 100), currency_code: "USD", currency_minor_unit: 2 },
    is_in_stock: true, low_stock_remaining: null, categories: [{ name: "Things" }], tags: [],
    variations: wooVariable(id) ? [1, 2, 3].map((k) => ({ id: id * 1000 + k, attributes: [{ name: "Size", value: `S${k}` }] })) : [],
  });
  const wooVariation = (vid: number) => ({ ...woo(Math.floor(vid / 1000)), id: vid, variations: [], sku: `V${vid}` });
  const ldPage = (id: number) =>
    `<html><head><script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org", "@type": "Product", name: `Product ${id}`, sku: `P${id}`,
      offers: { "@type": "Offer", price: `${id}.00`, priceCurrency: "USD", availability: "https://schema.org/InStock" },
    })}</script></head><body><h1>Product ${id}</h1></body></html>`;

  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    hits.push(url.pathname + url.search);
    const json = (body: unknown) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(body));
    };
    const notFound = () => {
      res.statusCode = 404;
      res.end("not found");
    };
    const respond = () => {
      const p = url.pathname;
      const page = Number(url.searchParams.get("page") ?? 1);
      if (kind === "shopify") {
        if (p === "/products.json") {
          const limit = Math.min(250, Number(url.searchParams.get("limit") ?? 30));
          return json({ products: ids.slice((page - 1) * limit, page * limit).map(shopify) });
        }
        if (p === "/cart.js") return json({ currency: "USD", items: [] });
        if (p === "/") return res.end(`<html><head><title>Fake Shopify</title></head><body><a href="/products/p1">P1</a></body></html>`);
        return notFound();
      }
      if (kind === "woocommerce") {
        const m = p.match(/^\/wp-json\/wc\/store\/v1\/products(?:\/(\d+))?$/);
        if (m?.[1]) return json(wooVariation(Number(m[1])));
        if (m) {
          const per = Math.min(100, Number(url.searchParams.get("per_page") ?? 10));
          const slice = ids.slice((page - 1) * per, page * per);
          res.setHeader("X-WP-Total", String(n));
          res.setHeader("X-WP-TotalPages", String(Math.ceil(n / per)));
          return json(slice.map(woo));
        }
        if (p === "/") return res.end(`<html><head><title>Fake Woo</title></head><body>wp-content woocommerce</body></html>`);
        return notFound();
      }
      // jsonld
      if (p === "/") {
        res.setHeader("Content-Type", "text/html");
        return res.end(
          `<html><head><title>Fake Shop</title><script type="application/ld+json">{"@type":"Organization","name":"Fake Shop"}</script></head><body>${ids
            .map((id) => `<a href="/product/p${id}">Product ${id}</a>`)
            .join("")}</body></html>`,
        );
      }
      const m = p.match(/^\/product\/p(\d+)$/);
      if (m) {
        res.setHeader("Content-Type", "text/html");
        return res.end(ldPage(Number(m[1])));
      }
      return notFound();
    };
    if (opts.latencyMs) setTimeout(respond, opts.latencyMs);
    else respond();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  return {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    hits,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}
