import type { ConfigField } from "../lib/api";
import { Toggle } from "./bits";

/** Renders adapter / channel settings from the server's field definitions. */
export function ConfigForm({
  fields,
  value,
  onChange,
}: {
  fields: ConfigField[];
  value: Record<string, any>;
  onChange: (v: Record<string, any>) => void;
}) {
  if (!fields.length) return null;
  const set = (k: string, v: any) => onChange({ ...value, [k]: v });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {fields.map((f) =>
        f.type === "boolean" ? (
          <div key={f.key} className="flex items-center sm:col-span-2">
            <Toggle checked={!!value[f.key]} onChange={(v) => set(f.key, v)} label={f.label} />
          </div>
        ) : (
          <label key={f.key} className="block">
            <span className="mb-1 block text-sm font-medium">
              {f.label}
              {f.required && <span className="text-rise"> *</span>}
            </span>
            <input
              className="input"
              type={f.type === "password" ? "password" : f.type === "number" ? "number" : "text"}
              placeholder={f.placeholder}
              value={value[f.key] ?? ""}
              onChange={(e) => set(f.key, f.type === "number" ? (e.target.value === "" ? "" : Number(e.target.value)) : e.target.value)}
              autoComplete="off"
            />
            {f.help && <span className="mt-1 block text-xs text-muted">{f.help}</span>}
          </label>
        ),
      )}
    </div>
  );
}
