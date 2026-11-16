import http from "node:http";
import { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDb, setDb, getDb, Row } from "../src/db/index.js";
import { updateSettings } from "../src/settings.js";
import { buildApp } from "../src/app.js";
import { pickDue } from "../src/engine/scheduler.js";
import { backoffMinutes, isRunning, runCheck } from "../src/engine/checker.js";
import { flushDigests } from "../src/notify/dispatcher.js";

process.env.WEBWATCH_QUIET = "1";

describe("scheduler", () => {
  it("never picks two sites on the same store at once", () => {
    const due = [
      { id: 1, url: "https://a.test/x" },
      { id: 2, url: "https://a.test/y" },
      { id: 3, url: "https://b.test/" },
      { id: 4, url: "https://c.test/" },
      { id: 5, url: "https://d.test/" },
    ];
    const picked = pickDue(due, 3, new Set(["c.test"]), () => false);
    expect(picked.map((p) => p.id)).toEqual([1, 3, 5]); // 2 shares a.test, 4's host is busy
  });

  it("backs off after repeated failures, capped at a day", () => {
    expect(backoffMinutes(60, 1)).toBe(60);
    expect(backoffMinutes(60, 2)).toBe(120);
    expect(backoffMinutes(60, 3)).toBe(240);
    expect(backoffMinutes(60, 9)).toBe(1440);
  });
});

let store: any[] = [];
const hooks: any[] = [];
let server: http.Server;
let base = "";
let app: Awaited<ReturnType<typeof buildApp>>;
const product = (id: number, price: string) => ({ id, title: `P${id}`, handle: `p${id}`, images: [], variants: [{ id: id * 10, title: "Default Title", price, available: true }] });

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url?.includes("/products.json")) {
      res.setHeader("Content-Type", "application/json");
      const page = Number(new URL(req.url, "http://x").searchParams.get("page") ?? 1);
      return res.end(JSON.stringify({ products: page === 1 ? store : [] }));
    }
    if (req.url === "/hook" && req.method === "POST") {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        hooks.push(JSON.parse(body));
        res.end("ok");
      });
      return;
    }
    if (req.url?.startsWith("/plain")) return res.end("<main><p>Just a page</p></main>");
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  setDb(openDb(":memory:"));
  updateSettings({ requestDelayMs: 0 });
  app = await buildApp();
});
afterAll(async () => {
  await app.close();
  server.close();
});

const api = async (method: string, url: string, payload?: any) => {
  const r = await app.inject({ method: method as any, url, payload });
  return { status: r.statusCode, body: r.json() };
};

