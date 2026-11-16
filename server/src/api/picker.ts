import type { FastifyInstance } from "fastify";
import { browserAvailable } from "../fetch/browser.js";
import { closeSession, detectFields, fieldAt, nextLinkAt, PickerError, pointAt, preview, screenshotOf, startSession } from "../picker/session.js";
import type { SelectorConfig } from "../adapters/selector.js";

const num = (v: unknown, name: string) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw Object.assign(new Error(`${name} must be a number`), { statusCode: 400 });
  return n;
};

/** Turn picker problems into 400s with readable messages. */
async function safe<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e: any) {
    if (e instanceof PickerError || e?.name === "FetchError" || /Timeout|net::|Navigation/.test(String(e?.message))) {
      throw Object.assign(new Error(String(e.message).split("\n")[0]), { statusCode: 400 });
    }
    throw e;
  }
}

export async function registerPickerRoutes(app: FastifyInstance) {
  app.post<{ Body: { url: string } }>("/api/picker/start", async (req) => {
    if (!(await browserAvailable())) {
      throw Object.assign(new Error("The headless browser isn't installed. Run `npm run install-browser` in the WebWatch folder, then restart."), {
        statusCode: 400,
      });
    }
    const url = String(req.body?.url ?? "");
    if (!/^https?:\/\//i.test(url)) throw Object.assign(new Error("A full web address is required"), { statusCode: 400 });
    return safe(() => startSession(url));
  });

  app.get<{ Params: { id: string } }>("/api/picker/:id/screenshot", async (req, reply) => {
    const buf = await safe(async () => screenshotOf(req.params.id));
    reply.header("Cache-Control", "private, max-age=600").type("image/jpeg");
    return buf;
  });

  app.post<{ Params: { id: string }; Body: { x: number; y: number } }>("/api/picker/:id/point", async (req) =>
    safe(() => pointAt(req.params.id, num(req.body?.x, "x"), num(req.body?.y, "y"))),
  );

  app.post<{ Params: { id: string }; Body: { itemSelector: string } }>("/api/picker/:id/fields", async (req) =>
    safe(() => detectFields(req.params.id, String(req.body?.itemSelector ?? ""))),
  );

  app.post<{ Params: { id: string }; Body: { x: number; y: number; itemSelector: string } }>("/api/picker/:id/field", async (req) =>
    safe(() => fieldAt(req.params.id, num(req.body?.x, "x"), num(req.body?.y, "y"), String(req.body?.itemSelector ?? ""))),
  );

  app.post<{ Params: { id: string }; Body: { x: number; y: number } }>("/api/picker/:id/next", async (req) =>
    safe(() => nextLinkAt(req.params.id, num(req.body?.x, "x"), num(req.body?.y, "y"))),
  );

  app.post<{ Params: { id: string }; Body: { config: SelectorConfig } }>("/api/picker/:id/preview", async (req) => {
    const config = req.body?.config;
    if (!config?.itemSelector) throw Object.assign(new Error("Pick a product first"), { statusCode: 400 });
    return safe(() => preview(req.params.id, config));
  });

  app.delete<{ Params: { id: string } }>("/api/picker/:id", async (req) => {
    await closeSession(req.params.id);
    return { ok: true };
  });
}
