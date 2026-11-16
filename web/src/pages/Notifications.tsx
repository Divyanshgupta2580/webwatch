import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Send, Trash2, X } from "lucide-react";
import { api, Channel, EventType, Site, SystemInfo } from "../lib/api";
import { PageHeader } from "../components/Layout";
import { ConfigForm } from "../components/ConfigForm";
import { ErrorNote, Loading, Toggle } from "../components/bits";
import { EVENT_LABEL, timeAgo } from "../lib/format";
import { BrowserPushCard } from "../components/BrowserPushCard";

const TYPES = Object.keys(EVENT_LABEL) as EventType[];
const DIGESTS: [number, string][] = [
  [0, "instantly"],
  [15, "at most every 15 minutes"],
  [60, "as an hourly digest"],
  [360, "every 6 hours"],
  [1440, "as a daily digest"],
];

function RuleEditor({ channel, sites, onDone }: { channel: Channel; sites: Site[]; onDone: () => void }) {
  const qc = useQueryClient();
  const [rule, setRule] = useState<{ site_id: string; event_types: EventType[]; min_change_pct: string; keywords: string; tag: string }>({
    site_id: "",
    event_types: [],
    min_change_pct: "",
    keywords: "",
    tag: "",
  });
  const tags = [...new Set(sites.flatMap((s) => s.tags))].sort();
  const add = useMutation({
    mutationFn: () => api.post(`/api/channels/${channel.id}/rules`, rule),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["channels"] });
      onDone();
    },
  });
  return (
    <div className="mt-3 space-y-3 rounded-lg bg-sunken p-4">
      <div className="flex flex-wrap gap-1.5">
        {TYPES.map((t) => {
          const on = rule.event_types.includes(t);
          return (
            <button
              key={t}
              type="button"
              aria-pressed={on}
              onClick={() => setRule({ ...rule, event_types: on ? rule.event_types.filter((x) => x !== t) : [...rule.event_types, t] })}
              className={`rounded-full border px-2.5 py-0.5 text-sm ${on ? "border-ink bg-ink text-paper" : "border-line bg-surface"}`}
            >
              {EVENT_LABEL[t]}
            </button>
          );
        })}
      </div>
      <p className="text-xs text-muted">No types selected means every type.</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tags.length > 0 && (
          <label className="block text-sm">
            <span className="mb-1 block font-medium">Sites tagged</span>
            <select className="input" value={rule.tag} onChange={(e) => setRule({ ...rule, tag: e.target.value })}>
              <option value="">Any tag</option>
              {tags.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Site</span>
          <select className="input" value={rule.site_id} onChange={(e) => setRule({ ...rule, site_id: e.target.value })}>
            <option value="">All sites</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Min price change %</span>
          <input className="input" type="number" min="0" placeholder="Any" value={rule.min_change_pct} onChange={(e) => setRule({ ...rule, min_change_pct: e.target.value })} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">Title contains</span>
          <input className="input" placeholder="e.g. jordan, size 10" value={rule.keywords} onChange={(e) => setRule({ ...rule, keywords: e.target.value })} />
        </label>
      </div>
      <div className="flex gap-2">
        <button className="btn btn-primary" onClick={() => add.mutate()} disabled={add.isPending}>
          Add rule
        </button>
        <button className="btn" onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function ChannelCard({ ch, sys, sites }: { ch: Channel; sys: SystemInfo; sites: Site[] }) {
  const qc = useQueryClient();
  const type = sys.channelTypes.find((t) => t.id === ch.type);
  const [editing, setEditing] = useState(false);
  const [addingRule, setAddingRule] = useState(false);
  const [cfg, setCfg] = useState(ch.config);
  const refresh = () => qc.invalidateQueries({ queryKey: ["channels"] });
  const test = useMutation({ mutationFn: () => api.post(`/api/channels/${ch.id}/test`), onSettled: refresh });
  const patch = useMutation({ mutationFn: (b: Partial<Channel>) => api.patch(`/api/channels/${ch.id}`, b), onSuccess: refresh });
  const del = useMutation({ mutationFn: () => api.del(`/api/channels/${ch.id}`), onSuccess: refresh });
  const delRule = useMutation({ mutationFn: (rid: number) => api.del(`/api/rules/${rid}`), onSuccess: refresh });
  const siteName = (id: number | null) => (id == null ? "all sites" : sites.find((s) => s.id === id)?.name ?? "a deleted site");

  return (
    <li className="panel p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold">{ch.name}</h3>
          <p className="text-sm text-muted">
            {type?.name}
            {ch.last_sent_at && `, last sent ${timeAgo(ch.last_sent_at)}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Toggle checked={ch.enabled} onChange={(enabled) => patch.mutate({ enabled })} label={ch.enabled ? "On" : "Off"} />
          <button className="btn" onClick={() => test.mutate()} disabled={test.isPending}>
            <Send size={14} /> {test.isPending ? "Sending…" : test.isSuccess ? "Sent" : "Send test"}
          </button>
          {!!type?.fields.length && (
            <button className="btn" onClick={() => setEditing(!editing)}>
              {editing ? "Close" : "Edit"}
            </button>
          )}
          <button className="btn btn-danger" onClick={() => del.mutate()} aria-label={`Delete ${ch.name}`}>
            <Trash2 size={14} />
          </button>
        </div>
      </div>
      <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">Send</span>
        <select
          className="input w-auto"
          value={ch.digest_minutes}
          onChange={(e) => patch.mutate({ digest_minutes: Number(e.target.value) } as Partial<Channel>)}
          aria-label={`How often ${ch.name} sends`}
        >
          {DIGESTS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        {ch.digest_minutes > 0 && <span className="text-muted">Changes are collected and sent together.</span>}
      </label>
      {ch.last_error && <p className="mt-3 rounded-lg bg-rise/10 px-3 py-2 text-sm text-rise">Last attempt failed: {ch.last_error}</p>}
      <ErrorNote error={test.error} />
      {editing && type && (
        <div className="mt-4 space-y-3">
          <ConfigForm fields={type.fields} value={cfg} onChange={setCfg} />
          <button className="btn btn-primary" onClick={() => patch.mutate({ config: cfg }, { onSuccess: () => setEditing(false) })}>
            Save changes
          </button>
        </div>
      )}
      <div className="mt-4 border-t border-line pt-3">
        <h4 className="text-sm font-semibold">What gets sent here</h4>
        {ch.rules.length ? (
          <ul className="mt-2 space-y-1.5 text-sm">
            {ch.rules.map((r) => (
              <li key={r.id} className="flex items-start justify-between gap-2">
                <span>
                  {r.event_types?.length ? r.event_types.map((t) => EVENT_LABEL[t]).join(", ") : "Every change"} on {siteName(r.site_id)}
                  {r.tag ? ` tagged "${r.tag}"` : ""}
                  {r.min_change_pct ? `, price moves of ${r.min_change_pct}% or more` : ""}
                  {r.keywords ? `, titles containing "${r.keywords}"` : ""}
                </span>
                <button className="text-muted hover:text-rise" onClick={() => delRule.mutate(r.id)} aria-label="Remove rule">
                  <X size={15} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-muted">Every change from every site. Add a rule to narrow it down.</p>
        )}
        {addingRule ? (
          <RuleEditor channel={ch} sites={sites} onDone={() => setAddingRule(false)} />
        ) : (
          <button className="mt-2 text-sm font-medium text-muted hover:text-ink" onClick={() => setAddingRule(true)}>
            Add rule
          </button>
        )}
      </div>
    </li>
  );
}

export function Notifications() {
  const qc = useQueryClient();
  const sys = useQuery({ queryKey: ["system"], queryFn: () => api.get<SystemInfo>("/api/system") });
  const sites = useQuery({ queryKey: ["sites"], queryFn: () => api.get<Site[]>("/api/sites") });
  const channels = useQuery({ queryKey: ["channels"], queryFn: () => api.get<Channel[]>("/api/channels") });
  const [adding, setAdding] = useState<string | null>(null);
  const [cfg, setCfg] = useState<Record<string, any>>({});
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: () => api.post("/api/channels", { type: adding, name, config: cfg }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["channels"] });
      setAdding(null);
      setCfg({});
      setName("");
    },
  });

  if (sys.isLoading || channels.isLoading) return <Loading />;
  const addType = sys.data?.channelTypes.find((t) => t.id === adding);

  return (
    <>
      <PageHeader title="Notifications" sub="Choose where WebWatch tells you about changes. Changes from one check are grouped into a single message." />
      <BrowserPushCard />
      {!!channels.data?.length && (
        <ul className="mb-10 space-y-4">
          {channels.data.map((ch) => (
            <ChannelCard key={ch.id} ch={ch} sys={sys.data!} sites={sites.data ?? []} />
          ))}
        </ul>
      )}

      <h2 className="mb-3 text-xl font-bold">{channels.data?.length ? "Add another destination" : "Add a destination"}</h2>
      {!adding ? (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sys.data?.channelTypes.filter((t) => t.id !== "browser").map((t) => (
            <li key={t.id}>
              <button
                onClick={() => {
                  setAdding(t.id);
                  setName(t.name);
                  setCfg({});
                }}
                className="panel h-full w-full p-4 text-left hover:border-ink"
              >
                <span className="flex items-center gap-2 font-semibold">
                  <Plus size={16} /> {t.name}
                  {!t.free && <span className="rounded bg-sold/15 px-1.5 text-xs font-medium text-sold">Paid</span>}
                </span>
                <span className="mt-1 block text-sm text-muted">{t.description}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        addType && (
          <div className="panel max-w-2xl space-y-4 p-5">
            <h3 className="text-lg font-bold">{addType.name}</h3>
            <p className="text-sm text-muted">{addType.description}</p>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Name</span>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <ConfigForm fields={addType.fields} value={cfg} onChange={setCfg} />
            <ErrorNote error={create.error} />
            <div className="flex gap-2">
              <button className="btn btn-primary" onClick={() => create.mutate()} disabled={create.isPending}>
                Add destination
              </button>
              <button className="btn" onClick={() => setAdding(null)}>
                Cancel
              </button>
            </div>
          </div>
        )
      )}
    </>
  );
}
