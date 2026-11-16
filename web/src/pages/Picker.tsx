import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, LoaderCircle, Minus, MousePointerClick, Plus } from "lucide-react";
import { api, Site } from "../lib/api";
import { PageHeader } from "../components/Layout";
import { ErrorNote, Stock } from "../components/bits";
import { hostOf, money } from "../lib/format";
import { INTERVALS } from "./AddSite";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Level {
  selector: string;
  count: number;
  hasLink: boolean;
  hasPrice: boolean;
  sample: string;
  boxes: Box[];
}
interface Session {
  id: string;
  url: string;
  width: number;
  height: number;
  truncated: boolean;
}
interface Preview {
  count: number;
  products: { externalId: string; title: string; price: number | null; available: boolean | null }[];
  items: { index: number; box: Box; link: string | null; externalId: string | null }[];
}
type Mode = "item" | "titleSelector" | "priceSelector" | "stockSelector" | "next" | "select" | "idle";
type Config = {
  itemSelector?: string;
  titleSelector?: string;
  priceSelector?: string;
  linkSelector?: string;
  imageSelector?: string;
  stockSelector?: string;
  nextPageSelector?: string;
};

const FIELD_LABEL: Record<string, string> = { titleSelector: "name", priceSelector: "price", stockSelector: "stock text" };

