import { describe, expect, it } from "vitest";
import { diffProducts, KnownProduct, KnownVariant } from "../src/diff/products.js";
import { textDiff } from "../src/diff/text.js";
import type { ProductSnapshot, Variant } from "../src/types.js";

const known = (o: Partial<KnownProduct> & { externalId: string }): KnownProduct => ({
  id: 1, title: o.externalId, price: 10, available: true, quantity: null, variants: [], removedAt: null, missingCount: 0, ...o,
});
const snap = (o: Partial<ProductSnapshot> & { externalId: string }): ProductSnapshot => ({
  title: o.externalId, price: 10, available: true, quantity: null, ...o,
});
const types = (r: ReturnType<typeof diffProducts>) => r.events.map((e) => `${e.type}:${e.externalId}`).sort();

describe("diffProducts", () => {
  it("baseline produces no NEW events", () => {
    const r = diffProducts([], [snap({ externalId: "a" })], { complete: true, baseline: true });
    expect(r.events).toEqual([]);
  });

  it("detects new, price, stock and quantity changes", () => {
    const r = diffProducts(
      [known({ externalId: "p" }), known({ externalId: "s", available: false }), known({ externalId: "q", quantity: 5 })],
      [snap({ externalId: "p", price: 8 }), snap({ externalId: "s" }), snap({ externalId: "q", quantity: 2 }), snap({ externalId: "n" })],
      { complete: true, baseline: false },
    );
    expect(types(r)).toEqual(["BACK_IN_STOCK:s", "NEW:n", "PRICE_DROP:p", "QTY_CHANGE:q"]);
    expect(r.events.find((e) => e.type === "PRICE_DROP")!.details).toEqual({ pct: -20 });
  });

  it("needs two complete scans before marking removed", () => {
    const first = diffProducts([known({ externalId: "gone" })], [], { complete: true, baseline: false });
    expect(first.events).toEqual([]);
    expect(first.missing.get("gone")).toBe(1);
    const second = diffProducts([known({ externalId: "gone", missingCount: 1 })], [], { complete: true, baseline: false });
    expect(types(second)).toEqual(["REMOVED:gone"]);
  });

  it("never removes on an incomplete scan", () => {
    const r = diffProducts([known({ externalId: "x", missingCount: 5 })], [], { complete: false, baseline: false });
    expect(r.events).toEqual([]);
    expect(r.removed).toEqual([]);
  });

  it("reports relisted products", () => {
    const r = diffProducts([known({ externalId: "r", removedAt: "2026-01-01" })], [snap({ externalId: "r" })], { complete: true, baseline: false });
    expect(types(r)).toEqual(["RELISTED:r"]);
  });
});

const kv = (id: string, o: Partial<KnownVariant> = {}): KnownVariant => ({
  id: Number(id.replace(/\D/g, "")) || 1, externalId: id, title: id, price: 20, available: true, quantity: null, removedAt: null, missingCount: 0, ...o,
});
const sv = (id: string, o: Partial<Variant> = {}): Variant => ({ id, title: id, price: 20, available: true, quantity: null, ...o });
const opts = { complete: true, baseline: false };

