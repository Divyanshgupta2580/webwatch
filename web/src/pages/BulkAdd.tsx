import { useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, CircleMinus, LoaderCircle } from "lucide-react";
import { api } from "../lib/api";
import { PageHeader } from "../components/Layout";
import { ErrorNote } from "../components/bits";
import { ADAPTER_LABEL } from "../lib/format";
import { INTERVALS } from "./AddSite";

interface BulkItem {
  url: string;
  status: "waiting" | "detecting" | "added" | "skipped" | "failed";
  siteId?: number;
  adapter?: string;
  message?: string;
}
interface BulkJob {
  id: string;
  done: boolean;
  items: BulkItem[];
}

const ICON = {
  waiting: <span className="inline-block h-4 w-4 rounded-full border-2 border-line" />,
  detecting: <LoaderCircle size={16} className="animate-spin text-new motion-reduce:animate-none" />,
  added: <CircleCheck size={16} className="text-drop" />,
  skipped: <CircleMinus size={16} className="text-muted" />,
  failed: <CircleAlert size={16} className="text-rise" />,
};

export function BulkAdd() {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [intervalMin, setIntervalMin] = useState(60);
  const [tags, setTags] = useState("");
  const [jobId, setJobId] = useState<string | null>(null);
  const start = useMutation({
    mutationFn: () => api.post<{ id: string }>("/api/sites/bulk", { urls: text, interval_minutes: intervalMin, tags }),
    onSuccess: (r) => setJobId(r.id),
  });
  const job = useQuery({
    queryKey: ["bulk", jobId],
    queryFn: () => api.get<BulkJob>(`/api/sites/bulk/${jobId}`),
    enabled: !!jobId,
    refetchInterval: (q) => {
      if (q.state.data?.done) {
        qc.invalidateQueries({ queryKey: ["sites"] });
        return false;
      }
      return 1000;
    },
  });
  const lines = text.split(/[\s,]+/).filter((l) => /^https?:\/\//i.test(l) || /\.[a-z]{2,}/i.test(l)).length;
  const items = job.data?.items ?? [];
  const counts = { added: 0, skipped: 0, failed: 0 };
  for (const i of items) if (i.status in counts) counts[i.status as keyof typeof counts]++;

  return (
    <>
      <PageHeader
        title="Add many sites"
        sub="Paste a list of store or page addresses, one per line. WebWatch works out how to read each one and spreads the first checks out so no store gets hammered."
      />
      {!jobId ? (
        <form
          className="panel max-w-3xl space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            start.mutate();
          }}
        >
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Addresses</span>
            <textarea
              className="input min-h-56 font-mono text-sm"
              placeholder={"https://store-one.com\nstore-two.com/collections/sale\nhttps://example.org/news"}
              value={text}
              onChange={(e) => setText(e.target.value)}
              autoFocus
            />
            <span className="mt-1 block text-xs text-muted">{lines ? `${lines} addresses found.` : "Up to 500 at a time."} Duplicates and sites you already watch are skipped.</span>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Check</span>
              <select className="input" value={intervalMin} onChange={(e) => setIntervalMin(Number(e.target.value))}>
                {INTERVALS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Tags (optional)</span>
              <input className="input" placeholder="sneakers, restocks" value={tags} onChange={(e) => setTags(e.target.value)} />
              <span className="mt-1 block text-xs text-muted">Use tags to filter sites and to send some sites' alerts to specific places.</span>
            </label>
          </div>
          <ErrorNote error={start.error} />
          <button className="btn btn-primary" disabled={!lines || start.isPending}>
            Add {lines || ""} sites
          </button>
        </form>
      ) : (
        <section className="panel max-w-3xl p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3" aria-live="polite">
            <p>
              {job.data?.done ? "Done. " : "Working… "}
              <span className="num">
                {counts.added} added, {counts.skipped} skipped, {counts.failed} failed
              </span>{" "}
              of {items.length}.
            </p>
            {job.data?.done && (
              <div className="flex gap-2">
                <button className="btn" onClick={() => { setJobId(null); setText(""); }}>
                  Add more
                </button>
                <Link to="/sites" className="btn btn-primary">
                  Go to sites
                </Link>
              </div>
            )}
          </div>
          <ul className="divide-y divide-line text-sm">
            {items.map((i) => (
              <li key={i.url} className="flex items-start gap-3 py-2">
                <span className="mt-0.5 shrink-0">{ICON[i.status]}</span>
                <span className="min-w-0 flex-1">
                  {i.siteId ? (
                    <Link to={`/sites/${i.siteId}`} className="block truncate font-medium hover:underline">
                      {i.url}
                    </Link>
                  ) : (
                    <span className="block truncate">{i.url}</span>
                  )}
                  {i.message && <span className="block text-xs text-muted">{i.message}</span>}
                </span>
                {i.adapter && <span className="shrink-0 text-muted">{ADAPTER_LABEL[i.adapter] ?? i.adapter}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
