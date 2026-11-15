import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ProductDetail } from "../lib/api";
import { money } from "../lib/format";

/** Step chart: a price holds until the next observed change, then extends to "now". */
export function PriceChart({ product }: { product: ProductDetail }) {
  const points = product.history.filter((h) => h.price != null).map((h) => ({ t: new Date(h.at).getTime(), price: h.price! }));
  if (!points.length) return <p className="py-10 text-center text-muted">No price data for this product.</p>;
  if (!product.removed_at) points.push({ t: Date.now(), price: points[points.length - 1].price });
  const fmtDay = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });

  return (
    <div className="h-64 w-full" role="img" aria-label={`Price history from ${fmtDay(points[0].t)} to now`}>
      <ResponsiveContainer>
        <AreaChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="pfill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--ink)" stopOpacity={0.14} />
              <stop offset="100%" stopColor="var(--ink)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--line)" vertical={false} />
          <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={fmtDay} stroke="var(--muted)" fontSize={12} tickLine={false} axisLine={false} minTickGap={40} />
          <YAxis dataKey="price" tickFormatter={(v) => money(v, product.currency)} stroke="var(--muted)" fontSize={12} width={72} tickLine={false} axisLine={false} domain={["auto", "auto"]} />
          <Tooltip
            contentStyle={{ background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, color: "var(--ink)" }}
            labelFormatter={(t) => new Date(Number(t)).toLocaleString()}
            formatter={(v) => [money(Number(v), product.currency), "Price"]}
          />
          <Area type="stepAfter" dataKey="price" stroke="var(--ink)" strokeWidth={2} fill="url(#pfill)" dot={{ r: 3, fill: "var(--tag)", stroke: "var(--ink)" }} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
