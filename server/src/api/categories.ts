import type { FastifyInstance } from "fastify";
import { getAdapter, liveContext } from "../adapters/index.js";

const bad = (msg: string) => Object.assign(new Error(msg), { statusCode: 400 });

function storeUrl(raw: unknown): string {
  let s = String(raw ?? "").trim();
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try {
    return new URL(s).toString();
  } catch {
    throw bad("That doesn't look like a valid web address");
  }
}

function adapterFor(id: unknown) {
  try {
    return getAdapter(String(id ?? ""));
  } catch (e: any) {
    throw bad(e.message);
  }
}

/** Store categories for the "what to track" choice when adding or editing a site. */
export async function registerCategoryRoutes(app: FastifyInstance) {
  app.post<{ Body: { url: string; adapter: string } }>("/api/stores/categories", async (req) => {
    const url = storeUrl(req.body?.url);
    const adapter = adapterFor(req.body?.adapter);
    if (!adapter.categories) return { supported: false, categories: [], fromUrl: [] };
    try {
      return { supported: true, ...(await adapter.categories(url, liveContext())) };
    } catch (e: any) {
      throw bad(`Couldn't read the store's categories: ${String(e?.message ?? e).split("\n")[0]}`);
    }
  });

  app.post<{ Body: { url: string; adapter: string } }>("/api/stores/count", async (req) => {
    const url = storeUrl(req.body?.url);
    const adapter = adapterFor(req.body?.adapter);
    if (!adapter.countAll) return { count: null, complete: false };
    try {
      return await adapter.countAll(url, liveContext());
    } catch (e: any) {
      throw bad(`Couldn't count the store's products: ${String(e?.message ?? e).split("\n")[0]}`);
    }
  });
}