describe("per-variant diffs", () => {
  it("tracks every variant's price, not just the cheapest, and groups them into one event", () => {
    // Cheapest (S at $10) is unchanged; M and L drop. A cheapest-only tracker would miss this.
    const r = diffProducts(
      [known({ externalId: "tee", price: 10, variants: [kv("S", { price: 10 }), kv("M"), kv("L")] })],
      [snap({ externalId: "tee", price: 10, variants: [sv("S", { price: 10 }), sv("M", { price: 15 }), sv("L", { price: 16 })] })],
      opts,
    );
    expect(types(r)).toEqual(["PRICE_DROP:tee"]);
    const e = r.events[0];
    expect(e.details!.variants.map((v: any) => v.title)).toEqual(["M", "L"]);
    expect(e.details!.pct).toBe(-25); // biggest drop
    expect(e).toMatchObject({ oldValue: "20.00", newValue: "15.00" });
  });

  it("groups restocks and sell-outs per product and flags 'all sold out'", () => {
    const r = diffProducts(
      [
        known({ externalId: "a", variants: [kv("S", { available: false }), kv("M", { available: false }), kv("L")] }),
        known({ externalId: "b", variants: [kv("S"), kv("M")] }),
      ],
      [
        snap({ externalId: "a", variants: [sv("S"), sv("M"), sv("L")] }),
        snap({ externalId: "b", available: false, variants: [sv("S", { available: false }), sv("M", { available: false })] }),
      ],
      opts,
    );
    expect(types(r)).toEqual(["BACK_IN_STOCK:a", "OUT_OF_STOCK:b"]);
    expect(r.events.find((e) => e.externalId === "a")!.details!.variants.map((v: any) => v.title)).toEqual(["S", "M"]);
    expect(r.events.find((e) => e.externalId === "b")!.details!.all).toBe(true);
  });

  it("first time a product is tracked per variant is a silent baseline", () => {
    const r = diffProducts([known({ externalId: "tee", variants: [] })], [snap({ externalId: "tee", price: 5, variants: [sv("S", { price: 5 }), sv("M")] })], opts);
    expect(r.events).toEqual([]);
  });

  it("single-variant products keep product-level events", () => {
    const r = diffProducts(
      [known({ externalId: "mug", price: 10, variants: [kv("D", { price: 10 })] })],
      [snap({ externalId: "mug", price: 8, variants: [sv("D", { price: 8 })] })],
      opts,
    );
    expect(types(r)).toEqual(["PRICE_DROP:mug"]);
    expect(r.events[0].details).toEqual({ pct: -20 });
  });

  it("reports new options immediately and removed options after two complete scans", () => {
    const first = diffProducts(
      [known({ externalId: "t", variants: [kv("S"), kv("M"), kv("XL")] })],
      [snap({ externalId: "t", variants: [sv("S"), sv("M"), sv("XXL", { price: 22 })] })],
      opts,
    );
    expect(types(first)).toEqual(["VARIANT_ADDED:t"]);
    expect(first.variantMissing.get("t")!.get("XL")).toBe(1);
    const second = diffProducts(
      [known({ externalId: "t", variants: [kv("S"), kv("M"), kv("XL", { missingCount: 1 }), kv("XXL")] })],
      [snap({ externalId: "t", variants: [sv("S"), sv("M"), sv("XXL")] })],
      opts,
    );
    expect(types(second)).toEqual(["VARIANT_REMOVED:t"]);
    expect(second.variantRemoved.get("t")).toEqual(["XL"]);
  });

  it("unwatched products only report NEW-type news, not price or stock changes", () => {
    const r = diffProducts(
      [known({ externalId: "u", watched: false, price: 10 }), known({ externalId: "gone", watched: false, missingCount: 1 })],
      [snap({ externalId: "u", price: 5, available: false }), snap({ externalId: "fresh" })],
      opts,
    );
    expect(types(r)).toEqual(["NEW:fresh"]);
    expect(r.removed).toEqual(["gone"]); // still recorded, just silent
  });

  it("ignores unknown availability and tiny float noise", () => {
    const r = diffProducts([known({ externalId: "a", price: 10.001 })], [snap({ externalId: "a", price: 10.002, available: null })], {
      complete: true, baseline: false,
    });
    expect(r.events).toEqual([]);
  });
});

describe("textDiff", () => {
  it("returns changed lines with context", () => {
    const before = ["a", "b", "c", "d", "e", "f", "g"].join("\n");
    const after = ["a", "b", "c", "D", "e", "f", "g"].join("\n");
    const d = textDiff(before, after, 1);
    expect(d.added).toBe(1);
    expect(d.removed).toBe(1);
    expect(d.lines.map((l) => `${l.type}:${l.text}`)).toEqual(["gap:…", "same:c", "del:d", "add:D", "same:e", "gap:…"]);
  });
});
