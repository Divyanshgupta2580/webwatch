interface Line {
  type: "add" | "del" | "same" | "gap";
  text: string;
}

export function DiffView({ lines }: { lines: Line[] }) {
  if (!lines?.length) return <p className="text-muted">No text differences recorded.</p>;
  return (
    <div className="overflow-hidden rounded-lg border border-line text-sm">
      {lines.map((l, i) => {
        if (l.type === "gap") return <div key={i} className="bg-sunken px-4 py-1 text-xs text-muted">unchanged lines hidden</div>;
        const style =
          l.type === "add" ? "bg-drop/12 text-ink" : l.type === "del" ? "bg-rise/10 text-muted line-through decoration-rise/50" : "text-muted";
        const mark = l.type === "add" ? "+" : l.type === "del" ? "−" : " ";
        return (
          <div key={i} className={`flex gap-3 px-4 py-1 ${style}`}>
            <span className={`w-3 shrink-0 select-none font-bold ${l.type === "add" ? "text-drop" : "text-rise"}`} aria-hidden>
              {mark}
            </span>
            <span className="min-w-0 break-words">
              <span className="sr-only">{l.type === "add" ? "Added: " : l.type === "del" ? "Removed: " : ""}</span>
              {l.text}
            </span>
          </div>
        );
      })}
    </div>
  );
}
