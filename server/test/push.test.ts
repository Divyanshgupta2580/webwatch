import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const sent: any[] = [];
let failWith: number | null = null;
// Same shape as the real ESM module (named exports only, no default) — see push-real.test.ts.
vi.mock("web-push", () => ({
  generateVAPIDKeys: () => ({ publicKey: "PUBLIC_KEY", privateKey: "PRIVATE_KEY" }),
  sendNotification: async (sub: any, body: string, opts: any) => {
    if (failWith) throw Object.assign(new Error("gone"), { statusCode: failWith });
    sent.push({ sub, body: JSON.parse(body), opts });
    return { statusCode: 201 };
  },
}));

import { openDb, setDb, getDb, Row } from "../src/db/index.js";
import { buildApp } from "../src/app.js";
import { resetVapidCache } from "../src/notify/push.js";
import { getChannelType } from "../src/notify/channels.js";
import { testEvent } from "../src/notify/dispatcher.js";

process.env.WEBWATCH_QUIET = "1";
let app: Awaited<ReturnType<typeof buildApp>>;
const sub = { endpoint: "https://push.example.test/abc", keys: { p256dh: "p", auth: "a" } };

beforeAll(async () => {
  setDb(openDb(":memory:"));
  resetVapidCache();
  app = await buildApp();
});
beforeEach(() => {
  sent.length = 0;
  failWith = null;
});

describe("browser push", () => {
  it("exposes only the public VAPID key and keeps it stable", async () => {
    const a = (await app.inject({ url: "/api/push/key" })).json();
    expect(a).toEqual({ publicKey: "PUBLIC_KEY" });
    const settings = (await app.inject({ url: "/api/settings" })).json();
    expect(JSON.stringify(settings)).not.toContain("PRIVATE_KEY");
  });

  it("rejects malformed subscriptions", async () => {
    const r = await app.inject({ method: "POST", url: "/api/push/subscribe", payload: { subscription: { endpoint: "nope" } } });
    expect(r.statusCode).toBe(400);
  });

  it("subscribing creates a Browser channel and a test reaches the device", async () => {
    const r = await app.inject({ method: "POST", url: "/api/push/subscribe", payload: { subscription: sub, label: "Chrome on Windows" } });
    expect(r.statusCode).toBe(201);
    const ch = getDb().prepare("SELECT * FROM notification_channels WHERE type = 'browser'").all() as Row[];
    expect(ch).toHaveLength(1);
    // subscribing again (same endpoint) doesn't duplicate anything
    await app.inject({ method: "POST", url: "/api/push/subscribe", payload: { subscription: sub } });
    expect((await app.inject({ url: "/api/push/subscriptions" })).json()).toHaveLength(1);

    const t = await app.inject({ method: "POST", url: "/api/push/test" });
    expect(t.json()).toEqual({ sent: 1, removed: 0 });
    expect(sent[0].opts.vapidDetails.privateKey).toBe("PRIVATE_KEY");
    expect(sent[0].body.url).toBe("/notifications");
  });

  it("channel sends event payloads linking to the product on the store", async () => {
    await getChannelType("browser").send({}, [{ ...testEvent(), productId: 7, url: "https://shop.test/products/x", image: "https://img.test/x.jpg" }]);
    expect(sent[0].body).toMatchObject({ url: "https://shop.test/products/x", image: "https://img.test/x.jpg" });
    expect(sent[0].body.body).toContain("$49.99 → $39.99");
  });

  it("removes expired subscriptions and reports it", async () => {
    failWith = 410;
    const t = await app.inject({ method: "POST", url: "/api/push/test" });
    expect(t.statusCode).toBe(400);
    expect(t.json().error).toMatch(/expired/);
    expect((await app.inject({ url: "/api/push/subscriptions" })).json()).toHaveLength(0);
  });
});
