import { CircleAlert, CircleCheck, LoaderCircle, Pause } from "lucide-react";
import type { Site } from "../lib/api";
import { timeAgo } from "../lib/format";

export function SiteStatus({ site }: { site: Site }) {
  if (site.running)
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-new">
        <LoaderCircle size={15} className="animate-spin motion-reduce:animate-none" /> Checking now
      </span>
    );
  if (!site.enabled)
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-muted">
        <Pause size={15} /> Paused
      </span>
    );
  if (site.last_status === "error")
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-rise" title={site.last_error ?? ""}>
        <CircleAlert size={15} /> Check failed {timeAgo(site.last_checked_at)}
      </span>
    );
  if (!site.last_checked_at) return <span className="text-sm text-muted">Waiting for first check</span>;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted">
      <CircleCheck size={15} className="text-drop" /> Checked {timeAgo(site.last_checked_at)}
    </span>
  );
}

export function Stock({ available, quantity }: { available: boolean | null; quantity?: number | null }) {
  if (available == null) return <span className="text-sm text-muted">Unknown</span>;
  return (
    <span className={`text-sm font-medium ${available ? "text-stock" : "text-sold"}`}>
      {available ? "In stock" : "Sold out"}
      {quantity != null && <span className="num font-normal text-muted"> ({quantity} left)</span>}
    </span>
  );
}

export function Thumb({ src, className = "h-12 w-12" }: { src?: string | null; className?: string }) {
  return (
    <div className={`${className} shrink-0 overflow-hidden rounded-lg border border-line bg-sunken`}>
      {src && <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />}
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <div role="alert" className="rounded-lg border border-rise/40 bg-rise/10 px-4 py-3 text-sm text-rise">
      {error instanceof Error ? error.message : String(error)}
    </div>
  );
}

export function Loading() {
  return (
    <div className="flex items-center gap-2 py-16 text-muted">
      <LoaderCircle size={18} className="animate-spin motion-reduce:animate-none" /> Loading…
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-10 rounded-full transition-colors ${checked ? "bg-ink" : "bg-line"}`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-surface shadow transition-all ${checked ? "left-[1.1rem]" : "left-0.5"}`} />
      </button>
      {label}
    </label>
  );
}
