import { useEffect, useRef } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle } from "lucide-react";
import { api, SiteDetail } from "../lib/api";
import { PageHeader } from "../components/Layout";
import { ProductChooser } from "../components/ProductChooser";
import { ErrorNote, Loading, Toggle } from "../components/bits";

export function ChooseProducts() {
  const id = Number(useParams().id);
  const isNew = useSearchParams()[0].get("new") === "1";
  const nav = useNavigate();
  const qc = useQueryClient();
  const site = useQuery({
    queryKey: ["site", id],
    queryFn: () => api.get<SiteDetail>(`/api/sites/${id}`),
    refetchInterval: (q) => (q.state.data && !q.state.data.baseline_done && q.state.data.last_status !== "error" ? 1500 : false),
  });
  const setAutoWatch = useMutation({
    mutationFn: (v: boolean) => api.patch(`/api/sites/${id}`, { auto_watch_new: v }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["site", id] }),
  });

  // The first check saves products as it reads them, so choosing can start before it finishes.
  const loading = !!site.data && !site.data.baseline_done && site.data.last_status !== "error";
  const wasLoading = useRef(false);
  useEffect(() => {
    if (wasLoading.current && !loading) {
      // Finished: one last refresh so the list and counts show everything.
      qc.invalidateQueries({ queryKey: ["chooser", id] });
      qc.invalidateQueries({ queryKey: ["facets", id] });
    }
    wasLoading.current = loading;
  }, [loading, id, qc]);

  if (site.isLoading) return <Loading />;
  const s = site.data;
  if (!s) return <ErrorNote error={site.error ?? "Site not found"} />;
  const failed = !s.baseline_done && s.last_status === "error";
  const total = Number(s.counts?.total ?? 0);

  const done = () => nav(`/sites/${id}`);

  return (
    <>
      <PageHeader
        title={isNew ? "Choose what to watch" : `Products to watch on ${s.name}`}
        sub={
          <>
            Everything is watched unless you untick it. You'll still hear about brand-new products on {s.name}; price and stock changes are only
            reported for products you watch.
          </>
        }
        actions={
          <button className="btn btn-primary" onClick={done}>
            Done
          </button>
        }
      />

      {failed && (
        <div className="mb-4 space-y-3">
          <ErrorNote error={`The first check didn't finish: ${s.last_error}`} />
          <Link to={`/sites/${id}`} className="btn">
            Go to the site page
          </Link>
        </div>
      )}
      {loading && (
        <div className="panel mb-4 flex items-center gap-3 p-4 text-muted" role="status" aria-live="polite">
          <LoaderCircle size={20} className="shrink-0 animate-spin motion-reduce:animate-none" />
          {total > 0 ? (
            <span>
              Found <strong className="num text-ink">{total.toLocaleString()}</strong> products on {s.name} so far, still reading the rest. You can
              start choosing now; more appear here as they load.
            </span>
          ) : (
            <span>Reading the products on {s.name}…</span>
          )}
        </div>
      )}
      {(!loading || total > 0) && !(failed && total === 0) && (
        <>
          <section className="panel mb-4 flex flex-wrap items-center justify-between gap-3 p-4">
            <Toggle
              checked={s.auto_watch_new}
              onChange={(v) => setAutoWatch.mutate(v)}
              label="Also watch new products automatically when they appear"
            />
            <span className="text-sm text-muted">
              {s.auto_watch_new ? "New products will be watched for price and stock too." : "New products alert you once; tick them here to keep watching."}
            </span>
          </section>
          <section className="panel p-5">
            <ProductChooser
              siteId={id}
              live={loading}
              // Picking specific products usually means "not everything new either" — switch it off once, visibly.
              onFirstUntick={() => isNew && s.auto_watch_new && setAutoWatch.mutate(false)}
            />
          </section>
          <div className="mt-6 flex justify-end">
            <button className="btn btn-primary px-6 py-2.5" onClick={done}>
              Done
            </button>
          </div>
        </>
      )}
    </>
  );
}
