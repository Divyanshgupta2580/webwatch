import { Link, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { api, ProductDetail as ProductDetailT } from "../lib/api";
import { EventList } from "../components/EventItem";
import { PriceChart } from "../components/PriceChart";
import { ErrorNote, Loading, Stock } from "../components/bits";
import { dateTime, money, timeAgo } from "../lib/format";

export function ProductDetail() {
  const id = Number(useParams().id);
  const { data: p, isLoading, error } = useQuery({ queryKey: ["product", id], queryFn: () => api.get<ProductDetailT>(`/api/products/${id}`) });
  if (isLoading) return <Loading />;
  if (!p) return <ErrorNote error={error ?? "Product not found"} />;

  const stockChanges = p.history.filter((h, i, a) => i === 0 || h.available !== a[i - 1].available || h.quantity !== a[i - 1].quantity);

  return (
    <>
      <Link to={`/sites/${p.site_id}`} className="text-sm font-medium text-muted hover:text-ink">
        {p.site_name}
      </Link>
      <div className="mb-8 mt-2 grid gap-6 md:grid-cols-[14rem_1fr]">
        <div className="aspect-square overflow-hidden rounded-xl border border-line bg-surface">
          {p.image && <img src={p.image} alt="" className="h-full w-full object-contain" />}
        </div>
        <div className="min-w-0">
          <h1 className="text-3xl font-extrabold tracking-tight" style={{ fontStretch: "110%" }}>
            {p.title}
          </h1>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <span className="price-tag text-xl">{money(p.price, p.currency)}</span>
            {p.compare_at_price && p.compare_at_price > (p.price ?? 0) && <s className="num text-muted">{money(p.compare_at_price, p.currency)}</s>}
            <Stock available={p.available} quantity={p.quantity} />
            {p.removed_at && <span className="rounded-md bg-sunken px-2 py-0.5 text-sm text-muted">Removed {timeAgo(p.removed_at)}</span>}
          </div>
          {p.priceStats && (
            <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-2 text-sm">
              <div>
                <dt className="text-muted">Lowest seen</dt>
                <dd className="num font-semibold text-drop">{money(p.priceStats.min, p.currency)}</dd>
              </div>
              <div>
                <dt className="text-muted">Highest seen</dt>
                <dd className="num font-semibold text-rise">{money(p.priceStats.max, p.currency)}</dd>
              </div>
              <div>
                <dt className="text-muted">When first seen</dt>
                <dd className="num font-semibold">{money(p.priceStats.first, p.currency)}</dd>
              </div>
              <div>
                <dt className="text-muted">Tracked since</dt>
                <dd className="font-semibold">{dateTime(p.first_seen_at)}</dd>
              </div>
            </dl>
          )}
          {p.url && (
            <a href={p.url} target="_blank" rel="noreferrer" className="btn mt-5">
              <ExternalLink size={15} /> Open in store
            </a>
          )}
        </div>
      </div>

      <section className="panel mb-6 p-5">
        <h2 className="mb-4 text-lg font-bold">Price history</h2>
        <PriceChart product={p} />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {p.variants && (
          <section className="panel p-5">
            <h2 className="mb-3 text-lg font-bold">Variants</h2>
            <ul className="divide-y divide-line">
              {p.variants.map((v) => (
                <li key={v.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="truncate">{v.title}</span>
                  <span className="flex items-center gap-3">
                    <span className="num text-sm font-semibold">{money(v.price, p.currency)}</span>
                    <Stock available={v.available} quantity={v.quantity} />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="panel p-5">
          <h2 className="mb-3 text-lg font-bold">Availability over time</h2>
          <ul className="space-y-1.5 text-sm">
            {stockChanges.map((h) => (
              <li key={h.at} className="flex justify-between gap-3">
                <span className="text-muted">{dateTime(h.at)}</span>
                <Stock available={h.available} quantity={h.quantity} />
              </li>
            ))}
          </ul>
          {p.quantity == null && <p className="mt-3 text-xs text-muted">This store doesn't publish exact stock counts, so only in-stock or sold-out is tracked.</p>}
        </section>
        <section className="panel px-5 pt-4 lg:col-span-2">
          <h2 className="text-lg font-bold">Changes</h2>
          <EventList events={p.events} showSite={false} empty="No changes recorded for this product yet." />
        </section>
      </div>
    </>
  );
}
