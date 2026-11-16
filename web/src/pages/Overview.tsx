import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { api, ChangeEvent, Site, Stats } from "../lib/api";
import { PageHeader } from "../components/Layout";
import { EventList } from "../components/EventItem";
import { Loading, SiteStatus } from "../components/bits";
import { EVENT_LABEL } from "../lib/format";

export function Overview() {
  const qc = useQueryClient();
  const stats = useQuery({ queryKey: ["stats"], queryFn: () => api.get<Stats>("/api/stats"), refetchInterval: 30_000 });
  const sites = useQuery({ queryKey: ["sites"], queryFn: () => api.get<Site[]>("/api/sites"), refetchInterval: 15_000 });
  const events = useQuery({ queryKey: ["events", "recent"], queryFn: () => api.get<ChangeEvent[]>("/api/events?limit=30"), refetchInterval: 30_000 });
  const markSeen = useMutation({
    mutationFn: () => api.post("/api/events/mark-seen", { all: true }),
    onSuccess: () => qc.invalidateQueries(),
  });

  if (sites.isLoading) return <Loading />;
  const s = stats.data;

  if (!sites.data?.length) {
    return (
      <div className="max-w-xl py-10">
        <h1 className="text-4xl font-extrabold tracking-tight" style={{ fontStretch: "115%" }}>
          Nothing to watch yet
        </h1>
        <p className="mt-3 text-lg text-muted">
          Paste the address of a store you follow. WebWatch figures out how to read it, records every product, and tells you when something is
          added, removed, restocked or repriced.
        </p>
        <Link to="/sites/new" className="btn btn-primary mt-6 px-5 py-2.5 text-base">
          <Plus size={18} /> Add your first site
        </Link>
      </div>
    );
  }

  const busiest = Object.entries(s?.byType ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 3);
  // With many sites, show the ones that need attention: failing first, then unseen changes, then most recent.
  const panelSites = [...sites.data]
    .sort(
      (a, b) =>
        Number(b.enabled && b.last_status === "error") - Number(a.enabled && a.last_status === "error") ||
        (b.unseen_count ?? 0) - (a.unseen_count ?? 0) ||
        (b.last_change_at ?? "").localeCompare(a.last_change_at ?? ""),
    )
    .slice(0, 8);

  return (
    <>
      <PageHeader
        title="What changed"
        sub={
          s && (
            <>
              <span className="num font-semibold text-ink">{s.changes24h}</span> {s.changes24h === 1 ? "change" : "changes"} in the last 24 hours,
              watching <span className="num font-semibold text-ink">{s.products.toLocaleString()}</span> products on {s.sites}{" "}
              {s.sites === 1 ? "site" : "sites"}.
            </>
          )
        }
        actions={
          !!s?.unseen && (
            <button className="btn" onClick={() => markSeen.mutate()} disabled={markSeen.isPending}>
              Mark {s.unseen} as seen
            </button>
          )
        }
      />
      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <section className="panel px-5" aria-label="Recent changes">
          {events.isLoading ? (
            <Loading />
          ) : (
            <EventList
              events={events.data ?? []}
              empty="No changes so far. The first check of each site records a baseline; changes appear from the next check on."
            />
          )}
          {!!events.data?.length && (
            <div className="border-t border-line py-3 text-center">
              <Link to="/changes" className="text-sm font-medium text-muted hover:text-ink">
                See all changes
              </Link>
            </div>
          )}
        </section>

        <aside className="space-y-6">
          <section className="panel p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold">Sites</h2>
              <Link to="/sites/new" className="text-sm font-medium text-muted hover:text-ink">
                Add site
              </Link>
            </div>
            <ul className="space-y-3">
              {panelSites.map((site) => (
                <li key={site.id}>
                  <Link to={`/sites/${site.id}`} className="flex items-baseline justify-between gap-2 font-medium hover:underline">
                    <span className="truncate">{site.name}</span>
                    {!!site.unseen_count && <span className="num rounded-full bg-tag px-2 text-xs font-bold text-tag-ink">{site.unseen_count}</span>}
                  </Link>
                  <SiteStatus site={site} />
                </li>
              ))}
            </ul>
            {sites.data.length > panelSites.length && (
              <Link to="/sites" className="mt-3 block text-sm font-medium text-muted hover:text-ink">
                View all {sites.data.length} sites
              </Link>
            )}
          </section>

          {s && (
            <section className="panel p-5 text-sm">
              <h2 className="mb-3 font-bold">This week</h2>
              <dl className="space-y-1.5">
                <div className="flex justify-between">
                  <dt className="text-muted">In stock right now</dt>
                  <dd className="num font-semibold">
                    {s.inStock.toLocaleString()} of {s.products.toLocaleString()}
                  </dd>
                </div>
                {busiest.map(([type, n]) => (
                  <div key={type} className="flex justify-between">
                    <dt className="text-muted">{EVENT_LABEL[type as keyof typeof EVENT_LABEL]}</dt>
                    <dd className="num font-semibold">{n}</dd>
                  </div>
                ))}
                {s.sitesWithErrors > 0 && (
                  <div className="flex justify-between text-rise">
                    <dt>Sites with failing checks</dt>
                    <dd className="num font-semibold">{s.sitesWithErrors}</dd>
                  </div>
                )}
              </dl>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
