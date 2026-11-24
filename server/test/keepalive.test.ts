import { describe, expect, it } from "vitest";
// @ts-ignore plain .mjs helper from the Oracle deploy folder (no type declarations)
import { CHUNK, chunksWanted, readMeminfo } from "../../deploy/oracle/keepalive.mjs";

const GB = 1024 ** 3;

describe("Oracle keep-alive memory sizing", () => {
  it("tops up to the target when the VM is nearly idle", () => {
    // 12 GB VM, 1 GB used -> needs 2 GB more for 25%.
    const n = chunksWanted({ totalBytes: 12 * GB, availableBytes: 11 * GB, heldBytes: 0, percent: 25 });
    expect(n * CHUNK).toBeGreaterThanOrEqual(2 * GB);
    expect(n * CHUNK).toBeLessThan(2 * GB + CHUNK);
  });

  it("counts what it already holds as its own, so it doesn't keep growing", () => {
    const first = chunksWanted({ totalBytes: 12 * GB, availableBytes: 11 * GB, heldBytes: 0, percent: 25 });
    const held = first * CHUNK;
    const again = chunksWanted({ totalBytes: 12 * GB, availableBytes: 11 * GB - held, heldBytes: held, percent: 25 });
    expect(again).toBe(first);
  });

  it("lets go when WebWatch itself uses enough memory", () => {
    const held = 2 * GB;
    // Others now use 4 GB (over 25% of 12 GB) on top of what we hold.
    expect(chunksWanted({ totalBytes: 12 * GB, availableBytes: 12 * GB - 4 * GB - held, heldBytes: held, percent: 25 })).toBe(0);
  });

  it("reads /proc/meminfo", () => {
    const m = readMeminfo("MemTotal:       12000000 kB\nMemFree:  100 kB\nMemAvailable:   9000000 kB\n");
    expect(m).toEqual({ totalBytes: 12000000 * 1024, availableBytes: 9000000 * 1024 });
  });
});
