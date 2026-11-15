import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Upload } from "lucide-react";
import { api, Settings as SettingsT, SystemInfo } from "../lib/api";
import { PageHeader } from "../components/Layout";
import { ErrorNote, Loading, Toggle } from "../components/bits";

const NUMBER_FIELDS: [string, string, string][] = [
  ["defaultIntervalMinutes", "Default check interval (minutes)", "Used for new sites."],
  ["minIntervalMinutes", "Shortest allowed interval (minutes)", "Keeps you from hammering a store."],
  ["requestDelayMs", "Pause between requests to the same store (ms)", "Higher is gentler and less likely to get blocked."],
  ["maxConcurrentChecks", "Sites checked at the same time", ""],
  ["retentionDays", "Keep change history for (days)", "Price history is always kept."],
  ["maxEventsPerMessage", "Changes listed per notification", "Extra changes are summarised as \"and N more\"."],
];

export function Settings() {
  const qc = useQueryClient();
  const sys = useQuery({ queryKey: ["system"], queryFn: () => api.get<SystemInfo>("/api/system") });
  const settings = useQuery({ queryKey: ["settings"], queryFn: () => api.get<SettingsT>("/api/settings") });
  const [form, setForm] = useState<SettingsT>({});
  useEffect(() => settings.data && setForm(settings.data), [settings.data]);
  const save = useMutation({ mutationFn: () => api.put<SettingsT>("/api/settings", form), onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] }) });
  const fileRef = useRef<HTMLInputElement>(null);
  const importCfg = useMutation({
    mutationFn: async (file: File) => api.post<{ sites: number; channels: number }>("/api/import", JSON.parse(await file.text())),
    onSuccess: () => qc.invalidateQueries(),
  });

  if (settings.isLoading) return <Loading />;
  return (
    <>
      <PageHeader title="Settings" sub={sys.data && `WebWatch ${sys.data.version}`} />
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <form
          className="panel space-y-5 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {NUMBER_FIELDS.map(([k, label, help]) => (
              <label key={k} className="block">
                <span className="mb-1 block text-sm font-medium">{label}</span>
                <input className="input num" type="number" min="0" value={form[k] ?? ""} onChange={(e) => setForm({ ...form, [k]: Number(e.target.value) })} />
                {help && <span className="mt-1 block text-xs text-muted">{help}</span>}
              </label>
            ))}
          </div>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Dashboard address used in notifications</span>
            <input className="input" value={form.publicUrl ?? ""} onChange={(e) => setForm({ ...form, publicUrl: e.target.value })} />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Browser identity (user agent)</span>
            <input className="input text-sm" value={form.userAgent ?? ""} onChange={(e) => setForm({ ...form, userAgent: e.target.value })} />
          </label>
          <div className="space-y-3">
            <Toggle checked={!!form.respectRobots} onChange={(v) => setForm({ ...form, respectRobots: v })} label="Follow each site's robots.txt rules" />
            <Toggle
              checked={!!form.screenshotNewProducts}
              onChange={(v) => setForm({ ...form, screenshotNewProducts: v })}
              label="Take a screenshot of each new product's page"
            />
          </div>
          <ErrorNote error={save.error} />
          <button className="btn btn-primary" disabled={save.isPending}>
            {save.isSuccess && !save.isPending ? "Saved" : "Save settings"}
          </button>
        </form>

        <aside className="space-y-6">
          <section className="panel p-5 text-sm">
            <h2 className="mb-2 text-base font-bold">Headless browser</h2>
            {sys.data?.browser ? (
              <p className="text-stock">Installed. JavaScript-heavy stores and screenshots are available.</p>
            ) : (
              <p className="text-muted">
                Not installed. Most stores don't need it, but it's required for screenshots and JavaScript-only sites. To install it, run{" "}
                <code className="rounded bg-sunken px-1">npm run install-browser</code> in the WebWatch folder, then restart.
              </p>
            )}
          </section>
          <section className="panel space-y-3 p-5 text-sm">
            <h2 className="text-base font-bold">Back up or move</h2>
            <p className="text-muted">Save your sites, notification destinations and settings to a file, or load them on another computer.</p>
            <a className="btn" href="/api/export" download>
              <Download size={15} /> Export settings
            </a>
            <div>
              <input ref={fileRef} type="file" accept="application/json" className="hidden" onChange={(e) => e.target.files?.[0] && importCfg.mutate(e.target.files[0])} />
              <button className="btn" onClick={() => fileRef.current?.click()} disabled={importCfg.isPending}>
                <Upload size={15} /> Import settings
              </button>
            </div>
            {importCfg.data && (
              <p className="text-stock">
                Imported {importCfg.data.sites} sites and {importCfg.data.channels} destinations.
              </p>
            )}
            <ErrorNote error={importCfg.error} />
          </section>
        </aside>
      </div>
    </>
  );
}
