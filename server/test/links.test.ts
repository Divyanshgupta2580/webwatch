import { describe, expect, it } from "vitest";
import { eventLink, messageLink, type NotifyEvent } from "../src/notify/format.js";

const ev = (over: Partial<NotifyEvent>): NotifyEvent => ({
  id: 1,
  type: "PRICE_DROP",
  title: "Tee",
  siteId: 1,
  siteName: "Kith",
  siteUrl: "https://kith.com/collections/mens",
  productId: 5,
  oldValue: "20",
  newValue: "15",
  currency: "USD",
  url: "https://kith.com/products/tee",
  image: null,
  details: {},
  at: "2026-11-16T00:00:00Z",
  ...over,
});

describe("notification links", () => {
  it("links a change to the product page on the store", () => {
    expect(eventLink(ev({}))).toBe("https://kith.com/products/tee");
  });

  it("links a removed product to the store it came from", () => {
    expect(eventLink(ev({ type: "REMOVED" }))).toBe("https://kith.com/");
  });

  it("falls back to the store when a product has no link, and to the page for page watches", () => {
    expect(eventLink(ev({ url: null }))).toBe("https://kith.com/");
    expect(eventLink(ev({ type: "PAGE_CHANGED", productId: null, url: null, siteUrl: "https://example.com/news" }))).toBe("https://example.com/news");
  });

  it("never links to localhost dashboards or non-web links", () => {
    expect(eventLink(ev({ url: "javascript:alert(1)", siteUrl: null }))).toBeNull();
    expect(eventLink(ev({ id: 0, siteId: 0, url: null, siteUrl: null }))).toBeNull();
  });

  it("uses the store for a message with several changes from one store, and nothing across stores", () => {
    expect(messageLink([ev({}), ev({ id: 2, url: "https://kith.com/products/hat" })])).toBe("https://kith.com/");
    expect(messageLink([ev({}), ev({ id: 2, siteId: 2, siteUrl: "https://other.com/", url: "https://other.com/products/x" })])).toBeNull();
  });
});
