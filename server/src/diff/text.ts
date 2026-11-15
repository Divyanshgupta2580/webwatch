import { diffLines } from "diff";

export interface DiffLine {
  type: "add" | "del" | "same" | "gap";
  text: string;
}

/** Line diff with a few lines of context around each change (like `git diff`). */
export function textDiff(before: string, after: string, context = 2): {
  lines: DiffLine[];
  added: number;
  removed: number;
} {
  const raw: DiffLine[] = [];
  let added = 0;
  let removed = 0;
  for (const part of diffLines(before, after)) {
    const lines = part.value.replace(/\n$/, "").split("\n");
    for (const text of lines) {
      if (part.added) {
        raw.push({ type: "add", text });
        added++;
      } else if (part.removed) {
        raw.push({ type: "del", text });
        removed++;
      } else raw.push({ type: "same", text });
    }
  }
  const keep = new Array(raw.length).fill(false);
  raw.forEach((l, i) => {
    if (l.type === "same") return;
    for (let j = Math.max(0, i - context); j <= Math.min(raw.length - 1, i + context); j++) keep[j] = true;
  });
  const lines: DiffLine[] = [];
  let gap = false;
  raw.forEach((l, i) => {
    if (keep[i]) {
      lines.push(l);
      gap = false;
    } else if (!gap) {
      lines.push({ type: "gap", text: "…" });
      gap = true;
    }
  });
  return { lines: lines.slice(0, 400), added, removed };
}