export function Picker() {
  const [params] = useSearchParams();
  const url = params.get("url") ?? "";
  const nav = useNavigate();
  const qc = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [startError, setStartError] = useState<unknown>(null);
  const [scale, setScale] = useState(1);
  const imgRef = useRef<HTMLImageElement>(null);
  const [mode, setMode] = useState<Mode>("item");
  const [levels, setLevels] = useState<Level[]>([]);
  const [levelIdx, setLevelIdx] = useState(0);
  const [config, setConfig] = useState<Config>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [scope, setScope] = useState<"all" | "some">("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [note, setNote] = useState<string | null>(null);
  const [name, setName] = useState(hostOf(url));
  const [intervalMin, setIntervalMin] = useState(60);

  // Open the page in the server's headless browser; close it when leaving.
  useEffect(() => {
    let id: string | null = null;
    let cancelled = false;
    api
      .post<Session>("/api/picker/start", { url })
      .then((s) => {
        id = s.id;
        if (cancelled) void api.del(`/api/picker/${s.id}`);
        else setSession(s);
      })
      .catch(setStartError);
    return () => {
      cancelled = true;
      if (id) void api.del(`/api/picker/${id}`).catch(() => undefined);
    };
  }, [url]);

  useEffect(() => {
    const img = imgRef.current;
    if (!img || !session) return;
    const ro = new ResizeObserver(() => setScale(img.clientWidth / session.width));
    ro.observe(img);
    return () => ro.disconnect();
  }, [session]);

  const refreshPreview = async (cfg: Config) => {
    if (!session || !cfg.itemSelector) return;
    setPreview(await api.post<Preview>(`/api/picker/${session.id}/preview`, { config: cfg }));
  };

  const applyLevel = async (lv: Level[], idx: number) => {
    setLevels(lv);
    setLevelIdx(idx);
    const itemSelector = lv[idx].selector;
    const fields = await api.post<Config>(`/api/picker/${session!.id}/fields`, { itemSelector });
    const cfg = { ...fields, itemSelector, nextPageSelector: config.nextPageSelector };
    setConfig(cfg);
    setSelected(new Set());
    await refreshPreview(cfg);
  };

  const click = useMutation({
    mutationFn: async ({ x, y }: { x: number; y: number }) => {
      setNote(null);
      const id = session!.id;
      if (mode === "item") {
        const r = await api.post<{ levels: Level[]; best: number }>(`/api/picker/${id}/point`, { x, y });
        if (!r.levels.length) throw new Error("Nothing there. Click on a product.");
        await applyLevel(r.levels, r.best);
        setMode("idle");
      } else if (mode === "titleSelector" || mode === "priceSelector" || mode === "stockSelector") {
        const r = await api.post<{ selector?: string; samples?: string[]; error?: string }>(`/api/picker/${id}/field`, {
          x,
          y,
          itemSelector: config.itemSelector,
        });
        if (r.error) throw new Error(r.error);
        const cfg = { ...config, [mode]: r.selector };
        setConfig(cfg);
        await refreshPreview(cfg);
        setNote(`Got the ${FIELD_LABEL[mode]}: ${r.samples?.filter(Boolean).slice(0, 2).join(", ") || "(empty)"}`);
        setMode("idle");
      } else if (mode === "next") {
        const r = await api.post<{ selector?: string; error?: string }>(`/api/picker/${id}/next`, { x, y });
        if (r.error) throw new Error(r.error);
        setConfig((c) => ({ ...c, nextPageSelector: r.selector }));
        setNote("Got it. WebWatch will follow that link to later pages (up to 5).");
        setMode("idle");
      } else if (mode === "select" && preview) {
        const hit = preview.items.find((it) => x >= it.box.x && x <= it.box.x + it.box.w && y >= it.box.y && y <= it.box.y + it.box.h);
        if (!hit) return;
        if (!hit.externalId) throw new Error("That product has no link of its own, so it can only be watched with \"All products\".");
        setSelected((s) => {
          const n = new Set(s);
          if (n.has(hit.externalId!)) n.delete(hit.externalId!);
          else n.add(hit.externalId!);
          return n;
        });
      }
    },
  });

  const changeLevel = useMutation({ mutationFn: (idx: number) => applyLevel(levels, idx) });

  const create = useMutation({
    mutationFn: () =>
      api.post<Site>("/api/sites", {
        url: session!.url,
        name,
        adapter: "selector",
        interval_minutes: intervalMin,
        // Cards without "sold out" text count as in stock, so stock changes are tracked too.
        config: { outOfStockText: String.raw`sold\s*out|out\s*of\s*stock|unavailable`, ...config, render: true },
        watch_only: scope === "some" ? [...selected] : undefined,
      }),
    onSuccess: (s) => {
      qc.invalidateQueries();
      nav(`/sites/${s.id}`);
    },
  });

  const onImageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!session || click.isPending || mode === "idle") return;
    const rect = e.currentTarget.getBoundingClientRect();
    click.mutate({ x: (e.clientX - rect.left) / scale, y: (e.clientY - rect.top) / scale });
  };

  const level = levels[levelIdx];
  const boxes: { box: Box; id: string | null }[] = preview
    ? preview.items.map((it) => ({ box: it.box, id: it.externalId }))
    : (level?.boxes ?? []).map((box) => ({ box, id: null }));
  const busy = click.isPending || changeLevel.isPending;
  const instruction: Record<Mode, string> = {
    item: "Click on any product on the page.",
    titleSelector: "Click the product name inside a highlighted box.",
    priceSelector: "Click the price inside a highlighted box.",
    stockSelector: "Click the stock text (like \"Sold out\") inside a highlighted box.",
    next: "Click the page's \"Next\" link or arrow.",
    select: "Click products to tick the ones you want. Click again to untick.",
    idle: "",
  };

  if (startError) {
    return (
      <>
        <PageHeader title="Pick products" />
        <ErrorNote error={startError} />
        <button className="btn mt-4" onClick={() => nav("/sites/new")}>
          Back
        </button>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Pick products" sub={<>Show WebWatch where the products are on {hostOf(url)}. This works on any shop, even without a standard storefront.</>} />
      {!session ? (
        <div className="panel flex items-center gap-3 p-6 text-muted">
          <LoaderCircle size={20} className="animate-spin motion-reduce:animate-none" /> Opening the page in a hidden browser…
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
          <section className="panel self-start overflow-hidden">
            <div className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-sm" aria-live="polite">
              {busy ? <LoaderCircle size={15} className="animate-spin motion-reduce:animate-none" /> : <MousePointerClick size={15} />}
              <span className="font-medium">{busy ? "Looking…" : instruction[mode] || "Use the steps on the right."}</span>
            </div>
            <div className="max-h-[75vh] overflow-auto bg-sunken">
              <div className={`relative ${mode === "idle" ? "" : "cursor-crosshair"}`} onClick={onImageClick}>
                <img ref={imgRef} src={`/api/picker/${session.id}/screenshot`} alt={`Screenshot of ${hostOf(session.url)}`} className="block w-full select-none" draggable={false} onLoad={() => imgRef.current && setScale(imgRef.current.clientWidth / session.width)} />
                {boxes.map(({ box, id }, i) => {
                  const picked = scope === "some" && id && selected.has(id);
                  return (
                    <div
                      key={i}
                      className="pointer-events-none absolute rounded-sm"
                      style={{
                        left: box.x * scale,
                        top: box.y * scale,
                        width: box.w * scale,
                        height: box.h * scale,
                        outline: `2px solid ${picked ? "var(--drop)" : "var(--tag)"}`,
                        background: picked ? "color-mix(in srgb, var(--drop) 18%, transparent)" : "color-mix(in srgb, var(--tag) 14%, transparent)",
                      }}
                    >
                      {picked && (
                        <span className="absolute right-1 top-1 rounded-full bg-drop p-0.5 text-white">
                          <Check size={14} />
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
              {session.truncated && <p className="p-3 text-center text-xs text-muted">The page is very long; only the top part is shown. Products further down are still read during checks.</p>}
            </div>
          </section>

          <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
            <ErrorNote error={click.error ?? changeLevel.error} />
            {note && <p className="rounded-lg bg-stock/10 px-3 py-2 text-sm text-stock">{note}</p>}

            <section className="panel p-4">
              <h2 className="font-bold">1. Find the products</h2>
              {!level ? (
                <p className="mt-1 text-sm text-muted">Click any product on the page. WebWatch highlights every product that looks like it.</p>
              ) : (
                <>
                  <p className="mt-1 text-sm">
                    Found <strong className="num">{preview?.count ?? level.count}</strong> products like this.
                  </p>
                  <p className="mt-1 text-xs text-muted">If the boxes are too small (just the name) or too big (several products), adjust:</p>
                  <div className="mt-2 flex gap-2">
                    <button className="btn" onClick={() => changeLevel.mutate(Math.max(0, levelIdx - 1))} disabled={busy || levelIdx === 0}>
                      <Minus size={14} /> Smaller
                    </button>
                    <button className="btn" onClick={() => changeLevel.mutate(Math.min(levels.length - 1, levelIdx + 1))} disabled={busy || levelIdx >= levels.length - 1}>
                      <Plus size={14} /> Bigger
                    </button>
                    <button className="btn" onClick={() => { setMode("item"); setPreview(null); setLevels([]); }} disabled={busy}>
                      Start over
                    </button>
                  </div>
                </>
              )}
            </section>

            {level && preview && (
              <section className="panel p-4">
                <h2 className="font-bold">2. Check the details</h2>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {preview.products.slice(0, 3).map((p) => (
                    <li key={p.externalId} className="flex items-baseline justify-between gap-2">
                      <span className="truncate">{p.title}</span>
                      <span className="shrink-0 text-right">
                        <span className="num font-semibold">{money(p.price)}</span> <Stock available={p.available} />
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted">Wrong name or price? Show WebWatch where it is:</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(["titleSelector", "priceSelector", "stockSelector"] as const).map((m) => (
                    <button key={m} className={`btn ${mode === m ? "btn-primary" : ""}`} onClick={() => setMode(mode === m ? "idle" : m)} disabled={busy}>
                      Pick {FIELD_LABEL[m]}
                    </button>
                  ))}
                  <button className={`btn ${mode === "next" ? "btn-primary" : ""}`} onClick={() => setMode(mode === "next" ? "idle" : "next")} disabled={busy}>
                    {config.nextPageSelector ? "Next page link set" : "Pick next-page link"}
                  </button>
                </div>
              </section>
            )}

            {level && preview && (
              <section className="panel space-y-3 p-4">
                <h2 className="font-bold">3. Which products?</h2>
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" name="scope" checked={scope === "all"} onChange={() => { setScope("all"); setMode("idle"); }} className="accent-[var(--ink)]" />
                  All products on the page ({preview.count})
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" name="scope" checked={scope === "some"} onChange={() => { setScope("some"); setMode("select"); }} className="accent-[var(--ink)]" />
                  Only the ones I click {scope === "some" && <span className="num text-muted">({selected.size} picked)</span>}
                </label>
                {scope === "some" && mode !== "select" && (
                  <button className="btn" onClick={() => setMode("select")}>
                    Pick more
                  </button>
                )}
              </section>
            )}

            {level && preview && (
              <section className="panel space-y-3 p-4">
                <h2 className="font-bold">4. Save</h2>
                <label className="block text-sm">
                  <span className="mb-1 block font-medium">Name</span>
                  <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                <label className="block text-sm">
                  <span className="mb-1 block font-medium">Check</span>
                  <select className="input" value={intervalMin} onChange={(e) => setIntervalMin(Number(e.target.value))}>
                    {INTERVALS.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
                <ErrorNote error={create.error} />
                <button
                  className="btn btn-primary w-full justify-center py-2.5"
                  onClick={() => create.mutate()}
                  disabled={create.isPending || !preview.count || (scope === "some" && !selected.size)}
                >
                  {create.isPending ? "Saving…" : scope === "some" ? `Watch ${selected.size} products` : `Watch all ${preview.count} products`}
                </button>
              </section>
            )}
          </aside>
        </div>
      )}
    </>
  );
}
