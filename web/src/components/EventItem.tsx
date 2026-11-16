import { Link } from "react-router";
import { Camera, ExternalLink } from "lucide-react";
import type { ChangeEvent } from "../lib/api";
import { EVENT_COLOR, EVENT_LABEL, money, timeAgo, variantList, variantNames } from "../lib/format";

/** The right-hand "what is it now" part of a change — the sale tag is the visual anchor. */
function Outcome({ e }: { e: ChangeEvent }) {
  const old = <s className="num text-sm text-muted">{money(e.oldValue, e.currency)}</s>;
  const vs = e.details?.variants as { old?: number; new?: number }[] | undefined;
  const mixed = !!vs && vs.length > 1 && !vs.every((v) => v.old === vs[0].old && v.new === vs[0].new);
  if ((e.type === "PRICE_DROP" || e.type === "PRICE_INCREASE") && mixed) {
    // Different options moved by different amounts: show the new low price and the biggest move.
    return (
      <div className="flex items-center gap-2">
        <span className="text-sm text-muted">from</span>
        <span className="price-tag">{money(e.newValue, e.currency)}</span>
        <span className={`num text-sm font-semibold ${e.type === "PRICE_DROP" ? "text-drop" : "text-rise"}`}>
          {e.type === "PRICE_DROP" ? "up to " : "up to +"}
          {e.details.pct}%
        </span>
      </div>
    );
  }
  switch (e.type) {
    case "PRICE_DROP":
    case "PRICE_INCREASE":
      return (
        <div className="flex items-center gap-2">
          {old}
          <span className="price-tag">{money(e.newValue, e.currency)}</span>
          {e.details?.pct != null && (
            <span className={`num text-sm font-semibold ${e.type === "PRICE_DROP" ? "text-drop" : "text-rise"}`}>
              {e.details.pct > 0 ? "+" : ""}
              {e.details.pct}%
            </span>
          )}
        </div>
      );
    case "NEW":
    case "RELISTED":
      return e.newValue ? <span className="price-tag">{money(e.newValue, e.currency)}</span> : null;
    case "REMOVED":
      return e.oldValue ? old : null;
    case "QTY_CHANGE":
      if (e.details?.variants) {
        const d = Number(e.details.delta ?? 0);
        return <span className="num text-sm font-semibold">{d > 0 ? `+${d}` : d} in stock</span>;
      }
      return (
        <span className="num text-sm">
          <s className="text-muted">{e.oldValue}</s> <strong>{e.newValue}</strong> left
        </span>
      );
    case "OUT_OF_STOCK":
      return e.details?.all ? <span className="text-sm font-medium text-sold">All options</span> : null;
    case "VARIANT_ADDED":
      return e.newValue ? <span className="price-tag">{money(e.newValue, e.currency)}</span> : null;
    case "PAGE_CHANGED":
      return (
        <span className="num text-sm">
          <span className="text-drop">+{e.details?.added ?? 0}</span> <span className="text-rise">−{e.details?.removed ?? 0}</span> lines
        </span>
      );
    default:
      return null;
  }
}

export function EventItem({ e, showSite = true }: { e: ChangeEvent; showSite?: boolean }) {
  const to = e.productId ? `/products/${e.productId}` : e.type === "PAGE_CHANGED" ? `/changes/${e.id}` : `/sites/${e.siteId}`;
  return (
    <li className={`flex items-center gap-4 py-3.5 ${e.seen ? "" : "feed-fresh"}`}>
      <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-line bg-sunken">
        {e.image ? (
          <img src={e.image} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : e.snapshot ? (
          <img src={`/snapshots/${e.snapshot}`} alt="" loading="lazy" className="h-full w-full object-cover object-top" />
        ) : null}
        {!e.seen && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-tag ring-2 ring-surface" title="Unseen" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className={`font-semibold ${EVENT_COLOR[e.type]}`}>{EVENT_LABEL[e.type]}</span>
          {showSite && <span className="truncate text-muted">{e.siteName}</span>}
        </div>
        <Link to={to} className="block truncate font-medium hover:underline">
          {e.title}
        </Link>
        {variantNames(e.details).length > 0 && (
          <div className="truncate text-sm text-muted" title={variantNames(e.details).join(", ")}>
            {variantList(e.details, 4)}
          </div>
        )}
        <div className="mt-0.5 flex items-center gap-3 text-xs text-muted">
          <time dateTime={e.at} title={new Date(e.at).toLocaleString()}>
            {timeAgo(e.at)}
          </time>
          {e.snapshot && (
            <Link to={`/changes/${e.id}`} className="inline-flex items-center gap-1 hover:text-ink">
              <Camera size={12} /> Snapshot
            </Link>
          )}
          {e.url && (
            <a href={e.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-ink">
              <ExternalLink size={12} /> Store page
            </a>
          )}
        </div>
      </div>
      <div className="shrink-0 text-right">
        <Outcome e={e} />
      </div>
    </li>
  );
}

export function EventList({ events, showSite = true, empty }: { events: ChangeEvent[]; showSite?: boolean; empty?: React.ReactNode }) {
  if (!events.length) return <div className="py-10 text-center text-muted">{empty ?? "No changes yet."}</div>;
  return (
    <ul className="divide-y divide-line">
      {events.map((e) => (
        <EventItem key={e.id} e={e} showSite={showSite} />
      ))}
    </ul>
  );
}
