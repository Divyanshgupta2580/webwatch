import fs from "node:fs";
import path from "node:path";
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import { config, paths } from "./config.js";
import { registerRoutes } from "./api/routes.js";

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

  fs.mkdirSync(paths.snapshots, { recursive: true });
  await app.register(fastifyStatic, { root: paths.snapshots, prefix: "/snapshots/", decorateReply: false });

  const indexHtml = path.join(config.webDist, "index.html");
  if (fs.existsSync(indexHtml)) {
    await app.register(fastifyStatic, { root: config.webDist, prefix: "/", wildcard: false });
    // SPA fallback: unknown non-API GETs serve the dashboard.
    app.setNotFoundHandler((req, reply) => {
      if (req.method === "GET" && !req.url.startsWith("/api/")) {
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
