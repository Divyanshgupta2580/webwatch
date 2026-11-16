import { useId, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderTree, LoaderCircle } from "lucide-react";
import { api, CategoryRef, Site, StoreCategories, StoreCategory } from "../lib/api";
import { ErrorNote } from "./bits";

/** Readers that understand store categories. */
const SCOPED_ADAPTERS = ["shopify", "woocommerce"];

const toRef = (c: CategoryRef): CategoryRef => ({ id: c.id, slug: c.slug, name: c.name });
const sameIds = (a: CategoryRef[], b: CategoryRef[]) => a.length === b.length && a.every((x) => b.some((y) => y.id === x.id));
const products = (n: number, plus = false) => `${n.toLocaleString()}${plus ? "+" : ""} product${n === 1 && !plus ? "" : "s"}`;
const originOf = (url: string) => {
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
};

/** The saved choice: null = none saved (follow the URL), [] = whole store. */
export function savedCategories(config: Record<string, any> | undefined): CategoryRef[] | null {
  return Array.isArray(config?.categories) ? config!.categories.map(toRef) : null;
}

export function useStoreCategories(url: string, adapter: string) {
  return useQuery({
    queryKey: ["store-categories", adapter, url],
    queryFn: () => api.post<StoreCategories>("/api/stores/categories", { url, adapter }),
    enabled: !!url && SCOPED_ADAPTERS.includes(adapter),
    staleTime: 10 * 60_000,
    retry: false,
  });
}

/** Categories in tree order (parents first, children indented), with a searchable "Parent › Child" path. */
function ordered(cats: StoreCategory[]): (StoreCategory & { depth: number; path: string })[] {
  const byParent = new Map<string, StoreCategory[]>();
  const ids = new Set(cats.map((c) => c.id));
  for (const c of cats) {
    const p = c.parent && ids.has(c.parent) ? c.parent : "";
    byParent.set(p, [...(byParent.get(p) ?? []), c]);
  }
  const out: (StoreCategory & { depth: number; path: string })[] = [];
  const walk = (parent: string, depth: number, prefix: string) => {
    for (const c of (byParent.get(parent) ?? []).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = prefix ? `${prefix} › ${c.name}` : c.name;
      out.push({ ...c, depth, path });
      if (depth < 6) walk(c.id, depth + 1, path);
    }
  };
  walk("", 0, "");
  return out;
}

