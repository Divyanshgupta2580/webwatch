import { useState } from "react";
import { Link, useParams } from "react-router";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ChangeEvent, EventType, Site } from "../lib/api";
import { PageHeader } from "../components/Layout";
import { EventList } from "../components/EventItem";
import { DiffView } from "../components/DiffView";
import { ErrorNote, Loading } from "../components/bits";
import { dateTime, EVENT_COLOR, EVENT_LABEL } from "../lib/format";

const TYPES = Object.keys(EVENT_LABEL) as EventType[];

export function Changes() {
  const qc = useQueryClient();
  const [types, setTypes] = useState<EventType[]>([]);
  const [siteId, setSiteId] = useState("");
  const [unseen, setUnseen] = useState(false);
  const sites = useQuery({ queryKey: ["sites"], queryFn: () => api.get<Site[]>("/api/sites") });
  const qs = `type=${types.join(",")}&site_id=${siteId}&unseen=${unseen ? 1 : 0}&limit=50`;
  const events = useInfiniteQuery({
    queryKey: ["events", "feed", qs],
    queryFn: ({ pageParam }) => api.get<ChangeEvent[]>(`/api/events?${qs}${pageParam ? `&before=${pageParam}` : ""}`),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.length === 50 ? last[last.length - 1].id : undefined),
    refetchInterval: 30_000,
  });
  const markSeen = useMutation({
    mutationFn: () => api.post("/api/events/mark-seen", siteId ? { site_id: Number(siteId) } : { all: true }),
    onSuccess: () => qc.invalidateQueries(),
  });
  const all = events.data?.pages.flat() ?? [];
  const toggle = (t: EventType) => setTypes((ts) => (ts.includes(t) ? ts.filter((x) => x !== t) : [...ts, t]));

  return (
    <>
      <PageHeader
        title="Changes"
        sub="Everything WebWatch has noticed, newest first."
        actions={
          <button className="btn" onClick={() => markSeen.mutate()} disabled={markSeen.isPending}>
            Mark all as seen
          </button>
        }
      />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {TYPES.map((t) => (
          <button
            key={t}
            onClick={() => toggle(t)}
            aria-pressed={types.includes(t)}
            className={`rounded-full border px-3 py-1 text-sm font-medium ${
              types.includes(t) ? "border-ink bg-ink text-paper" : `border-line bg-surface ${EVENT_COLOR[t]} hover:bg-sunken`
            }`}
          >
            {EVENT_LABEL[t]}
          </button>
        ))}
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-4">
        <select className="input w-auto" value={siteId} onChange={(e) => setSiteId(e.target.value)} aria-label="Filter by site">
          <option value="">All sites</option>
          {sites.data?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" checked={unseen} onChange={(e) => setUnseen(e.target.checked)} className="h-4 w-4 accent-[var(--ink)]" />
          Only unseen
        </label>
      </div>
      <section className="panel px-5">
        {events.isLoading ? <Loading /> : <EventList events={all} empty="No changes match these filters." />}
      </section>
      {events.hasNextPage && (
        <div className="mt-4 text-center">
          <button className="btn" onClick={() => events.fetchNextPage()} disabled={events.isFetchingNextPage}>
            Load older changes
          </button>
        </div>
      )}
    </>
  );
}

export function ChangeDetail() {
  const id = Number(useParams().id);
  const { data: e, isLoading, error } = useQuery({ queryKey: ["event", id], queryFn: () => api.get<ChangeEvent>(`/api/events/${id}`) });
  if (isLoading) return <Loading />;
  if (!e) return <ErrorNote error={error ?? "Change not found"} />;
  const prev = e.details?.previousSnapshot as string | null;
  return (
    <>
      <PageHeader
        title={e.title}
        sub={
          <>
            <span className={`font-semibold ${EVENT_COLOR[e.type]}`}>{EVENT_LABEL[e.type]}</span> on{" "}
            <Link to={`/sites/${e.siteId}`} className="underline">
              {e.siteName}
            </Link>
            , {dateTime(e.at)}
          </>
        }
        actions={
          e.productId ? (
            <Link to={`/products/${e.productId}`} className="btn">
              Product history
            </Link>
          ) : undefined
        }
      />
      {e.snapshot && (
        <section className="mb-6 grid gap-4 md:grid-cols-2">
          {prev && (
            <figure className="panel overflow-hidden">
              <figcaption className="border-b border-line px-4 py-2 text-sm text-muted">Before</figcaption>
              <img src={`/snapshots/${prev}`} alt="Snapshot before the change" className="w-full" />
            </figure>
          )}
          <figure className={`panel overflow-hidden ${prev ? "" : "md:col-span-2"}`}>
            <figcaption className="border-b border-line px-4 py-2 text-sm text-muted">{prev ? "After" : "Snapshot at the time of the change"}</figcaption>
            <img src={`/snapshots/${e.snapshot}`} alt="Snapshot after the change" className="w-full" />
          </figure>
        </section>
      )}
      {e.type === "PAGE_CHANGED" && (
        <section className="panel p-5">
          <h2 className="mb-3 text-lg font-bold">What changed in the text</h2>
          <DiffView lines={e.details?.diff ?? []} />
        </section>
      )}
    </>
  );
}
