import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Variant } from "../lib/api";
import { money } from "../lib/format";

const SLOTS = 8;
const slotColor = (slot: number) => `var(--series-${slot + 1})`;

/**
 * One step line per variant. At most 8 lines at once (one per categorical colour);
 * colours stay attached to a variant while it is shown, so toggling never repaints others.
 */
export function VariantChart({ variants, currency }: { variants: Variant[]; currency: string | null }) {
  const live = variants.filter((v) => v.history.some((h) => h.price != null));
  // variant id -> colour slot
  const [slots, setSlots] = useState<Map<number, number>>(() => new Map(live.slice(0, SLOTS).map((v, i) => [v.id, i])));

  const toggle = (id: number) =>
    setSlots((prev) => {
      const next = new Map(prev);
      if (next.has(id)) next.delete(id);
      else {
        const used = new Set(next.values());
        const free = [...Array(SLOTS).keys()].find((s) => !used.has(s));
        if (free === undefined) return prev; // all 8 colours in use
        next.set(id, free);
      }
      return next;
    });

  const shown = live.filter((v) => slots.has(v.id));
  const data = useMemo(() => {
    const times = [...new Set(shown.flatMap((v) => v.history.map((h) => new Date(h.at).getTime())))].sort((a, b) => a - b);
    if (!times.length) return [];
    times.push(Date.now());
    return times.map((t) => {
      const row: Record<string, number | null> = { t };
      for (const v of shown) {
        // carry the last known price forward (it held until the next observed change)
        let p: number | null = null;
        for (const h of v.history) {
          if (new Date(h.at).getTime() <= t) p = h.price ?? p;
          else break;
        }
        row[`v${v.id}`] = v.removed_at && t > new Date(v.removed_at).getTime() ? null : p;
      }
      return row;
    });
  }, [slots, variants]); // eslint-disable-line react-hooks/exhaustive-deps

  const fmtDay = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const full = slots.size >= SLOTS;

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Choose which options to chart">
        {live.map((v) => {
          const slot = slots.get(v.id);
          const on = slot !== undefined;
          return (
            <button
              key={v.id}
              onClick={() => toggle(v.id)}
              aria-pressed={on}
              disabled={!on && full}
              title={!on && full ? "Up to 8 options can be charted at once" : undefined}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-sm ${
                on ? "border-ink/30 bg-surface text-ink" : "border-line text-muted"
              } disabled:opacity-50`}
            >
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ background: on ? slotColor(slot!) : "transparent", border: on ? "none" : "1.5px solid var(--muted)" }}
                aria-hidden
              />
              {v.title}
            </button>
          );
        })}
      </div>
      {!shown.length ? (
        <p className="py-10 text-center text-muted">Pick an option above to chart its price.</p>
      ) : (
        <div className="h-72 w-full" role="img" aria-label={`Price history for ${shown.map((v) => v.title).join(", ")}`}>
          <ResponsiveContainer>
            <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--line)" vertical={false} />
              <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={fmtDay} stroke="var(--muted)" fontSize={12} tickLine={false} axisLine={false} minTickGap={40} />
              <YAxis tickFormatter={(v) => money(v, currency)} stroke="var(--muted)" fontSize={12} width={72} tickLine={false} axisLine={false} domain={["auto", "auto"]} />
              <Tooltip
                contentStyle={{ background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 8, color: "var(--ink)" }}
                itemStyle={{ color: "var(--ink)" }}
                cursor={{ stroke: "var(--muted)", strokeDasharray: "3 3" }}
                labelFormatter={(t) => new Date(Number(t)).toLocaleString()}
                formatter={(val, key) => {
                  const v = shown.find((x) => `v${x.id}` === key);
                  return [money(Number(val), currency), v?.title ?? ""];
                }}
              />
              {shown.map((v) => (
                <Line
                  key={v.id}
                  type="stepAfter"
                  dataKey={`v${v.id}`}
                  stroke={slotColor(slots.get(v.id)!)}
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4, stroke: "var(--surface)", strokeWidth: 2 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
