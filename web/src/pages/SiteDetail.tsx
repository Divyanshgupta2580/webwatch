import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { InfiniteData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Eye, EyeOff, ListChecks, Pause, Play, RefreshCw, Trash2 } from "lucide-react";
import { api, ChangeEvent, ProductPage, SiteDetail as SiteDetailT, SystemInfo } from "../lib/api";
import { PageHeader } from "../components/Layout";
import { EventList } from "../components/EventItem";
import { ConfigForm } from "../components/ConfigForm";
import { TrackingScope } from "../components/CategoryScope";
import { ErrorNote, Loading, SiteStatus, Stock, Thumb } from "../components/bits";
import { ADAPTER_LABEL, dateTime, hostOf, interval, money, priceRange, timeAgo } from "../lib/format";
import { INTERVALS } from "./AddSite";

type Tab = "products" | "changes" | "history" | "settings";

const FILTERS = [
  ["active", "All"],
  ["new", "New this week"],
  ["in_stock", "In stock"],
  ["out_of_stock", "Sold out"],
  ["removed", "Removed"],
] as const;

const SHOW_KEY = "webwatch.products.show";

/** "watched" or "all", remembered across sites and visits (browser storage may be unavailable). */
function useShowPreference(): ["watched" | "all", (v: "watched" | "all") => void] {
  const [show, setShow] = useState<"watched" | "all">(() => {
    try {
      return localStorage.getItem(SHOW_KEY) === "all" ? "all" : "watched";
    } catch {
      return "watched";
    }
  });
  const save = (v: "watched" | "all") => {
    setShow(v);
    try {
      localStorage.setItem(SHOW_KEY, v);
    } catch {
      /* not saved; fine */
    }
  };
  return [show, save];
}

