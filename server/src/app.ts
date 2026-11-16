import fs from "node:fs";
import path from "node:path";
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { config, paths } from "./config.js";
import { registerRoutes } from "./api/routes.js";
import { registerPickerRoutes } from "./api/picker.js";
import { registerCategoryRoutes } from "./api/categories.js";

export async function buildApp() {
  const app = Fastify({ logger: { level: "warn" }, bodyLimit: 5 * 1024 * 1024 });

  // Optional password (HTTP Basic auth; any username) — set WEBWATCH_PASSWORD before exposing to a network.
  if (config.password) {
    app.addHook("onRequest", async (req, reply) => {
      const h = req.headers.authorization ?? "";
      const pass = h.startsWith("Basic ") ? Buffer.from(h.slice(6), "base64").toString().split(":").slice(1).join(":") : "";
      if (pass !== config.password) {
        reply.header("WWW-Authenticate", 'Basic realm="WebWatch"').status(401).send("Authentication required");
      }
    });
  }

  await registerRoutes(app);
  await registerPickerRoutes(app);
  await registerCategoryRoutes(app);

  fs.mkdirSync(paths.snapshots, { recursive: true });
  await app.register(fastifyStatic, { root: paths.snapshots, prefix: "/snapshots/", decorateReply: false });

  const indexHtml = path.join(config.webDist, "index.html");
  if (fs.existsSync(indexHtml)) {
    // wildcard (default) serves files added after startup too, e.g. a rebuilt bundle with new hashes.
    await app.register(fastifyStatic, { root: config.webDist, prefix: "/" });
    // SPA fallback: unknown non-API page URLs serve the dashboard. Missing files (/x.js) stay 404.
    app.setNotFoundHandler((req, reply) => {
      const pathname = req.url.split("?")[0];
      if (req.method === "GET" && !pathname.startsWith("/api/") && !/\.[a-z0-9]+$/i.test(pathname)) {
        reply.type("text/html").send(fs.readFileSync(indexHtml));
      } else reply.status(404).send({ error: "Not found" });
    });
  } else {
    app.get("/", async (_req, reply) =>
      reply
        .type("text/html")
        .send("<h1>WebWatch API is running</h1><p>The dashboard has not been built yet. Run <code>npm run build</code>, or use <code>npm run dev</code> and open http://localhost:5173.</p>"),
    );
  }
  return app;
}
