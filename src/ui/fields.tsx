import { useState, type ComponentProps, type KeyboardEvent, type ReactNode } from "react";
import { readSpec } from "../lib/file";
import { count, wordCount } from "../lib/words";
import { Icon } from "./icons";

export const Field = ({ label, hint, after, children }: { label?: ReactNode; hint?: ReactNode; after?: ReactNode; children: ReactNode }) => (
  <label className="field">
    {label && <span>{label}</span>}
    {hint && <small>{hint}</small>}
    {children}
    {after && <small className="after">{after}</small>}
  </label>
);

type Text = { value: string; onText: (v: string) => void };
export const Input = ({ onText, ...rest }: Text & Omit<ComponentProps<"input">, "value">) => <input {...rest} onChange={(e) => onText(e.target.value)} />;
export const Area = ({ onText, ...rest }: Text & Omit<ComponentProps<"textarea">, "value">) => <textarea {...rest} onChange={(e) => onText(e.target.value)} />;

/** Can be emptied while typing. Only real numbers inside the limits are passed on. */
export function NumberInput({ value, onNumber, min, max, step = 1, ...rest }: {
  value: number;
  onNumber: (n: number) => void;
  min: number;
  max: number;
  step?: number;
} & Omit<ComponentProps<"input">, "value" | "min" | "max" | "step">) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <input {...rest} type="number" min={min} max={max} step={step} value={typed ?? value} onBlur={() => setTyped(null)}
      onChange={(e) => {
        setTyped(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value !== "" && Number.isFinite(n)) onNumber(Math.min(max, Math.max(min, step === 1 ? Math.round(n) : n)));
      }} />
  );
}

export const Switch = ({ on, onChange, ...rest }: { on: boolean; onChange: (on: boolean) => void } & Omit<ComponentProps<"input">, "onChange">) => (
  <input {...rest} type="checkbox" role="switch" className="switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
);

/** One of a few, side by side. */
export const Choice = <T extends string>({ label, name, value, options, onChange }: {
  label: string;
  name: string;
  value: T;
  options: { id: T; name: ReactNode }[];
  onChange: (v: T) => void;
}) => (
  <div className="seg full" role="radiogroup" aria-label={label}>
    {options.map((o) => (
      <label key={o.id}><input type="radio" name={name} checked={value === o.id} onChange={() => onChange(o.id)} />{o.name}</label>
    ))}
  </div>
);

export const Tabs = <T extends string>({ label, value, tabs, onChange }: { label: string; value: T; tabs: { id: T; name: ReactNode }[]; onChange: (v: T) => void }) => (
  <div className="seg" role="tablist" aria-label={label} onKeyDown={(e) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    const next = by && tabs[tabs.findIndex((t) => t.id === value) + by];
    if (!next) return;
    onChange(next.id);
    (e.currentTarget.children[tabs.indexOf(next)] as HTMLElement).focus();
  }}>
    {tabs.map((t) => <button key={t.id} type="button" role="tab" aria-selected={t.id === value} tabIndex={t.id === value ? 0 : -1} onClick={() => onChange(t.id)}>{t.name}</button>)}
  </div>
);

/** A place to drop or choose the spec. The text it holds lands in the box below, to be checked. */
export function SpecInput({ value, onText, rows, placeholder, required = true }: Text & { rows: number; placeholder: string; required?: boolean }) {
  const [over, setOver] = useState(false);
  const [note, setNote] = useState("");
  const take = async (file: File | undefined) => {
    if (!file) return;
    setNote("Reading...");
    try {
      const text = await readSpec(file);
      onText(text);
      setNote(`${count(wordCount(text), "word")} read from ${file.name}. Check that it looks right.`);
    } catch (e) {
      setNote(`Could not read it: ${(e as Error).message}`);
    }
  };
  return (
    <>
      <label className={over ? "dropz over" : "dropz"}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); }}>
        <Icon name="doc" /><b>Drop a PDF or text file here</b><span>or click to choose one</span>
        <input type="file" accept=".pdf,.md,.markdown,.txt" onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      <p className="fine" role="status">{note}</p>
      <Area value={value} onText={onText} rows={rows} required={required} maxLength={80_000} placeholder={placeholder} aria-label="Spec text" />
    </>
  );
}

/** The up and down keys walk through a list, as in a mail app. Goes on the element that holds the rows. */
export function walk(e: KeyboardEvent<HTMLElement>) {
  const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (!by || !(e.target as HTMLElement).matches("[data-row]")) return;
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-row]")];
  const next = rows[rows.indexOf(e.target as HTMLElement) + by];
  if (!next) return;
  e.preventDefault();
  next.focus();
  next.click();
}
