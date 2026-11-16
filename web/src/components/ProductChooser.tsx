import { useEffect, useMemo, useState } from "react";
import { InfiniteData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ProductFacets, ProductPage } from "../lib/api";
import { priceRange } from "../lib/format";
import { Loading, Stock, Thumb } from "./bits";

const PAGE = 100;

function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/**
 * Pick which products of a site to watch. Every tick is saved immediately, and bulk actions
 * apply server-side to everything matching the current filters, so this scales to big stores.
 */
export function ProductChooser({ siteId, onFirstUntick, live }: { siteId: number; onFirstUntick?: () => void; live?: boolean }) {
  // While the first check is still reading the store, poll so new products show up as they're saved.
  const refetchInterval = live ? 2000 : false;
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [stock, setStock] = useState("active");
  const [show, setShow] = useState<"" | "1" | "0">("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [untickedOnce, setUntickedOnce] = useState(false);
  const dq = useDebounced(q);
  const dMin = useDebounced(minPrice);
  const dMax = useDebounced(maxPrice);

  const filter = useMemo(
    () => ({ filter: stock, q: dq, type, watched: show, min_price: dMin, max_price: dMax }),
    [stock, dq, type, show, dMin, dMax],
  );
  const qs = new URLSearchParams(Object.entries(filter).filter(([, v]) => v !== "") as [string, string][]).toString();
  const key = ["chooser", siteId, qs];
  const facets = useQuery({ queryKey: ["facets", siteId], queryFn: () => api.get<ProductFacets>(`/api/sites/${siteId}/product-facets`), refetchInterval });
  const list = useInfiniteQuery({
    queryKey: key,
    queryFn: ({ pageParam }) => api.get<ProductPage>(`/api/sites/${siteId}/products?${qs}&limit=${PAGE}&offset=${pageParam}`),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (all.length * PAGE < last.total ? all.length * PAGE : undefined),
    refetchInterval,
  });

  const afterChange = () => {
    qc.invalidateQueries({ queryKey: ["facets", siteId] });
    qc.invalidateQueries({ queryKey: ["site", siteId] });
    qc.invalidateQueries({ queryKey: ["products", siteId] });
  };
  const toggle = useMutation({
    mutationFn: ({ id, watched }: { id: number; watched: boolean }) => api.post(`/api/sites/${siteId}/products/watch`, { ids: [id], watched }),
    onMutate: ({ id, watched }) => {
      // An in-flight background refresh must not undo the tick.
      void qc.cancelQueries({ queryKey: key });
      // optimistic tick
      qc.setQueryData<InfiniteData<ProductPage>>(key, (d) =>
        d && { ...d, pages: d.pages.map((p) => ({ ...p, items: p.items.map((it) => (it.id === id ? { ...it, watched } : it)) })) },
      );
      if (!watched && !untickedOnce) {
        setUntickedOnce(true);
        onFirstUntick?.();
      }
    },
    onSettled: afterChange,
  });
  const bulk = useMutation({
    mutationFn: (watched: boolean) => api.post(`/api/sites/${siteId}/products/watch`, { watched, filter }),
    onSuccess: (_d, watched) => {
      if (!watched && !untickedOnce) {
        setUntickedOnce(true);
        onFirstUntick?.();
      }
      qc.invalidateQueries({ queryKey: ["chooser", siteId] });
      afterChange();
    },
  });

  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const matching = list.data?.pages[0]?.total ?? 0;
  const f = facets.data;
  const filtered = !!(dq || type || stock !== "active" || show || dMin || dMax);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <p className="text-lg">
          Watching <strong className="num">{(f?.watched ?? 0).toLocaleString()}</strong> of <span className="num">{(f?.total ?? 0).toLocaleString()}</span> products
        </p>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={() => bulk.mutate(true)} disabled={bulk.isPending || !matching}>
            {filtered ? `Watch these ${matching.toLocaleString()}` : "Watch all"}
          </button>
          <button className="btn" onClick={() => bulk.mutate(false)} disabled={bulk.isPending || !matching}>
            {filtered ? `Unwatch these ${matching.toLocaleString()}` : "Watch none"}
          </button>
        </div>
      </div>

      <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto_auto]">
        <input className="input" placeholder="Search names, types, tags" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search products" />
        {!!f?.types.length && (
          <select className="input lg:w-48" value={type} onChange={(e) => setType(e.target.value)} aria-label="Product type">
            <option value="">All types</option>
            {f.types.map((t) => (
              <option key={t.name} value={t.name}>
                {t.name} ({t.count})
              </option>
            ))}
          </select>
        )}
        <select className="input lg:w-36" value={stock} onChange={(e) => setStock(e.target.value)} aria-label="Stock">
          <option value="active">Any stock</option>
          <option value="in_stock">In stock</option>
          <option value="out_of_stock">Sold out</option>
          <option value="new">New this week</option>
        </select>
        <select className="input lg:w-40" value={show} onChange={(e) => setShow(e.target.value as any)} aria-label="Watched or not">
          <option value="">Watched and not</option>
          <option value="1">Watched only</option>
          <option value="0">Not watched only</option>
        </select>
        <div className="flex items-center gap-1.5">
          <input className="input num w-24" inputMode="decimal" placeholder="Min $" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} aria-label="Minimum price" />
          <span className="text-muted">to</span>
          <input className="input num w-24" inputMode="decimal" placeholder="Max $" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} aria-label="Maximum price" />
        </div>
      </div>

      {list.isLoading ? (
        <Loading />
      ) : !items.length ? (
        <p className="py-10 text-center text-muted">No products match these filters.</p>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((p) => (
            <li key={p.id}>
              <label className={`flex cursor-pointer items-center gap-3 py-2.5 hover:bg-sunken/50 ${p.watched ? "" : "opacity-60"}`}>
                <input
                  type="checkbox"
                  className="h-5 w-5 shrink-0 accent-[var(--ink)]"
                  checked={p.watched}
                  onChange={(e) => toggle.mutate({ id: p.id, watched: e.target.checked })}
                />
                <Thumb src={p.image} className="h-11 w-11" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{p.title}</span>
                  <span className="block truncate text-xs text-muted">
                    {[p.product_type, (p.variant_count ?? 0) > 1 ? `${p.variant_count} options` : ""].filter(Boolean).join(", ")}
                  </span>
                </span>
                <span className="text-right">
                  <span className="num block text-sm font-semibold">{priceRange(p.price, p.price_max, p.currency)}</span>
                  <Stock available={p.available} />
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {list.hasNextPage && (
        <div className="pt-4 text-center">
          <button className="btn" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>
            Show more ({(matching - items.length).toLocaleString()} left)
          </button>
        </div>
      )}
    </div>
  );
}
