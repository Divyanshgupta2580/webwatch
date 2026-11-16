/**
 * Versioned schema migrations. NEVER edit a migration that has shipped —
 * always append a new one. Each runs once inside a transaction.
 */
export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const migrations: Migration[] = [
  {
    version: 1,
    name: "initial schema",
    sql: `
CREATE TABLE sites (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  name             TEXT NOT NULL,
  url              TEXT NOT NULL,
  adapter          TEXT NOT NULL,
  config           TEXT NOT NULL DEFAULT '{}',
  interval_minutes INTEGER NOT NULL DEFAULT 60,
  enabled          INTEGER NOT NULL DEFAULT 1,
  baseline_done    INTEGER NOT NULL DEFAULT 0,
  last_checked_at  TEXT,
  next_check_at    TEXT,
  last_status      TEXT,              -- 'ok' | 'error'
  last_error       TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE products (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id        INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  external_id    TEXT NOT NULL,
  title          TEXT NOT NULL,
  url            TEXT,
  image          TEXT,
  currency       TEXT,
  price          REAL,
  compare_at_price REAL,
  available      INTEGER,            -- 1/0/NULL(unknown)
  quantity       INTEGER,            -- NULL when the store does not expose it
  variants       TEXT,               -- JSON array
  first_seen_at  TEXT NOT NULL,
  last_seen_at   TEXT NOT NULL,
  removed_at     TEXT,
  missing_count  INTEGER NOT NULL DEFAULT 0,
  UNIQUE (site_id, external_id)
);
CREATE INDEX idx_products_site ON products(site_id);

CREATE TABLE product_states (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  at          TEXT NOT NULL,
  price       REAL,
  available   INTEGER,
  quantity    INTEGER
);
CREATE INDEX idx_states_product ON product_states(product_id, at);

CREATE TABLE change_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id     INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  product_id  INTEGER REFERENCES products(id) ON DELETE CASCADE,
  type        TEXT NOT NULL,
  title       TEXT NOT NULL,
  old_value   TEXT,
  new_value   TEXT,
  details     TEXT,                  -- JSON (diff, variant info, etc.)
  snapshot    TEXT,                  -- relative path under data/snapshots
  seen        INTEGER NOT NULL DEFAULT 0,
  at          TEXT NOT NULL
);
CREATE INDEX idx_events_site ON change_events(site_id, at);
CREATE INDEX idx_events_at ON change_events(at);

CREATE TABLE page_states (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id   INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  at        TEXT NOT NULL,
  hash      TEXT NOT NULL,
  text      TEXT NOT NULL
);
CREATE INDEX idx_page_states_site ON page_states(site_id, at);

CREATE TABLE check_runs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  site_id      INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
  started_at   TEXT NOT NULL,
  finished_at  TEXT,
  status       TEXT,                 -- 'ok' | 'error'
  error        TEXT,
  item_count   INTEGER,
  change_count INTEGER
);
CREATE INDEX idx_runs_site ON check_runs(site_id, started_at);

CREATE TABLE notification_channels (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  type       TEXT NOT NULL,           -- discord | ntfy | email | telegram | twilio | desktop | webhook
  config     TEXT NOT NULL DEFAULT '{}',
  enabled    INTEGER NOT NULL DEFAULT 1,
  last_sent_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE notification_rules (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  channel_id      INTEGER NOT NULL REFERENCES notification_channels(id) ON DELETE CASCADE,
  site_id         INTEGER REFERENCES sites(id) ON DELETE CASCADE,  -- NULL = all sites
  event_types     TEXT,               -- JSON array, NULL = all types
  min_change_pct  REAL,               -- price events only
  keywords        TEXT                -- comma-separated, match title (any)
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`,
  },
  {
    version: 2,
    name: "browser push subscriptions",
    sql: `
CREATE TABLE push_subscriptions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  endpoint    TEXT NOT NULL UNIQUE,
  keys        TEXT NOT NULL,          -- JSON {p256dh, auth}
  label       TEXT,
  user_agent  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_ok_at  TEXT
);
`,
  },
  {
    version: 3,
    name: "per-variant tracking",
    sql: `
CREATE TABLE variants (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id       INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  external_id      TEXT NOT NULL,
  title            TEXT NOT NULL,
  sku              TEXT,
  price            REAL,
  compare_at_price REAL,
  available        INTEGER,
  quantity         INTEGER,
  first_seen_at    TEXT NOT NULL,
  last_seen_at     TEXT NOT NULL,
  removed_at       TEXT,
  missing_count    INTEGER NOT NULL DEFAULT 0,
  UNIQUE (product_id, external_id)
);
CREATE INDEX idx_variants_product ON variants(product_id);

CREATE TABLE variant_states (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  variant_id  INTEGER NOT NULL REFERENCES variants(id) ON DELETE CASCADE,
  at          TEXT NOT NULL,
  price       REAL,
  available   INTEGER,
  quantity    INTEGER
);
CREATE INDEX idx_variant_states ON variant_states(variant_id, at);
`,
  },
  {
    version: 4,
    name: "choose which products to watch",
    sql: `
ALTER TABLE products ADD COLUMN watched INTEGER NOT NULL DEFAULT 1;
ALTER TABLE products ADD COLUMN product_type TEXT;
ALTER TABLE products ADD COLUMN tags TEXT;
ALTER TABLE sites ADD COLUMN auto_watch_new INTEGER NOT NULL DEFAULT 1;
CREATE INDEX idx_products_site_watch ON products(site_id, removed_at, watched);
`,
  },
  {
    version: 5,
    name: "many sites: tags, backoff, digests",
    sql: `
ALTER TABLE sites ADD COLUMN tags TEXT NOT NULL DEFAULT '';          -- comma-separated
ALTER TABLE sites ADD COLUMN error_count INTEGER NOT NULL DEFAULT 0;  -- consecutive failed checks (for backoff)
ALTER TABLE notification_rules ADD COLUMN tag TEXT;                  -- only sites with this tag
ALTER TABLE notification_channels ADD COLUMN digest_minutes INTEGER NOT NULL DEFAULT 0;  -- 0 = send instantly

CREATE TABLE notification_queue (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  channel_id  INTEGER NOT NULL REFERENCES notification_channels(id) ON DELETE CASCADE,
  event_id    INTEGER NOT NULL REFERENCES change_events(id) ON DELETE CASCADE,
  queued_at   TEXT NOT NULL
);
CREATE INDEX idx_queue_channel ON notification_queue(channel_id, queued_at);

CREATE INDEX idx_events_product ON change_events(product_id);
CREATE INDEX idx_events_seen ON change_events(seen, site_id);
CREATE INDEX idx_sites_due ON sites(enabled, next_check_at);
`,
  },
  {
    version: 6,
    name: "track chosen store categories",
    sql: `
ALTER TABLE sites ADD COLUMN scanned_scope TEXT;          -- what the last successful check covered (URL + categories)
ALTER TABLE products ADD COLUMN out_of_scope_at TEXT;     -- set (with removed_at) when a category change left the product out
`,
  },
];
