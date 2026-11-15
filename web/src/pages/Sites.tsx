import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { api, Site } from "../lib/api";
import { PageHeader } from "../components/Layout";
import { Loading, SiteStatus } from "../components/bits";
import { ADAPTER_LABEL, hostOf, interval, timeAgo } from "../lib/format";

export function Sites() {
  const { data, isLoading } = useQuery({ queryKey: ["sites"], queryFn: () => api.get<Site[]>("/api/sites"), refetchInterval: 15_000 });
  return (
    <>
      <PageHeader
        title="Sites"
        sub="Every store and page WebWatch is checking for you."
        actions={
          <Link to="/sites/new" className="btn btn-primary">
            <Plus size={16} /> Add site
          </Link>
        }
      />
      {isLoading ? (
        <Loading />
      ) : !data?.length ? (
        <p className="text-muted">
          No sites yet.{" "}
          <Link to="/sites/new" className="font-medium text-ink underline">
            Add one
          </Link>{" "}
          to start tracking.
        </p>
      ) : (
        <div className="panel divide-y divide-line">
          {data.map((s) => (
            <Link key={s.id} to={`/sites/${s.id}`} className="grid gap-x-6 gap-y-1 px-5 py-4 hover:bg-sunken/60 sm:grid-cols-[1fr_auto_auto]">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-lg font-semibold">{s.name}</span>
                  {!!s.unseen_count && <span className="num rounded-full bg-tag px-2 text-xs font-bold text-tag-ink">{s.unseen_count} new</span>}
                </div>
                <div className="truncate text-sm text-muted">
                  {hostOf(s.url)}, {ADAPTER_LABEL[s.adapter] ?? s.adapter}, {interval(s.interval_minutes)}
                </div>
              </div>
              <div className="text-sm sm:text-right">
                {s.adapter === "page" ? (
                  <span className="text-muted">Page text</span>
                ) : (
                  <>
                    <div className="num font-semibold">{(s.product_count ?? 0).toLocaleString()} products</div>
                    <div className="num text-muted">{(s.in_stock_count ?? 0).toLocaleString()} in stock</div>
                  </>
                )}
              </div>
              <div className="sm:w-56 sm:text-right">
                <SiteStatus site={s} />
                <div className="text-xs text-muted">Last change {timeAgo(s.last_change_at)}</div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