function Option({ name, checked, onSelect, title, hint }: { name: string; checked: boolean; onSelect: () => void; title: ReactNode; hint: string }) {
  return (
    <label className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${checked ? "border-ink bg-sunken/60" : "border-line hover:bg-sunken/40"}`}>
      <input type="radio" name={name} checked={checked} onChange={onSelect} className="mt-1 shrink-0 accent-[var(--ink)]" />
      <span className="min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
    </label>
  );
}

function CategoryList({ categories, selected, onToggle }: { categories: StoreCategory[]; selected: CategoryRef[]; onToggle: (c: StoreCategory) => void }) {
  const [q, setQ] = useState("");
  const [showEmpty, setShowEmpty] = useState(false);
  const tree = useMemo(() => ordered(categories), [categories]);
  const needle = q.trim().toLowerCase();
  const isPicked = (c: CategoryRef) => selected.some((s) => s.id === c.id);
  const empty = tree.filter((c) => c.count === 0).length;
  const shown = tree.filter((c) => (needle ? c.path.toLowerCase().includes(needle) : showEmpty || c.count !== 0 || isPicked(c)));
  return (
    <div className="space-y-2 rounded-lg border border-line p-3">
      {categories.length > 8 && (
        <input className="input" placeholder={`Search ${categories.length} categories`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search categories" />
      )}
      <ul className="max-h-72 space-y-0.5 overflow-auto" aria-label="Store categories">
        {shown.map((c) => (
          <li key={c.id}>
            <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-1 hover:bg-sunken/60" style={{ paddingLeft: needle ? undefined : `${0.375 + c.depth * 1.1}rem` }}>
              <input type="checkbox" checked={isPicked(c)} onChange={() => onToggle(c)} className="h-4 w-4 shrink-0 accent-[var(--ink)]" />
              <span className="min-w-0 flex-1 truncate text-sm" title={c.path}>
                {needle ? c.path : c.name}
              </span>
              {c.count != null && <span className="num text-xs text-muted">{c.count.toLocaleString()}</span>}
            </label>
          </li>
        ))}
        {!shown.length && <li className="px-1.5 py-2 text-sm text-muted">No categories match.</li>}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span>
          {selected.length ? `${selected.length} picked. Products in more than one are tracked once.` : "Nothing picked yet, so the whole store would be tracked."}
        </span>
        {!needle && empty > 0 && (
          <button type="button" className="underline hover:text-ink" onClick={() => setShowEmpty(!showEmpty)}>
            {showEmpty ? "Hide empty categories" : `Show ${empty} empty`}
          </button>
        )}
      </div>
    </div>
  );
}

type Mode = "url" | "choose" | "all";

/**
 * "What to track": just the category the pasted link points at (the default for a category link),
 * several chosen categories, or the whole store. `value` is what gets saved as config.categories:
 * null = nothing chosen (follow the link), [] = whole store.
 */
export function CategoryScope({
  url,
  adapter,
  value,
  onChange,
  urlCount,
}: {
  url: string;
  adapter: string;
  value: CategoryRef[] | null;
  onChange: (v: CategoryRef[] | null) => void;
  /** Products found when following the link as-is (from the add-site scan), if known. */
  urlCount?: number;
}) {
  const name = useId();
  const cats = useStoreCategories(url, adapter);
  const fromUrl = cats.data?.fromUrl ?? [];
  const hasUrlCategory = fromUrl.length > 0;
  const derived: Mode = value == null ? (hasUrlCategory ? "url" : "all") : !value.length ? "all" : hasUrlCategory && sameIds(value, fromUrl) ? "url" : "choose";
  const [picked, setPicked] = useState<Mode | null>(null);
  const mode = picked ?? derived;

  // The whole-store count is only needed (and only fetched) when the link points somewhere narrower.
  const needStoreCount = cats.isSuccess && !!cats.data.supported && (hasUrlCategory || urlCount == null);
  const storeCount = useQuery({
    queryKey: ["store-count", adapter, originOf(url)],
    queryFn: () => api.post<{ count: number | null; complete: boolean }>("/api/stores/count", { url, adapter }),
    enabled: needStoreCount,
    staleTime: 10 * 60_000,
    retry: false,
  });

  if (!SCOPED_ADAPTERS.includes(adapter)) return null;
  if (cats.isLoading) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted">
        <LoaderCircle size={14} className="animate-spin motion-reduce:animate-none" /> Reading the store's categories…
      </p>
    );
  }
  if (cats.isError || !cats.data?.supported || (!cats.data.categories.length && !hasUrlCategory)) return null;

  const urlName = fromUrl.map((c) => c.name).join(" + ");
  const listedCount = fromUrl.reduce((s, c) => s + (c.count ?? 0), 0);
  const justCount = urlCount ?? (fromUrl.every((c) => c.count != null) ? listedCount : null);
  const wholeCount = !hasUrlCategory && urlCount != null ? urlCount : storeCount.data?.count ?? null;
  const wholeLabel = (
    <>
      Track the whole store{" "}
      <span className="font-normal text-muted">
        {wholeCount != null ? `(${products(wholeCount, storeCount.data?.complete === false && wholeCount === storeCount.data?.count)})` : storeCount.isFetching ? "(counting…)" : ""}
      </span>
    </>
  );
  const selected = value ?? fromUrl.map(toRef);
  const choose = () => {
    setPicked("choose");
    onChange(value ?? fromUrl.map(toRef));
  };

  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-medium">What to track</legend>
      {hasUrlCategory && (
        <Option
          name={name}
          checked={mode === "url"}
          onSelect={() => {
            setPicked("url");
            onChange(fromUrl.map(toRef));
          }}
          title={
            <>
              Track just {urlName} {justCount != null && <span className="font-normal text-muted">({products(justCount)})</span>}
            </>
          }
          hint="Alerts only for this section: restocks, price drops and anything new added to it."
        />
      )}
      {!hasUrlCategory && (
        <Option
          name={name}
          checked={mode === "all"}
          onSelect={() => {
            setPicked("all");
            onChange(value == null ? null : []);
          }}
          title={wholeLabel}
          hint="Every product, with an alert for anything new the store adds."
        />
      )}
      <Option
        name={name}
        checked={mode === "choose"}
        onSelect={choose}
        title={hasUrlCategory ? "Choose categories…" : "Only some categories…"}
        hint="Pick several sections, like a few brands or product types."
      />
      {mode === "choose" && (
        <CategoryList
          categories={cats.data.categories.length ? cats.data.categories : fromUrl}
          selected={selected}
          onToggle={(c) => onChange(selected.some((s) => s.id === c.id) ? selected.filter((s) => s.id !== c.id) : [...selected, toRef(c)])}
        />
      )}
      {hasUrlCategory && (
        <Option
          name={name}
          checked={mode === "all"}
          onSelect={() => {
            setPicked("all");
            onChange([]);
          }}
          title={wholeLabel}
          hint="Everything the store sells, e.g. to follow a brand's full catalogue."
        />
      )}
    </fieldset>
  );
}

function describe(c: CategoryRef[]): string {
  if (!c.length) return "the whole store";
  if (c.length === 1) return `just ${c[0].name}`;
  if (c.length <= 3) return c.map((x) => x.name).join(", ");
  return `${c.length} categories (${c.slice(0, 2).map((x) => x.name).join(", ")}, …)`;
}

/** Site page: shows what's tracked and lets the user change the categories later. */
export function TrackingScope({ site }: { site: Site }) {
  const qc = useQueryClient();
  const cats = useStoreCategories(site.url, site.adapter);
  const saved = savedCategories(site.config);
  const [draft, setDraft] = useState<CategoryRef[] | null | undefined>(undefined);
  const editing = draft !== undefined;
  const save = useMutation({
    mutationFn: async (categories: CategoryRef[]) => {
      await api.patch(`/api/sites/${site.id}`, { config: { ...site.config, categories } });
      void api.post(`/api/sites/${site.id}/check`).finally(() => qc.invalidateQueries());
    },
    onSuccess: () => {
      setDraft(undefined);
      qc.invalidateQueries();
    },
  });
  if (!SCOPED_ADAPTERS.includes(site.adapter) || !cats.data?.supported) return null;
  if (!cats.data.categories.length && !cats.data.fromUrl.length) return null;
  const current = saved ?? cats.data.fromUrl.map(toRef);
  const next = draft ?? cats.data.fromUrl.map(toRef);
  const changed = editing && !(next.length === current.length && sameIds(next, current));

  return (
    <div className="mb-4 rounded-lg border border-line px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex items-center gap-2">
          <FolderTree size={16} className="shrink-0 text-muted" />
          <span>
            Tracking <strong>{describe(current)}</strong>
          </span>
        </span>
        {!editing && (
          <button className="btn" onClick={() => setDraft(saved)}>
            Change
          </button>
        )}
      </div>
      {save.isSuccess && !editing && (
        <p className="mt-2 text-xs text-muted">Saved. Checking now; products the change adds or leaves out won't trigger alerts.</p>
      )}
      {editing && (
        <div className="mt-4 max-w-xl space-y-3">
          <CategoryScope url={site.url} adapter={site.adapter} value={draft ?? null} onChange={setDraft} />
          <p className="text-xs text-muted">
            Products you stop tracking are set aside quietly (their history is kept), and products the change brings in are recorded without
            "new product" alerts. After that, alerts work as usual.
          </p>
          <ErrorNote error={save.error} />
          <div className="flex gap-2">
            <button className="btn btn-primary" disabled={!changed || save.isPending} onClick={() => save.mutate(next)}>
              Save and check now
            </button>
            <button className="btn" onClick={() => setDraft(undefined)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
