import { describe, expect, it } from "vitest";
import { interpretExit } from "../src/notify/desktop.js";

describe("desktop notification exit codes", () => {
  it("treats a toast still on screen as shown", () => {
    expect(interpretExit({ code: null, running: true, stderr: "" })).toEqual({ ok: true });
  });
  it.each([0, 2, 3])("code %i means the toast was shown", (code) => {
    expect(interpretExit({ code, running: false, stderr: "" }).ok).toBe(true);
  });
  it("reports 'hidden' (unregistered app or Do Not Disturb) as a failure", () => {
    const r = interpretExit({ code: 1, running: false, stderr: "" });
    expect(r.ok).toBe(false);
    expect((r as any).error).toMatch(/hid the notification/);
  });
  it("catches 'Notifications are disabled' even though SnoreToast exits 0", () => {
    const out = "Notifications are disabled\nReason: DisabledForUser Please make sure that the app id is set correctly.";
    expect(interpretExit({ code: 0, running: false, stderr: out }).ok).toBe(false);
    const app = interpretExit({ code: 0, running: false, stderr: "Notifications are disabled\nReason: DisabledForApplication" });
    expect((app as any).error).toMatch(/Notifications → WebWatch/);
  });
  it("reports failures, including unsigned -1", () => {
    expect(interpretExit({ code: -1, running: false, stderr: "boom" })).toEqual({ ok: false, error: "Windows refused to show the notification: boom" });
    expect(interpretExit({ code: 4294967295, running: false, stderr: "" }).ok).toBe(false);
    expect(interpretExit({ code: 7, running: false, stderr: "" }).ok).toBe(false);
  });
});
