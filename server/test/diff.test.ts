import { describe, expect, it } from "vitest";
import { diffProducts, KnownProduct } from "../src/diff/products.js";
import { textDiff } from "../src/diff/text.js";
import type { ProductSnapshot } from "../src/types.js";

const known = (o: Partial<KnownProduct> & { externalId: string }): KnownProduct => ({
  id: 1, title: o.externalId, price: 10, available: true, quantity: null, variants: null, removedAt: null, missingCount: 0, ...o,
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

  it("reports relisted products and variant restocks", () => {
    const r = diffProducts(
      [
        known({ externalId: "r", removedAt: "2026-01-01" }),
        known({ externalId: "v", variants: [{ id: "1", title: "S", price: 10, available: false, quantity: null }, { id: "2", title: "M", price: 10, available: true, quantity: null }] }),
      ],
      [
        snap({ externalId: "r" }),
        snap({ externalId: "v", variants: [{ id: "1", title: "S", price: 10, available: true, quantity: null }, { id: "2", title: "M", price: 10, available: true, quantity: null }] }),
      ],
      { complete: true, baseline: false },
    );
    expect(types(r)).toEqual(["BACK_IN_STOCK:v", "RELISTED:r"]);
    expect(r.events.find((e) => e.externalId === "v")!.details).toEqual({ variants: ["S"] });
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
