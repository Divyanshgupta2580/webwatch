/**
 * Keeps the VM's memory use at or above KEEPALIVE_PERCENT (default 25%), so Oracle never sees it as idle.
 *
 * Oracle reclaims an Always Free VM only when CPU, network AND memory use all stay under 20% for 7 days, so holding
 * memory above that line is enough. This uses no CPU: it holds just enough RAM to top up whatever WebWatch and the
 * system already use, and gives it back when they need more. It re-checks every few minutes.
 *
 * /proc/meminfo inside a container shows the whole VM's memory, which is what Oracle measures.
 */
import fs from "node:fs";

const MB = 1024 * 1024;
export const CHUNK = 64 * MB;

/**
 * How many chunks to hold so the VM's used memory reaches `percent` of total.
 * `used` includes what we already hold, so that is subtracted to see what everything else uses.
 */
export function chunksWanted({ totalBytes, availableBytes, heldBytes, percent }) {
  const usedByOthers = Math.max(0, totalBytes - availableBytes - heldBytes);
  const target = (totalBytes * percent) / 100;
  return Math.max(0, Math.ceil((target - usedByOthers) / CHUNK));
}

export function readMeminfo(text = fs.readFileSync("/proc/meminfo", "utf8")) {
  const kb = (key) => Number(text.match(new RegExp(`^${key}:\\s+(\\d+) kB`, "m"))?.[1] ?? NaN) * 1024;
  return { totalBytes: kb("MemTotal"), availableBytes: kb("MemAvailable") };
}

function main() {
  const percent = Math.min(80, Math.max(0, Number(process.env.KEEPALIVE_PERCENT ?? 25)));
  const everyMs = 5 * 60_000;
  /** @type {Buffer[]} */
  const held = [];

  const adjust = () => {
    const mem = readMeminfo();
    const want = chunksWanted({ ...mem, heldBytes: held.length * CHUNK, percent });
    if (want === held.length) return;
    // Filled with non-zero bytes so every page is really in RAM (zero pages can be shared and not counted).
    while (held.length < want) held.push(Buffer.alloc(CHUNK, 0xa5));
    if (held.length > want) {
      held.length = want;
      globalThis.gc?.(); // return the dropped chunks to the OS now rather than whenever the GC next runs
    }
    console.log(
      `holding ${(held.length * CHUNK) / MB} MB so memory use stays at ${percent}% of ${Math.round(mem.totalBytes / MB)} MB`,
    );
  };

  adjust();
  setInterval(adjust, everyMs);
  const stop = () => process.exit(0);
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
