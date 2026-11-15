import { describe, expect, it } from "vitest";
import { parsePrice, parseAvailability, jsonLdNodes, productFromJsonLd } from "../src/adapters/util.js";
import { mapShopifyProduct } from "../src/adapters/shopify.js";
import { mapWooProduct } from "../src/adapters/woocommerce.js";
import { productsOnPage, productLinks } from "../src/adapters/jsonld.js";
import { extractWithSelectors } from "../src/adapters/selector.js";
import { visibleText } from "../src/adapters/page.js";

describe("parsePrice", () => {
  it.each([
    ["$19.99", 19.99],
    ["$1,299.00", 1299],
    ["1.299,50 €", 1299.5],
    ["12,99 €", 12.99],
    ["£1,299", 1299],
    ["USD 5", 5],
    ["Price: 1.234.567", 1234567],
    ["CHF 1'234.50", 1234.5],
    ["free", null],
    [42, 42],
  ])("%s -> %s", (input, expected) => expect(parsePrice(input)).toBe(expected));
});

describe("parseAvailability", () => {
  it("maps schema.org and text", () => {
    expect(parseAvailability("https://schema.org/InStock")).toBe(true);
    expect(parseAvailability("http://schema.org/OutOfStock")).toBe(false);
    expect(parseAvailability("SoldOut")).toBe(false);
    expect(parseAvailability("Sold out")).toBe(false);
    expect(parseAvailability("PreOrder")).toBe(true);
    expect(parseAvailability("")).toBe(null);
  });
});

describe("shopify", () => {
  it("maps variants to price/availability", () => {
    const p = mapShopifyProduct(
      {
        id: 1,
        title: "Tee",
        handle: "tee",
        images: [{ src: "https://cdn/x.jpg" }],
        variants: [
          { id: 11, title: "S", price: "20.00", available: false, compare_at_price: "25.00" },
          { id: 12, title: "M", price: "18.00", available: true },
        ],
      },
      "https://shop.test",
    );
    expect(p).toMatchObject({
      externalId: "1",
      url: "https://shop.test/products/tee",
      price: 18,
      compareAtPrice: 25,
      available: true,
      quantity: null,
      image: "https://cdn/x.jpg",
    });
    expect(p.variants).toHaveLength(2);
  });

  it("sums inventory_quantity when every variant exposes it", () => {
    const p = mapShopifyProduct(
      { id: 2, title: "Mug", handle: "mug", variants: [
        { id: 1, price: "5", available: true, inventory_quantity: 3 },
        { id: 2, price: "5", available: true, inventory_quantity: 4 },
      ] },
      "https://shop.test",
    );
    expect(p.quantity).toBe(7);
  });
});

describe("woocommerce", () => {
  it("converts minor units and stock", () => {
    const p = mapWooProduct({
      id: 9,
      name: "Hat &amp; <b>Cap</b>",
      permalink: "https://woo.test/p/hat",
      images: [{ src: "https://woo.test/hat.jpg" }],
      prices: { price: "1500", regular_price: "2000", currency_code: "EUR", currency_minor_unit: 2 },
      is_in_stock: true,
      low_stock_remaining: 2,
    });
    expect(p).toMatchObject({ externalId: "9", price: 15, compareAtPrice: 20, currency: "EUR", available: true, quantity: 2 });
    expect(p.title).toBe("Hat &amp; Cap");
  });
});

const productPage = `<html><head>
<script type="application/ld+json">
{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},{"@type":"Product","name":"Widget","sku":"W-1",
"image":["/img/w.jpg"],"offers":{"@type":"Offer","price":"9.50","priceCurrency":"USD","availability":"https://schema.org/InStock",
"inventoryLevel":{"@type":"QuantitativeValue","value":12}}}]}
</script></head><body><h1>Widget</h1></body></html>`;

describe("json-ld", () => {
  it("extracts a product from @graph", () => {
    const [p] = productsOnPage(productPage, "https://store.test/products/widget");
    expect(p).toMatchObject({ externalId: "W-1", title: "Widget", price: 9.5, currency: "USD", available: true, quantity: 12, image: "https://store.test/img/w.jpg" });
  });

  it("handles AggregateOffer and ProductGroup variants", () => {
    const html = `<script type="application/ld+json">{"@type":"ProductGroup","name":"Shoe","productGroupID":"S1",
      "hasVariant":[{"@type":"Product","name":"Shoe 9","sku":"S1-9","offers":{"price":"80","availability":"OutOfStock"}},
                    {"@type":"Product","name":"Shoe 10","sku":"S1-10","offers":{"price":"75","availability":"InStock"}}]}</script>`;
    const nodes = jsonLdNodes(html);
    const group = productFromJsonLd(nodes[0], "https://s.test/shoe")!;
    expect(group).toMatchObject({ externalId: "S1", price: 75, available: true });
    expect(group.variants).toHaveLength(2);
  });

  it("finds product links on a listing page", () => {
    const html = `<a href="/products/a">A</a><a href="/products/b?x=1">B</a><a href="/about">About</a><a href="https://other.test/products/c">C</a>`;
    expect(productLinks(html, "https://store.test/collections/all")).toEqual([
      "https://store.test/products/a",
      "https://store.test/products/b",
    ]);
  });
});

describe("css selectors", () => {
  it("extracts cards", () => {
    const html = `<div class="grid">
      <div class="card"><a href="/p/1"><img src="/1.jpg"><h3>Alpha</h3></a><span class="price">$10.00</span></div>
      <div class="card"><a href="/p/2"><h3>Beta</h3></a><span class="price">$12.50</span><span class="badge">Sold out</span></div>
    </div>`;
    const out = extractWithSelectors(html, "https://shop.test/list", { itemSelector: ".card", priceSelector: ".price" });
    expect(out).toEqual([
      expect.objectContaining({ externalId: "https://shop.test/p/1", title: "Alpha", price: 10, available: null, image: "https://shop.test/1.jpg" }),
      expect.objectContaining({ externalId: "https://shop.test/p/2", title: "Beta", price: 12.5, available: false }),
    ]);
  });
});

describe("page text", () => {
  it("ignores scripts and filtered lines", () => {
    const html = `<body><script>var x=1</script><main><h1>Title</h1><p>Hello <b>world</b></p><p>42 people viewing</p></main><footer>f</footer></body>`;
    expect(visibleText(html, "main", "people viewing")).toBe("Title\nHello world");
  });
});
