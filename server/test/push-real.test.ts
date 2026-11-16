/** Uses the real web-push library (no mocks) so import/shape mismatches fail here, not in production. */
import { describe, expect, it } from "vitest";
import { openDb, setDb } from "../src/db/index.js";
import { getVapid, resetVapidCache } from "../src/notify/push.js";

describe("web-push integration", () => {
  it("generates and persists real VAPID keys", () => {
    setDb(openDb(":memory:"));
    resetVapidCache();
    const a = getVapid();
    expect(a.publicKey).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    resetVapidCache();
    expect(getVapid()).toEqual(a); // read back from the settings table
  });
});