function Products({ site, siteId, counts }: { site: SiteDetailT; siteId: number; counts: SiteDetailT["counts"] }) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState("active");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("title");
  const [showPref, setShow] = useShowPreference();
  const watchedCount = Number(counts.watched ?? 0);
  const totalCount = Number(counts.total ?? 0);
  // Nothing hidden to choose between when every product (or none) is watched; removed products ignore watching.
  const canHide = watchedCount > 0 && watchedCount < totalCount && filter !== "removed";
  const show = canHide ? showPref : "all";
  const key = ["products", siteId, filter, q, sort, show];
  const list = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) =>
      api.get<ProductPage>(
        `/api/sites/${siteId}/products?filter=${filter}&sort=${sort}&q=${encodeURIComponent(q)}${show === "watched" ? "&watched=1" : ""}&limit=100&offset=${pageParam}`,
      ),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (all.length * 100 < last.total ? all.length * 100 : undefined),
  });
  const watch = useMutation({
    mutationFn: ({ id, watched }: { id: number; watched: boolean }) => api.post(`/api/sites/${siteId}/products/watch`, { ids: [id], watched }),
    onMutate: ({ id, watched }) =>
      qc.setQueryData<InfiniteData<ProductPage>>(key, (d) =>
        d && { ...d, pages: d.pages.map((p) => ({ ...p, items: p.items.map((it) => (it.id === id ? { ...it, watched } : it)) })) },
      ),
    onSettled: () => qc.invalidateQueries({ queryKey: ["site", siteId] }),
  });
  const data = list.data?.pages.flatMap((p) => p.items);
  const total = list.data?.pages[0]?.total ?? 0;
  const isLoading = list.isLoading;
  return (
    <>
      <TrackingScope site={site} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-sunken px-4 py-3">
        <span>
          Watching <strong className="num">{watchedCount.toLocaleString()}</strong> of{" "}
          <span className="num">{totalCount.toLocaleString()}</span> products for price and stock changes. New products always
          alert you.
        </span>
        <Link to={`/sites/${siteId}/choose`} className="btn">
          <ListChecks size={15} /> Choose products
        </Link>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {canHide && (
          <div className="flex gap-1 rounded-lg border border-line p-1" role="group" aria-label="Which products to list">
            {(
              [
                ["watched", `Watched (${watchedCount.toLocaleString()})`],
                ["all", `All products (${totalCount.toLocaleString()})`],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                onClick={() => setShow(v)}
                aria-pressed={show === v}
                className={`rounded-md px-3 py-1 text-sm font-medium ${show === v ? "bg-ink text-paper" : "text-muted hover:text-ink"}`}
              >
                {l}
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-1 rounded-lg bg-sunken p-1" role="group" aria-label="Filter products">
          {FILTERS.map(([v, l]) => (
            <button
              key={v}
              onClick={() => setFilter(v)}
              aria-pressed={filter === v}
              className={`rounded-md px-3 py-1 text-sm font-medium ${filter === v ? "bg-surface shadow-sm" : "text-muted hover:text-ink"}`}
            >
              {l}
            </button>
          ))}
        </div>
        <input className="input max-w-56" placeholder="Search products" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search products" />
        <select className="input w-auto" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort products">
          <option value="title">Name</option>
          <option value="price">Price, low to high</option>
          <option value="price_desc">Price, high to low</option>
          <option value="newest">Newest first</option>
        </select>
      </div>
      {isLoading ? (
        <Loading />
      ) : !data?.length ? (
        <p className="py-8 text-center text-muted">
          {show === "watched" ? (
            <>
              No watched products match.{" "}
              <button className="font-medium text-ink underline" onClick={() => setShow("all")}>
                Show all products
              </button>
            </>
          ) : (
            "No products match."
          )}
        </p>
      ) : (
        <ul className="divide-y divide-line">
          {data.map((p) => (
            <li key={p.id} className="flex items-center gap-1">
              <button
                className={`shrink-0 rounded-md p-2 ${p.watched ? "text-ink" : "text-muted/60"} hover:bg-sunken`}
                onClick={() => watch.mutate({ id: p.id, watched: !p.watched })}
                aria-pressed={p.watched}
                aria-label={p.watched ? `Stop watching ${p.title}` : `Watch ${p.title}`}
                title={p.watched ? "Watching. Click to stop" : "Not watched. Click to watch"}
              >
                {p.watched ? <Eye size={17} /> : <EyeOff size={17} />}
              </button>
              <Link to={`/products/${p.id}`} className={`flex min-w-0 flex-1 items-center gap-4 py-3 hover:bg-sunken/50 ${p.watched ? "" : "opacity-60"}`}>
                <Thumb src={p.image} />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{p.title}</div>
                  <div className="text-xs text-muted">
                    {p.removed_at ? `Removed ${timeAgo(p.removed_at)}` : `First seen ${timeAgo(p.first_seen_at)}`}
                    {(p.variant_count ?? 0) > 1 && `, ${p.variant_count} options`}
                  </div>
                </div>
                <div className="text-right">
                  <div className="num font-semibold">
                    {p.compare_at_price && p.compare_at_price > (p.price ?? 0) && (
                      <s className="mr-1.5 text-sm font-normal text-muted">{money(p.compare_at_price, p.currency)}</s>
                    )}
                    {priceRange(p.price, p.price_max, p.currency)}
                  </div>
                  <Stock available={p.available} quantity={p.quantity} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {list.hasNextPage && (
        <div className="pt-4 text-center">
          <button className="btn" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>
            Show more ({(total - (data?.length ?? 0)).toLocaleString()} left)
          </button>
        </div>
      )}
    </>
  );
}

function SiteSettings({ site }: { site: SiteDetailT }) {
  const qc = useQueryClient();
  const sys = useQuery({ queryKey: ["system"], queryFn: () => api.get<SystemInfo>("/api/system") });
  const [form, setForm] = useState({ name: site.name, url: site.url, adapter: site.adapter, interval_minutes: site.interval_minutes, config: site.config, tags: site.tags.join(", ") });
  useEffect(() => setForm({ name: site.name, url: site.url, adapter: site.adapter, interval_minutes: site.interval_minutes, config: site.config, tags: site.tags.join(", ") }), [site.id]);
  const save = useMutation({ mutationFn: () => api.patch(`/api/sites/${site.id}`, { ...form, config: { ...form.config, categories: form.adapter === site.adapter ? site.config.categories : undefined } }), onSuccess: () => qc.invalidateQueries() });
  const adapterInfo = sys.data?.adapters.find((a) => a.id === form.adapter);
  const intervals = INTERVALS.some(([v]) => v === form.interval_minutes) ? INTERVALS : [...INTERVALS, [form.interval_minutes, interval(form.interval_minutes)] as const];
  return (
    <form
      className="max-w-2xl space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Name</span>
          <input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm font-medium">Check</span>
          <select className="input" value={form.interval_minutes} onChange={(e) => setForm({ ...form, interval_minutes: Number(e.target.value) })}>
            {intervals.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="block sm:col-span-2">
          <span className="mb-1 block text-sm font-medium">Tags</span>
          <input className="input" placeholder="sneakers, restocks" value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} />
          <span className="mt-1 block text-xs text-muted">Comma-separated. Filter sites by tag, or send a tag's alerts to a specific place.</span>
        </label>
        <label className="block sm:col-span-2">
          <span className="mb-1 block text-sm font-medium">Address</span>
          <input className="input" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />
        </label>
        <label className="block sm:col-span-2">
          <span className="mb-1 block text-sm font-medium">How to read this site</span>
          <select className="input" value={form.adapter} onChange={(e) => setForm({ ...form, adapter: e.target.value, config: {} })}>
            {sys.data?.adapters.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          {form.adapter !== site.adapter && (
            <span className="mt-1 block text-xs text-sold">Changing the reader can make existing products look removed and new ones look new.</span>
          )}
        </label>
      </div>
      {adapterInfo && <ConfigForm fields={adapterInfo.configFields} value={form.config} onChange={(config) => setForm({ ...form, config })} />}
      <ErrorNote error={save.error} />
      <button className="btn btn-primary" disabled={save.isPending}>
        {save.isSuccess && !save.isPending ? "Saved" : "Save changes"}
      </button>
    </form>
  );
}

export function SiteDetail() {
  const id = Number(useParams().id);
  const nav = useNavigate();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>("products");
  const site = useQuery({
    queryKey: ["site", id],
    queryFn: () => api.get<SiteDetailT>(`/api/sites/${id}`),
    refetchInterval: (q) => (q.state.data?.running || !q.state.data?.last_checked_at ? 2000 : 20_000),
  });
  const events = useQuery({
    queryKey: ["events", "site", id],
    queryFn: () => api.get<ChangeEvent[]>(`/api/events?site_id=${id}&limit=100`),
    enabled: tab === "changes" || site.data?.adapter === "page",
  });
  const check = useMutation({ mutationFn: () => api.post(`/api/sites/${id}/check`), onSettled: () => qc.invalidateQueries() });
  const toggle = useMutation({ mutationFn: (enabled: boolean) => api.patch(`/api/sites/${id}`, { enabled }), onSuccess: () => qc.invalidateQueries() });
  const remove = useMutation({
    mutationFn: () => api.del(`/api/sites/${id}`),
    onSuccess: () => {
      qc.invalidateQueries();
      nav("/sites");
    },
  });
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (site.isLoading) return <Loading />;
  if (!site.data) return <ErrorNote error={site.error ?? "Site not found"} />;
  const s = site.data;
  const isPage = s.adapter === "page";
  const tabs: [Tab, string][] = isPage
    ? [["changes", "Changes"], ["history", "Check history"], ["settings", "Settings"]]
    : [["products", "Products"], ["changes", "Changes"], ["history", "Check history"], ["settings", "Settings"]];
  const current = isPage && tab === "products" ? "changes" : tab;

  return (
    <>
      <PageHeader
        title={s.name}
        sub={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-ink">
              {hostOf(s.url)} <ExternalLink size={13} />
            </a>
            <span>
              {ADAPTER_LABEL[s.adapter]}, {interval(s.interval_minutes)}
            </span>
            <SiteStatus site={s} />
          </span>
        }
        actions={
          <>
            <button className="btn" onClick={() => check.mutate()} disabled={s.running || check.isPending}>
              <RefreshCw size={15} className={s.running || check.isPending ? "animate-spin motion-reduce:animate-none" : ""} /> Check now
            </button>
            <button className="btn" onClick={() => toggle.mutate(!s.enabled)}>
              {s.enabled ? <Pause size={15} /> : <Play size={15} />} {s.enabled ? "Pause" : "Resume"}
            </button>
          </>
        }
      />

      {s.last_error && (
        <div className={`mb-6 rounded-lg px-4 py-3 text-sm ${s.last_status === "error" ? "bg-rise/10 text-rise" : "bg-sold/10 text-sold"}`}>
          {s.last_error}
        </div>
      )}

      {!isPage && (
        <dl className="mb-8 flex flex-wrap gap-x-10 gap-y-3">
          {[
            ["Products", s.counts.total],
            ["In stock", s.counts.in_stock],
            ["Sold out", s.counts.out_of_stock],
            ["New this week", s.counts.new_7d],
            ["Removed", s.counts.removed],
          ].map(([l, v]) => (
            <div key={l as string}>
              <dt className="text-sm text-muted">{l}</dt>
              <dd className="num text-2xl font-bold" style={{ fontStretch: "110%" }}>
                {Number(v ?? 0).toLocaleString()}
              </dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mb-4 flex gap-6 border-b border-line" role="tablist">
        {tabs.map(([t, l]) => (
          <button
            key={t}
            role="tab"
            aria-selected={current === t}
            onClick={() => setTab(t)}
            className={`-mb-px border-b-2 pb-2.5 font-medium ${current === t ? "border-ink text-ink" : "border-transparent text-muted hover:text-ink"}`}
          >
            {l}
          </button>
        ))}
      </div>

      <section className="panel p-5">
        {current === "products" && <Products site={s} siteId={id} counts={s.counts} />}
        {current === "changes" && (
          <>
            {isPage && s.page && (
              <details className="mb-4">
                <summary className="cursor-pointer text-sm font-medium text-muted">Current page text, captured {timeAgo(s.page.at)}</summary>
                <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-lg bg-sunken p-4 font-sans text-sm">{s.page.text}</pre>
              </details>
            )}
            {events.isLoading ? <Loading /> : <EventList events={events.data ?? []} showSite={false} empty="No changes detected yet." />}
          </>
        )}
        {current === "history" && (
          <table className="w-full text-left text-sm">
            <thead className="text-muted">
              <tr>
                <th className="pb-2 font-medium">Started</th>
                <th className="pb-2 font-medium">Result</th>
                <th className="pb-2 text-right font-medium">{isPage ? "" : "Products"}</th>
                <th className="pb-2 text-right font-medium">Changes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {s.runs.map((r) => (
                <tr key={r.id}>
                  <td className="py-2">{dateTime(r.started_at)}</td>
                  <td className={`py-2 ${r.status === "error" ? "text-rise" : ""}`}>{r.status === "error" ? r.error : r.status ?? "running"}</td>
                  <td className="num py-2 text-right">{isPage ? "" : r.item_count ?? ""}</td>
                  <td className="num py-2 text-right">{r.change_count ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {current === "settings" && (
          <>
            <SiteSettings site={s} />
            <div className="mt-10 border-t border-line pt-5">
              {confirmDelete ? (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-sm">Delete {s.name} and all of its history? This can't be undone.</span>
                  <button className="btn btn-danger" onClick={() => remove.mutate()}>
                    Delete site
                  </button>
                  <button className="btn" onClick={() => setConfirmDelete(false)}>
                    Keep it
                  </button>
                </div>
              ) : (
                <button className="btn btn-danger" onClick={() => setConfirmDelete(true)}>
                  <Trash2 size={15} /> Delete site
                </button>
              )}
            </div>
          </>
        )}
      </section>
    </>
  );
}
