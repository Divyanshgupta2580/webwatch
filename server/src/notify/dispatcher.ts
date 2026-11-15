import { getDb, nowIso, parseJson, Row } from "../db/index.js";
import { getChannelType } from "./channels.js";
import type { NotifyEvent } from "./format.js";
import { log } from "../log.js";

interface Rule {
  site_id: number | null;
  event_types: string[] | null;
  min_change_pct: number | null;
  keywords: string[];
}

export function loadEvents(ids: number[]): NotifyEvent[] {
  if (!ids.length) return [];
  const rows = getDb()
    .prepare(
      `SELECT e.*, s.name AS site_name, p.currency, p.url AS product_url, p.image AS product_image
       FROM change_events e JOIN sites s ON s.id = e.site_id LEFT JOIN products p ON p.id = e.product_id
       WHERE e.id IN (${ids.map(() => "?").join(",")}) ORDER BY e.id`,
    )
    .all(...ids) as Row[];
  return rows.map(toNotifyEvent);
}

export function toNotifyEvent(r: Row): NotifyEvent {
  const details = parseJson<Record<string, any>>(r.details, {});
  return {
    id: r.id,
    type: r.type,
    title: r.title,
    siteId: r.site_id,
    siteName: r.site_name,
    productId: r.product_id,
    oldValue: r.old_value,
    newValue: r.new_value,
    currency: r.currency ?? null,
    url: r.product_url ?? details.url ?? null,
    image: r.product_image ?? details.image ?? null,
    details,
    at: r.at,
  };
}

export function ruleMatches(rule: Rule, e: NotifyEvent): boolean {
  if (rule.site_id != null && rule.site_id !== e.siteId) return false;
  if (rule.event_types?.length && !rule.event_types.includes(e.type)) return false;
  if (rule.min_change_pct != null && (e.type === "PRICE_DROP" || e.type === "PRICE_INCREASE")) {
    if (Math.abs(Number(e.details?.pct ?? 0)) < rule.min_change_pct) return false;
  }
  if (rule.keywords.length) {
    const t = e.title.toLowerCase();
    if (!rule.keywords.some((k) => t.includes(k))) return false;
  }
  return true;
}

function loadRules(channelId: number): Rule[] {
  return (getDb().prepare("SELECT * FROM notification_rules WHERE channel_id = ?").all(channelId) as Row[]).map((r) => ({
    site_id: r.site_id,
    event_types: parseJson<string[] | null>(r.event_types, null),
    min_change_pct: r.min_change_pct,
    keywords: String(r.keywords ?? "")
      .split(",")
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean),
  }));
}

/** Send events to every enabled channel whose rules match (a channel without rules gets everything). */
export async function dispatch(eventIds: number[]) {
  const events = loadEvents(eventIds);
  if (!events.length) return;
  const db = getDb();
  const channels = db.prepare("SELECT * FROM notification_channels WHERE enabled = 1").all() as Row[];
  await Promise.all(
    channels.map(async (ch) => {
      const rules = loadRules(ch.id);
      const matched = rules.length ? events.filter((e) => rules.some((r) => ruleMatches(r, e))) : events;
      if (!matched.length) return;
      try {
        await getChannelType(ch.type).send(parseJson(ch.config, {}), matched);
        db.prepare("UPDATE notification_channels SET last_sent_at = ?, last_error = NULL WHERE id = ?").run(nowIso(), ch.id);
      } catch (e: any) {
        log.warn(`Notification via "${ch.name}" failed: ${e?.message ?? e}`);
        db.prepare("UPDATE notification_channels SET last_error = ? WHERE id = ?").run(String(e?.message ?? e), ch.id);
      }
    }),
  );
}

/** Sample event for the "Send test" button. */
export function testEvent(): NotifyEvent {
  return {
    id: 0,
    type: "PRICE_DROP",
    title: "Test product — WebWatch is connected 🎉",
    siteId: 0,
    siteName: "WebWatch test",
    productId: null,
    oldValue: "49.99",
    newValue: "39.99",
    currency: "USD",
    url: null,
    image: null,
    details: { pct: -20 },
    at: nowIso(),
  };
}
