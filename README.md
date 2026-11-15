# WebWatch

A free, open-source, self-hosted monitor for online stores and web pages. Add the stores you follow and WebWatch tells you when they:

- **add new products** (with image and price)
- **remove products** (confirmed over two checks, so a hiccup doesn't cause a false alarm)
- **change prices**, and keeps a full **price history** chart for every product
- **sell out or restock**, including individual sizes or colors
- **change stock quantity**, on stores that publish it
- **change any page's text**, with a before/after diff and optional screenshots

Notifications can go to **desktop pop-ups, phone push (ntfy), Discord, email, Telegram, SMS** (carrier email gateway, free; or Twilio, paid) or any **webhook**. Rules let you narrow each destination by site, change type, minimum % price move, or keywords in the product title.

No AI and no paid services. Everything runs on your own machine, and your data stays there.

## How it reads stores

| Reader | Works with | What you get |
| --- | --- | --- |
| **Shopify** | Any Shopify store (auto-detected) | Every product, variants, price, availability, sometimes quantity |
| **WooCommerce** | WordPress + WooCommerce stores (auto-detected) | Products, price, stock status, low-stock counts |
| **Structured data** | Most other stores (schema.org data embedded for Google) | Product pages found from a category page or the sitemap |
| **Custom selectors** | Anything else | You point at the product card, title, price and stock elements |
| **Page watch** | Any page | Text diff of the whole page or one element, plus screenshots |

> Exact stock quantities only appear when a store publishes them. Many stores only say "in stock" or "sold out".

## Quick start (Windows, macOS, Linux)

Requires **Node.js 22.13 or newer** ([nodejs.org](https://nodejs.org)).

```bash
npm install
npm run build
npm start            # open http://localhost:8000
```

On Windows you can just double-click **`start-webwatch.bat`**.

Optional: install the headless browser for JavaScript-heavy sites and screenshots:

```bash
npm run install-browser
```

### Run it 24/7

WebWatch only checks while it's running. To keep it going around the clock, run it on something that's always on (an always-on PC, a Raspberry Pi 4/5, or a NAS) with Docker:

```bash
docker compose up -d --build     # dashboard on http://<that-machine>:8000
```

Data lives in `./data` (SQLite database and snapshots). Back it up by copying that folder, or use **Settings → Export settings**.

To start it automatically with Windows instead, put a shortcut to `start-webwatch.bat` in `shell:startup` (press Win+R and type `shell:startup`).

> **Security:** WebWatch listens only on `localhost` unless you set `WEBWATCH_HOST=0.0.0.0` (Docker does this). If other people can reach it, set `WEBWATCH_PASSWORD`.

## Configuration

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `WEBWATCH_PORT` | `8000` | HTTP port |
| `WEBWATCH_HOST` | `127.0.0.1` | Bind address (`0.0.0.0` to allow other devices) |
| `WEBWATCH_DATA_DIR` | `./data` | Database and snapshots folder |
| `WEBWATCH_PASSWORD` | *(none)* | Turns on a password prompt for the dashboard |

Everything else (intervals, politeness delay, robots.txt, retention, screenshots) is in the dashboard under **Settings**.

## Being a good citizen

WebWatch follows `robots.txt` by default, spaces out requests to the same store, retries politely when rate-limited, and won't check a site more often than every 5 minutes. Respect each site's terms of service.

## Development

```bash
npm run dev          # API on :8000 + dashboard with hot reload on :5173
npm test             # adapter, diff-engine and end-to-end tests
npm run check -w server -- https://some-store.com   # try a reader from the command line
```

Project layout:

```
server/src/
  adapters/    one file per store reader (add new ones in adapters/index.ts)
  diff/        product and text change detection
  engine/      checker (scan → diff → save → notify) and scheduler
  notify/      notification channels and rule matching
  db/          SQLite schema and versioned migrations
  api/         REST API used by the dashboard
web/src/       React dashboard
```

**Upgrades:** database changes go in `server/src/db/migrations.ts` as new numbered migrations. They run automatically on start, so existing users keep their data.

## License

MIT
