import { useState } from "react";
import { useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, MousePointerClick, Search } from "lucide-react";
import { api, ScanPreview, Site, SystemInfo } from "../lib/api";
import { PageHeader } from "../components/Layout";
import { ConfigForm } from "../components/ConfigForm";
import { ErrorNote, Stock, Thumb } from "../components/bits";
import { CategoryScope, savedCategories } from "../components/CategoryScope";
import { money } from "../lib/format";

const INTERVALS = [
  [5, "Every 5 minutes"],
  [15, "Every 15 minutes"],
  [30, "Every 30 minutes"],
  [60, "Every hour"],
  [180, "Every 3 hours"],
  [360, "Every 6 hours"],
  [1440, "Once a day"],
] as const;

export function PreviewResult({ result }: { result: ScanPreview }) {
  return (
    <div className="space-y-3">
      {result.warnings.map((w) => (
        <p key={w} className="rounded-lg bg-sold/10 px-3 py-2 text-sm text-sold">
          {w}
        </p>
      ))}
      {result.page ? (
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-sunken p-4 font-sans text-sm text-muted">{result.page.text || "(no text found)"}</pre>
      ) : result.count === 0 && !result.estimatedTotal ? (
        <p className="text-muted">No products found with these settings.</p>
      ) : (
        <>
          <p className="text-sm text-muted">
            {result.more ? (
              <>
                Found{" "}
                <strong className="num text-ink">
                  {result.estimatedTotal ? `about ${result.estimatedTotal.toLocaleString()}` : `${result.count.toLocaleString()}+`}
                </strong>{" "}
                products. {result.count ? "Here are the first few; " : ""}the rest load in the background once you start watching, and you can
                start choosing straight away.
              </>
            ) : (
              <>
                Found <strong className="num text-ink">{result.count.toLocaleString()}</strong> products. Here are the first few:
              </>
            )}
          </p>
          <ul className="grid gap-3 sm:grid-cols-2">
            {result.preview.map((p) => (
              <li key={p.externalId} className="flex items-center gap-3 rounded-lg border border-line p-2.5">
                <Thumb src={p.image} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{p.title}</div>
                  <div className="flex items-center gap-2">
                    <span className="num text-sm font-semibold">{money(p.price, p.currency)}</span>
                    <Stock available={p.available} quantity={p.quantity} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export function AddSite() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const sys = useQuery({ queryKey: ["system"], queryFn: () => api.get<SystemInfo>("/api/system") });
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [adapter, setAdapter] = useState("");
  const [config, setConfig] = useState<Record<string, any>>({});
  const [intervalMin, setIntervalMin] = useState(60);
  const [result, setResult] = useState<ScanPreview | null>(null);
  // The address and product count as first read, for the "what to track" choice.
  const [detected, setDetected] = useState<{ url: string; count: number } | null>(null);

  const detect = useMutation({
    mutationFn: () => api.post<ScanPreview>("/api/sites/detect", { url }),
    onSuccess: (r) => {
      setResult(r);
      setDetected({ url: r.url!, count: r.count });
      setAdapter(r.adapter!);
      setUrl(r.url!);
      setName((n) => n || r.name || "");
      setConfig({});
    },
  });
  const preview = useMutation({
    mutationFn: () => api.post<ScanPreview>("/api/sites/preview", { url, adapter, config }),
    onSuccess: setResult,
  });
  const create = useMutation({
    mutationFn: () => api.post<Site>("/api/sites", { url, name, adapter, config, interval_minutes: intervalMin }),
    onSuccess: (s) => {
      qc.invalidateQueries();
      // Product stores go to step 2 (choose products); page watches go straight to the site.
      nav(s.adapter === "page" ? `/sites/${s.id}` : `/sites/${s.id}/choose?new=1`);
    },
  });

  const adapterInfo = sys.data?.adapters.find((a) => a.id === adapter);
  const busy = detect.isPending || preview.isPending;

  return (
    <>
      <PageHeader title="Add a site" sub="Paste a store's homepage, a category page, a single product, or any page you want to watch." />
      <form
        className="panel mb-6 flex flex-col gap-3 p-5 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (url.trim()) detect.mutate();
        }}
      >
        <label className="flex-1">
          <span className="sr-only">Web address</span>
          <input className="input py-2.5 text-base" placeholder="https://store.example.com" value={url} onChange={(e) => setUrl(e.target.value)} autoFocus />
        </label>
        <button className="btn btn-primary justify-center px-5" disabled={!url.trim() || busy}>
          {detect.isPending ? <LoaderCircle size={16} className="animate-spin" /> : <Search size={16} />}
          {detect.isPending ? "Reading the site…" : "Find products"}
        </button>
      </form>
      <ErrorNote error={detect.error} />

      {/* Offered only when the automatic readers couldn't find products. */}
      {detect.isPending && (
        <div className="panel mb-6 flex items-center gap-3 p-5 text-muted" role="status">
          <LoaderCircle size={18} className="shrink-0 animate-spin motion-reduce:animate-none" />
          Working out what kind of store this is and reading its first page of products. This usually takes a few seconds.
        </div>
      )}

      {result && !detect.isPending && (result.adapter === "page" || (result.count === 0 && !result.estimatedTotal)) && adapter !== "selector" && (
        <section className="panel mb-6 flex flex-wrap items-center justify-between gap-4 border-tag p-5" style={{ borderColor: "var(--tag)" }}>
          <div className="max-w-prose">
            <h2 className="text-lg font-bold">We couldn't find products automatically</h2>
            <p className="mt-1 text-sm text-muted">
              This site doesn't use a storefront WebWatch recognises. You can show it where the products are by clicking on them, or just watch
              the page's text for changes (below).
            </p>
            {!sys.data?.browser && (
              <p className="mt-2 text-sm text-sold">
                Picking products needs the headless browser. Run <code>npm run install-browser</code> in the WebWatch folder, then restart.
              </p>
            )}
          </div>
          <button className="btn btn-primary" disabled={!sys.data?.browser} onClick={() => nav(`/sites/pick?url=${encodeURIComponent(result.url ?? url)}`)}>
            <MousePointerClick size={16} /> Pick products on the page
          </button>
        </section>
      )}

      {result && (
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
          <section className="panel p-5">
            <h2 className="mb-4 text-lg font-bold">What WebWatch sees</h2>
            {busy ? (
              <div className="flex items-center gap-2 py-8 text-muted">
                <LoaderCircle size={16} className="animate-spin" /> Checking…
              </div>
            ) : (
              <PreviewResult result={result} />
            )}
            <ErrorNote error={preview.error} />
          </section>

          <section className="panel space-y-5 p-5">
            <h2 className="text-lg font-bold">Tracking settings</h2>
            {detected && (
              <CategoryScope
                url={detected.url}
                adapter={adapter}
                value={savedCategories(config)}
                onChange={(categories) => setConfig(({ categories: _old, ...rest }) => (categories ? { ...rest, categories } : rest))}
                urlCount={detected.count}
              />
            )}
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Name</span>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">How to read this site</span>
              <select className="input" value={adapter} onChange={(e) => { setAdapter(e.target.value); setConfig({}); }}>
                {sys.data?.adapters.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              {adapterInfo && <span className="mt-1 block text-xs text-muted">{adapterInfo.description}</span>}
            </label>
            {adapterInfo && <ConfigForm fields={adapterInfo.configFields} value={config} onChange={setConfig} />}
            {adapterInfo?.configFields.some((f) => f.key === "render") && !sys.data?.browser && config.render && (
              <p className="text-xs text-sold">The headless browser isn't installed yet. Run <code>npm run install-browser</code> once.</p>
            )}
            <button className="btn w-full justify-center" onClick={() => preview.mutate()} disabled={busy}>
              Preview with these settings
            </button>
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
            <ErrorNote error={create.error} />
            <button className="btn btn-primary w-full justify-center py-2.5" onClick={() => create.mutate()} disabled={create.isPending || !adapter}>
              Start watching
            </button>
          </section>
        </div>
      )}
    </>
  );
}

export { INTERVALS };
