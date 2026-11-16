/**
 * Visual picker sessions: a page kept open in the headless browser so the user can click
 * on its screenshot to show WebWatch where the products are.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { BrowserContext, Page } from "playwright";
import { ROOT_DIR } from "../config.js";
import { getSettings } from "../settings.js";
import { getBrowser, holdBrowser } from "../fetch/browser.js";
import { isAllowedByRobots, FetchError } from "../fetch/http.js";
import { extractWithSelectors, SelectorConfig } from "../adapters/selector.js";
import { log } from "../log.js";

const WIDTH = 1280;
const MAX_HEIGHT = 8000;
const IDLE_MS = 10 * 60_000;
const MAX_SESSIONS = 2;

interface Session {
  id: string;
  url: string;
  context: BrowserContext;
  page: Page;
  screenshot: Buffer;
  height: number;
  lastUsed: number;
  release: () => void;
}

const sessions = new Map<string, Session>();
let runtime: string | null = null;

function runtimeSource(): string {
  runtime ??= fs.readFileSync(path.join(ROOT_DIR, "server", "assets", "picker-runtime.js"), "utf8");
  return runtime;
}

export class PickerError extends Error {}

async function ensureRuntime(page: Page) {
  const has = await page.evaluate(() => !!(window as any).__ww).catch(() => false);
  if (!has) await page.addScriptTag({ content: runtimeSource() });
}

export async function closeSession(id: string) {
  const s = sessions.get(id);
  if (!s) return;
  sessions.delete(id);
  await s.context.close().catch(() => undefined);
  s.release();
}

setInterval(() => {
  for (const s of sessions.values()) if (Date.now() - s.lastUsed > IDLE_MS) void closeSession(s.id);
}, 60_000).unref();

function get(id: string): Session {
  const s = sessions.get(id);
  if (!s) throw new PickerError("This picking session has expired. Start again.");
  s.lastUsed = Date.now();
  return s;
}

export async function startSession(url: string) {
  if (!(await isAllowedByRobots(url))) throw new FetchError(`Blocked by robots.txt: ${url} (you can change this in Settings)`);
  // Keep at most MAX_SESSIONS pages open: close the oldest.
  while (sessions.size >= MAX_SESSIONS) {
    const oldest = [...sessions.values()].sort((a, b) => a.lastUsed - b.lastUsed)[0];
    await closeSession(oldest.id);
  }
  const release = holdBrowser();
  let context: BrowserContext | undefined;
  try {
    const browser = await getBrowser();
    context = await browser.newContext({ userAgent: getSettings().userAgent, viewport: { width: WIDTH, height: 900 } });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    await ensureRuntime(page);
    await page.evaluate((max) => (window as any).__ww.preload(max), MAX_HEIGHT);
    await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => undefined);
    const fullHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    const height = Math.min(fullHeight, MAX_HEIGHT);
    const screenshot = await page.screenshot({ type: "jpeg", quality: 70, fullPage: true, clip: { x: 0, y: 0, width: WIDTH, height } });
    const id = crypto.randomUUID();
    sessions.set(id, { id, url: page.url(), context, page, screenshot, height, lastUsed: Date.now(), release });
    log.info(`Picker opened ${page.url()}`);
    return { id, url: page.url(), width: WIDTH, height, truncated: fullHeight > MAX_HEIGHT };
  } catch (e) {
    await context?.close().catch(() => undefined);
    release();
    throw e;
  }
}

export function screenshotOf(id: string): Buffer {
  return get(id).screenshot;
}

async function run<T>(id: string, fn: string, ...args: unknown[]): Promise<T> {
  const s = get(id);
  await ensureRuntime(s.page);
  return s.page.evaluate(([name, a]) => (window as any).__ww[name as string](...(a as unknown[])), [fn, args] as const) as Promise<T>;
}

export interface Level {
  selector: string;
  count: number;
  hasLink: boolean;
  hasPrice: boolean;
  sample: string;
  boxes: { x: number; y: number; w: number; h: number }[];
}

export const pointAt = (id: string, x: number, y: number) => run<{ levels: Level[]; best: number }>(id, "candidates", x, y);
export const detectFields = (id: string, itemSelector: string) => run<Partial<SelectorConfig>>(id, "detectFields", itemSelector);
export const fieldAt = (id: string, x: number, y: number, itemSelector: string) =>
  run<{ selector?: string; samples?: string[]; error?: string }>(id, "fieldAt", x, y, itemSelector);
export const nextLinkAt = (id: string, x: number, y: number) => run<{ selector?: string; href?: string; error?: string }>(id, "nextLinkAt", x, y);

/** Products extracted with this config (same code the real checks use), plus each card's box. */
export async function preview(id: string, config: SelectorConfig) {
  const s = get(id);
  const html = await s.page.content();
  const products = extractWithSelectors(html, s.url, config);
  const items = await run<{ index: number; box: { x: number; y: number; w: number; h: number }; link: string | null }[]>(
    id,
    "items",
    config.itemSelector,
    config.linkSelector ?? null,
  );
  // The checker identifies a product by its link — use the same id so "only these" picks line up with real checks.
  // (Cards without a link can only be watched as part of "all products".)
  const ids = new Set(products.map((p) => p.externalId));
  const withIds = items.map((it) => ({ ...it, externalId: it.link && ids.has(it.link) ? it.link : null }));
  return { url: s.url, count: products.length, products: products.slice(0, 60), items: withIds };
}
