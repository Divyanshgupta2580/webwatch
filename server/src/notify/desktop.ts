/**
 * Desktop notifications.
 *
 * On Windows we drive SnoreToast (bundled with node-notifier) directly, because node-notifier
 * reports most failures as success. Windows silently hides toasts from an app ID that has no
 * Start-menu shortcut, so on first use we register "WebWatch" (a per-user Start-menu entry that
 * opens the dashboard).
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { ROOT_DIR } from "../config.js";
import { log } from "../log.js";

export const APP_ID = "WebWatch.Monitor";
const SHORTCUT = "WebWatch.lnk";
const require = createRequire(import.meta.url);

export interface DesktopMessage {
  title: string;
  message: string;
  /** Opened when the notification is clicked. */
  url?: string;
}

/** Result of running SnoreToast. `running` = still open after the grace period, i.e. it is on screen. */
export interface RunResult {
  code: number | null;
  running: boolean;
  stderr: string;
}
export type Runner = (exe: string, args: string[]) => Promise<RunResult>;

/** Turn a SnoreToast exit code into success or a helpful error. */
export function interpretExit(r: RunResult): { ok: true } | { ok: false; error: string } {
  // SnoreToast prints this and still exits 0 when Windows blocks the app (verified on Windows 11).
  if (/notifications are disabled/i.test(r.stderr)) {
    const reason = r.stderr.match(/Reason:\s*(\w+)/)?.[1];
    return {
      ok: false,
      error:
        reason === "DisabledForApplication"
          ? "Notifications for WebWatch are turned off. Turn them on in Settings → System → Notifications → WebWatch."
          : reason === "DisabledByGroupPolicy"
            ? "Notifications are disabled by a Windows policy on this computer."
            : "Windows notifications are turned off. Turn them on in Settings → System → Notifications.",
    };
  }
  if (r.running) return { ok: true };
  switch (r.code) {
    case 0: // shown and activated
    case 2: // dismissed by the user
    case 3: // timed out (was shown)
    case 4:
    case 5:
      return { ok: true };
    case 1:
      return {
        ok: false,
        error:
          "Windows hid the notification. Check Settings → System → Notifications: notifications must be on, Do Not Disturb off, and \"WebWatch\" allowed.",
      };
    case -1:
    case 4294967295: // -1 as an unsigned exit code
      return { ok: false, error: `Windows refused to show the notification${r.stderr ? `: ${r.stderr.trim()}` : "."}` };
    default:
      return { ok: false, error: `Notification helper exited with code ${r.code}${r.stderr ? `: ${r.stderr.trim()}` : ""}` };
  }
}

function snoreToastPath(): string {
  const pkg = path.dirname(require.resolve("node-notifier/package.json"));
  const exe = os.arch() === "ia32" ? "snoretoast-x86.exe" : "snoretoast-x64.exe";
  return path.join(pkg, "vendor", "snoreToast", exe);
}

/** Spawn and wait up to `graceMs`; a toast that is still up after that counts as shown. */
export const defaultRunner: Runner = (exe, args, graceMs = 1500) =>
  new Promise((resolve) => {
    let stderr = "";
    let settled = false;
    const child = spawn(exe, args, { windowsHide: true });
    child.stderr.on("data", (d) => (stderr += d));
    child.stdout.on("data", (d) => (stderr += d));
    const done = (r: RunResult) => {
      if (settled) return;
      settled = true;
      resolve(r);
    };
    child.on("error", (e) => done({ code: -1, running: false, stderr: e.message }));
    child.on("exit", (code) => done({ code, running: false, stderr }));
    setTimeout(() => done({ code: null, running: true, stderr }), graceMs);
  });

function startMenuDir() {
  return path.join(process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"), "Microsoft", "Windows", "Start Menu", "Programs");
}

let registered: Promise<boolean> | null = null;

/** Create the Start-menu shortcut that carries our app ID (once). */
export function ensureRegistered(run: Runner = defaultRunner): Promise<boolean> {
  if (registered) return registered;
  registered = (async () => {
    if (fs.existsSync(path.join(startMenuDir(), SHORTCUT))) return true;
    // Clicking the Start-menu entry runs the launcher, which opens the dashboard (or starts WebWatch).
    const launcher = path.join(ROOT_DIR, "start-webwatch.bat");
    const target = fs.existsSync(launcher) ? launcher : process.execPath;
    const r = await run(snoreToastPath(), ["-install", SHORTCUT, target, APP_ID]);
    const ok = r.code === 0 || fs.existsSync(path.join(startMenuDir(), SHORTCUT));
    if (!ok) log.warn(`Could not register the WebWatch notification app ID (code ${r.code}). Falling back to the default.`);
    else log.info("Registered WebWatch for Windows notifications (Start menu entry \"WebWatch\").");
    return ok;
  })();
  return registered;
}

/** Listen on a named pipe so a click on the toast opens the link (the product or store page). */
function listenForClick(url: string): string {
  const pipe = `\\\\.\\pipe\\webwatch-${process.pid}-${Date.now()}`;
  const server = net.createServer((sock) => {
    sock.on("data", (d) => {
      const msg = d.toString("utf16le") + d.toString();
      if (/activate/i.test(msg) && !/dismiss|timeout/i.test(msg)) {
        // Opens the link in the default browser without a shell, so "&" in a store's product URL can't be read
        // as a command (cmd /c start would). explorer.exe is no good either: links with a query string open a
        // File Explorer window instead.
        spawn("rundll32.exe", ["url.dll,FileProtocolHandler", url], { windowsHide: true, detached: true }).unref();
      }
      server.close();
    });
  });
  server.on("error", () => undefined);
  server.listen(pipe);
  setTimeout(() => server.close(), 10 * 60_000).unref();
  return pipe;
}

function iconPath(): string | undefined {
  const p = path.join(ROOT_DIR, "server", "assets", "icon.png");
  return fs.existsSync(p) ? p : undefined;
}

export async function showDesktopNotification(msg: DesktopMessage, run: Runner = defaultRunner): Promise<void> {
  if (process.platform !== "win32") return showWithNodeNotifier(msg);
  const useOwnId = await ensureRegistered(run);
  const args = ["-t", msg.title, "-m", msg.message || " ", "-d", "long"];
  if (useOwnId) args.push("-appID", APP_ID);
  const icon = iconPath();
  if (icon) args.push("-p", icon);
  if (msg.url && run === defaultRunner) args.push("-pipeName", listenForClick(msg.url));
  const res = interpretExit(await run(snoreToastPath(), args));
  if (!res.ok) throw new Error(res.error);
}

async function showWithNodeNotifier(msg: DesktopMessage) {
  const { default: notifier } = await import("node-notifier");
  await new Promise<void>((resolve, reject) =>
    notifier.notify({ title: msg.title, message: msg.message, open: msg.url, wait: false } as any, (err: Error | null) =>
      err ? reject(err) : resolve(),
    ),
  );
}