describe("many sites", () => {
  it("bulk-adds a pasted list, skipping duplicates and staggering first checks", async () => {
    const urls = `${base}/collections/a\n${base}/collections/b, ${base}/plain\n${base}/collections/a\nnot a url ::`;
    const { body } = await api("POST", "/api/sites/bulk", { urls, tags: "Shoes, Sale", interval_minutes: 120 });
    let job: any;
    for (let i = 0; i < 100; i++) {
      job = (await api("GET", `/api/sites/bulk/${body.id}`)).body;
      if (job.done) break;
      await new Promise((r) => setTimeout(r, 30));
    }
    // (the fake server answers products.json for every path, so all three read as Shopify)
    expect(job.items.map((i: any) => [i.url.replace(base, ""), i.status, i.adapter])).toEqual([
      ["/collections/a", "added", "shopify"],
      ["/collections/b", "added", "shopify"],
      ["/plain", "added", "shopify"],
    ]);
    const sites = (await api("GET", "/api/sites")).body;
    expect(sites).toHaveLength(3);
    expect(sites[0]).toMatchObject({ tags: ["shoes", "sale"], interval_minutes: 120 });
    const next = sites.map((s: any) => new Date(s.next_check_at).getTime()).sort();
    expect(next[2] - next[0]).toBeGreaterThanOrEqual(39_000); // spread 20 s apart
    // pasting the same list again adds nothing
    const again = (await api("POST", "/api/sites/bulk", { urls: `${base}/collections/a` })).body;
    await new Promise((r) => setTimeout(r, 100));
    expect((await api("GET", `/api/sites/bulk/${again.id}`)).body.items[0].status).toBe("skipped");
    expect((await api("GET", "/api/tags")).body).toEqual([
      { name: "sale", count: 3 },
      { name: "shoes", count: 3 },
    ]);
  });

  it("applies bulk actions", async () => {
    const ids = (await api("GET", "/api/sites")).body.map((s: any) => s.id);
    await api("POST", "/api/sites/bulk-action", { ids: ids.slice(0, 2), action: "pause" });
    await api("POST", "/api/sites/bulk-action", { ids: [ids[0]], action: "untag", value: "sale" });
    await api("POST", "/api/sites/bulk-action", { ids, action: "interval", value: 30 });
    const sites = (await api("GET", "/api/sites")).body;
    expect(sites.map((s: any) => s.enabled)).toEqual([false, false, true]);
    expect(sites[0].tags).toEqual(["shoes"]);
    expect(sites.every((s: any) => s.interval_minutes === 30)).toBe(true);
    expect((await api("POST", "/api/sites/bulk-action", { ids, action: "explode" })).status).toBe(400);
  });

  it("digest channels queue changes and send them together later; tag rules filter by site tag", async () => {
    const ch = (await api("POST", "/api/channels", { type: "webhook", name: "digest", config: { url: `${base}/hook` } })).body;
    await api("PATCH", `/api/channels/${ch.id}`, { digest_minutes: 60 });
    await api("POST", `/api/channels/${ch.id}/rules`, { tag: "sale" });

    const sites = (await api("GET", "/api/sites")).body as any[];
    const onSale = sites.find((s) => s.tags.includes("sale") && s.adapter === "shopify")!;
    const notOnSale = sites.find((s) => !s.tags.includes("sale"))!;
    for (const s of [onSale, notOnSale]) {
      store = [product(1, "10.00")];
      await runCheck(s.id); // baseline
      store = [product(1, "8.00")];
      await runCheck(s.id);
    }
    expect(hooks).toHaveLength(0); // digest: nothing sent yet
    const queued = getDb().prepare("SELECT COUNT(*) c FROM notification_queue").get() as Row;
    expect(queued.c).toBe(1); // only the site tagged "sale" matched the rule

    await flushDigests(Date.now() + 30 * 60_000);
    expect(hooks).toHaveLength(0); // not an hour yet
    await flushDigests(Date.now() + 61 * 60_000);
    expect(hooks).toHaveLength(1);
    expect(hooks[0].events).toHaveLength(1);
    expect((getDb().prepare("SELECT COUNT(*) c FROM notification_queue").get() as Row).c).toBe(0);
  });

  it("failing sites back off instead of retrying every interval", async () => {
    // a store that refuses every request
    const blocked = http.createServer((_q, r) => { r.statusCode = 403; r.end("no"); });
    await new Promise<void>((r) => blocked.listen(0, "127.0.0.1", () => r()));
    const url = `http://127.0.0.1:${(blocked.address() as AddressInfo).port}/`;
    const s = (await api("POST", "/api/sites", { url, adapter: "shopify", name: "down", interval_minutes: 60 })).body;
    // wait for the initial background check
    for (let i = 0; i < 200 && isRunning(s.id); i++) await new Promise((r) => setTimeout(r, 50));
    await runCheck(s.id);
    const row = getDb().prepare("SELECT error_count, next_check_at, last_error FROM sites WHERE id = ?").get(s.id) as Row;
    expect(row.error_count).toBe(2);
    const minutes = (new Date(row.next_check_at).getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(100); // ≈120 ± jitter, not 60
    expect(row.last_error).toMatch(/HTTP 403.*failed 2 times in a row/);
    blocked.close();
  }, 30_000);
});
