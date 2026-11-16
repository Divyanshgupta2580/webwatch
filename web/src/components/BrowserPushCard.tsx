import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Send, X } from "lucide-react";
import { api } from "../lib/api";
import { currentSubscription, disablePush, enablePush, pushSupport } from "../lib/push";
import { ErrorNote } from "./bits";
import { timeAgo } from "../lib/format";

interface Device {
  id: number;
  endpoint: string;
  label: string | null;
  user_agent: string | null;
  created_at: string;
  last_ok_at: string | null;
}

export function BrowserPushCard() {
  const qc = useQueryClient();
  const support = pushSupport();
  const devices = useQuery({ queryKey: ["push-devices"], queryFn: () => api.get<Device[]>("/api/push/subscriptions") });
  const [thisEndpoint, setThisEndpoint] = useState<string | null>(null);
  const refresh = async () => {
    setThisEndpoint((await currentSubscription())?.endpoint ?? null);
    qc.invalidateQueries({ queryKey: ["push-devices"] });
    qc.invalidateQueries({ queryKey: ["channels"] });
  };
  useEffect(() => {
    void currentSubscription().then((s) => setThisEndpoint(s?.endpoint ?? null));
  }, []);

  const enable = useMutation({ mutationFn: enablePush, onSuccess: refresh });
  const test = useMutation({ mutationFn: () => api.post<{ sent: number }>("/api/push/test") });
  const remove = useMutation({
    mutationFn: async (d: Device) => (d.endpoint === thisEndpoint ? disablePush(d.id) : api.del(`/api/push/subscriptions/${d.id}`)),
    onSuccess: refresh,
  });
  const onThisDevice = !!thisEndpoint && !!devices.data?.some((d) => d.endpoint === thisEndpoint);

  return (
    <section className="panel mb-8 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-prose">
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <BellRing size={18} /> Browser notifications
          </h2>
          <p className="mt-1 text-sm text-muted">
            Alerts from your browser, even when this tab is closed (the browser itself needs to be running). Turn it on for each computer or
            phone you use.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {support === "ok" && !onThisDevice && (
            <button className="btn btn-primary" onClick={() => enable.mutate()} disabled={enable.isPending}>
              {enable.isPending ? "Asking your browser…" : "Turn on for this device"}
            </button>
          )}
          {!!devices.data?.length && (
            <button className="btn" onClick={() => test.mutate()} disabled={test.isPending}>
              <Send size={14} /> {test.isPending ? "Sending…" : test.isSuccess ? "Sent" : "Send test"}
            </button>
          )}
        </div>
      </div>

      {support === "insecure" && (
        <p className="mt-3 rounded-lg bg-sold/10 px-3 py-2 text-sm text-sold">
          Browsers only allow notifications on secure pages. Open WebWatch at <strong>http://localhost:8000</strong> on the computer running it, or
          put it behind HTTPS to use this from other devices.
        </p>
      )}
      {support === "ios-needs-install" && (
        <p className="mt-3 rounded-lg bg-sunken px-3 py-2 text-sm">
          On iPhone and iPad: tap Share, then <strong>Add to Home Screen</strong>, open WebWatch from the home screen, and turn notifications on there.
        </p>
      )}
      {support === "unsupported" && <p className="mt-3 text-sm text-muted">This browser doesn't support push notifications.</p>}
      <ErrorNote error={enable.error ?? test.error ?? remove.error} />

      {!!devices.data?.length && (
        <ul className="mt-4 divide-y divide-line border-t border-line text-sm">
          {devices.data.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 py-2">
              <span>
                {d.label ?? "Browser"}
                {d.endpoint === thisEndpoint && <span className="ml-1.5 rounded bg-sunken px-1.5 text-xs font-medium">This device</span>}
                <span className="text-muted">
                  {" "}
                  added {timeAgo(d.created_at)}
                  {d.last_ok_at && `, last delivered ${timeAgo(d.last_ok_at)}`}
                </span>
              </span>
              <button className="text-muted hover:text-rise" onClick={() => remove.mutate(d)} aria-label={`Turn off for ${d.label ?? "device"}`}>
                <X size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
