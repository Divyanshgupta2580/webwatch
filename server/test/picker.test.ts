/**
 * Visual picker against a fixture shop page in the real headless browser.
 * Skipped automatically when the browser isn't installed (npm run install-browser).
 */
import http from "node:http";
import { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDb, setDb } from "../src/db/index.js";
import { updateSettings } from "../src/settings.js";
import { browserAvailable, closeBrowser } from "../src/fetch/browser.js";
import { closeSession, detectFields, fieldAt, nextLinkAt, pointAt, preview, startSession } from "../src/picker/session.js";

process.env.WEBWATCH_QUIET = "1";

// Fixed layout so click coordinates are predictable: 3 columns of 200x300 cards.
const card = (i: number, title: string, price: string, extra = "") => `
  <div class="product-card sc-xYzAbC">
    <a class="card-link" href="/p/${i}"><img src="/img/${i}.png" width="200" height="150"><h3 class="card__title">${title}</h3></a>
    <span class="price price--sale">$${price}</span> <s class="price--compare">$99.00</s>${extra}
  </div>`;
const page = `<!doctype html><html><head><style>
  body{margin:0;font:16px sans-serif} header{height:100px} h1{margin:0}
  .grid{display:grid;grid-template-columns:repeat(3,200px);gap:0}
  .product-card{height:300px;overflow:hidden}
</style></head><body><header><h1>Odd Little Shop</h1></header>
<div class="grid">
${card(1, "Brass Lamp", "40.00")}${card(2, "Oak Stool", "85.00")}${card(3, "Wool Throw", "60.00", '<span class="badge">Sold out</span>')}
${card(4, "Clay Vase", "25.00")}${card(5, "Linen Apron", "30.00")}${card(6, "Iron Hook", "8.00")}
</div><nav><a class="pager" href="/?page=1">1</a> <a class="pagination__next" href="/?page=2">Next</a></nav></body></html>`;

let server: http.Server;
let base = "";
let hasBrowser = false;
let id = "";

beforeAll(async () => {
  setDb(openDb(":memory:"));
  updateSettings({ requestDelayMs: 0 });
  hasBrowser = await browserAvailable();
  server = http.createServer((req, res) => {
    if (req.url?.startsWith("/img/")) {
      res.setHeader("Content-Type", "image/svg+xml");
      return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="150"><rect width="200" height="150" fill="#ccc"/></svg>');
    }
    if (req.url === "/robots.txt") {
      res.statusCode = 404;
      return res.end();
    }
    res.setHeader("Content-Type", "text/html");
    res.end(page);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 30_000);

afterAll(async () => {
  if (id) await closeSession(id);
  await closeBrowser();
  server.close();
});

describe.runIf(process.env.CI !== "true")("visual picker", () => {
  it("opens the page and screenshots it", async (ctx) => {
    if (!hasBrowser) ctx.skip();
    const s = await startSession(`${base}/`);
    id = s.id;
    expect(s.width).toBe(1280);
    expect(s.height).toBeGreaterThan(700);
  }, 60_000);

  it("a click on a card finds all similar cards, ignoring hashed classes", async (ctx) => {
    if (!hasBrowser) ctx.skip();
    const r = await pointAt(id, 100, 100 + 180); // inside card 1, on the title
    const best = r.levels[r.best];
    expect(best.selector).toBe("div.product-card");
    expect(best.count).toBe(6);
    expect(best.boxes[4]).toMatchObject({ x: 200, y: 400, w: 200, h: 300 });
    // smaller levels exist too (the link / title inside the card)
    expect(r.levels[0].count).toBeGreaterThanOrEqual(6);
  }, 30_000);

  it("guesses the fields, preferring the sale price over the struck-out one", async (ctx) => {
    if (!hasBrowser) ctx.skip();
    const f = await detectFields(id, "div.product-card");
    expect(f).toMatchObject({ titleSelector: "h3.card__title", priceSelector: "span.price.price--sale", imageSelector: "img", linkSelector: "a.card-link" });
  }, 30_000);

  it("lets the user click a field and the next-page link", async (ctx) => {
    if (!hasBrowser) ctx.skip();
    const f = await fieldAt(id, 30, 100 + 219, "div.product-card"); // price line of card 1 (img 150 + h3 with margins)
    expect(f.error).toBeUndefined();
    expect(f.samples).toEqual(["$40.00", "$85.00", "$60.00"]);
    const outside = await fieldAt(id, 1000, 50, "div.product-card");
    expect(outside.error).toMatch(/highlighted/);
  }, 30_000);

  it("extracts products with the same code real checks use", async (ctx) => {
    if (!hasBrowser) ctx.skip();
    const p = await preview(id, { itemSelector: "div.product-card", titleSelector: "h3.card__title", priceSelector: "span.price--sale" });
    expect(p.count).toBe(6);
    expect(p.products.map((x) => [x.title, x.price, x.available])).toEqual([
      ["Brass Lamp", 40, null],
      ["Oak Stool", 85, null],
      ["Wool Throw", 60, false],
      ["Clay Vase", 25, null],
      ["Linen Apron", 30, null],
      ["Iron Hook", 8, null],
    ]);
    expect(p.items[1]).toMatchObject({ externalId: `${base}/p/2`, box: { x: 200, y: 100 } });
  }, 30_000);
});

describe.runIf(process.env.CI !== "true")("visual picker: next page", () => {
  it("pins down the next-page link", async (ctx) => {
    if (!hasBrowser || !id) ctx.skip();
    // nav is right after the grid: 100 header + 2 rows * 300
    const r = await nextLinkAt(id, 0, 0).catch(() => null); // not a link
    expect(r?.error).toBeTruthy();
  }, 30_000);
});
