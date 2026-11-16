/**
 * Browser notifications via the standard Web Push protocol.
 * The browser's own push service delivers them (free, no account), even when the WebWatch tab is closed.
 */
import { generateVAPIDKeys, sendNotification } from "web-push";
import { getDb, nowIso, Row } from "../db/index.js";
import { log } from "../log.js";

export interface PushPayload {
  title: string;
  body: string;
  /** Dashboard path or absolute URL opened on click. */
  url?: string;
  image?: string | null;
  tag?: string;
}

interface Vapid {
  publicKey: string;
  privateKey: string;
}

// Push services require a contact in VAPID; a reserved example address keeps users' details private.
const SUBJECT = "mailto:webwatch@example.com";
let cached: Vapid | null = null;

/** VAPID keys are generated once and kept in the settings table (never sent to the browser except the public key). */
export function getVapid(): Vapid {
  if (cached) return cached;
  const db = getDb();
  const row = db.prepare("SELECT value FROM settings WHERE key = 'vapid'").get() as Row | undefined;
  if (row) cached = JSON.parse(row.value);
  else {
    cached = generateVAPIDKeys();
    db.prepare("INSERT INTO settings (key, value) VALUES ('vapid', ?)").run(JSON.stringify(cached));
  }
  return cached!;
}

/** For tests: forget cached keys when the database changes. */
export function resetVapidCache() {
  cached = null;
}

export interface SubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export function saveSubscription(sub: SubscriptionInput, label?: string, userAgent?: string): number {
  if (!sub?.endpoint || !/^https?:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) {
    throw new Error("Invalid push subscription");
  }
  const db = getDb();
  db.prepare(
    `INSERT INTO push_subscriptions (endpoint, keys, label, user_agent) VALUES (?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET keys = excluded.keys, label = excluded.label, user_agent = excluded.user_agent`,
  ).run(sub.endpoint, JSON.stringify(sub.keys), label ?? null, userAgent ?? null);
  // Make sure there's a "Browser" channel so these devices actually receive alerts (and can have rules).
  const has = db.prepare("SELECT id FROM notification_channels WHERE type = 'browser'").get();
  if (!has) db.prepare("INSERT INTO notification_channels (name, type, config) VALUES ('Browser notifications', 'browser', '{}')").run();
  return (db.prepare("SELECT id FROM push_subscriptions WHERE endpoint = ?").get(sub.endpoint) as Row).id;
}

export function listSubscriptions() {
  return (getDb().prepare("SELECT id, endpoint, label, user_agent, created_at, last_ok_at FROM push_subscriptions ORDER BY id").all() as Row[]);
}

export function deleteSubscription(id: number) {
  getDb().prepare("DELETE FROM push_subscriptions WHERE id = ?").run(id);
}

/** Send to every subscribed browser. Expired subscriptions (404/410) are removed. */
export async function sendPush(payload: PushPayload): Promise<{ sent: number; removed: number }> {
  const db = getDb();
  const subs = db.prepare("SELECT * FROM push_subscriptions").all() as Row[];
  if (!subs.length) throw new Error("No browsers are signed up yet. Open the Notifications page in a browser and turn on browser notifications.");
  const v = getVapid();
  const body = JSON.stringify(payload);
  let sent = 0;
  let removed = 0;
  const errors: string[] = [];
  await Promise.all(
    subs.map(async (s) => {
      try {
        await sendNotification({ endpoint: s.endpoint, keys: JSON.parse(s.keys) }, body, {
          vapidDetails: { subject: SUBJECT, publicKey: v.publicKey, privateKey: v.privateKey },
          TTL: 24 * 3600,
          urgency: "normal",
          timeout: 15_000,
        });
        sent++;
        db.prepare("UPDATE push_subscriptions SET last_ok_at = ? WHERE id = ?").run(nowIso(), s.id);
      } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) {
          deleteSubscription(s.id);
          removed++;
          log.info(`Removed expired browser subscription #${s.id}`);
        } else {
          errors.push(`${s.label ?? `device #${s.id}`}: ${e?.statusCode ? `HTTP ${e.statusCode}` : e?.message ?? e}`);
        }
      }
    }),
  );
  if (!sent && errors.length) throw new Error(`Browser push failed: ${errors.join("; ")}`);
  if (!sent && removed) throw new Error("All signed-up browsers had expired. Turn browser notifications on again.");
  return { sent, removed };
}
