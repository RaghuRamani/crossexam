import type { ReactNode } from "react";
import type { Severity } from "../../shared/types";

const LINES = {
  conversations: "M3 4h12a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 15 13H8.5L5 15.8V13H3a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 3 4Z",
  results: "M3.5 15V9.5M7.2 15V4M10.9 15v-4M14.6 15V6.8",
  scenarios: "M6 4.5h9.5M6 9h9.5M6 13.5h9.5M2.5 4.5h.01M2.5 9h.01M2.5 13.5h.01",
  rules: "M9 1.8 15 4v4.6c0 3.7-2.5 6.3-6 7.6-3.5-1.3-6-3.9-6-7.6V4l6-2.2ZM6.3 8.9l2 2 3.5-3.8",
  agents: "M5.5 5.5h7a2 2 0 0 1 2 2V12a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2V7.5a2 2 0 0 1 2-2ZM9 5.5V3M7 9.5v.5M11 9.5v.5",
  filter: "M2.5 5h13M5 9h8M7.5 13h3",
  share: "M9 11V2.2M6 4.8 9 2l3 2.8M5.5 7.5H4v8h10v-8h-1.5",
  panel: "M3.5 3.5h11A1.5 1.5 0 0 1 16 5v8a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 2 13V5a1.5 1.5 0 0 1 1.5-1.5ZM11 3.5v11",
  plus: "M9 3.5v11M3.5 9h11",
  chevron: "m7 4.5 4.5 4.5L7 13.5",
  back: "M11 4.5 6.5 9l4.5 4.5",
  up: "m4.5 11 4.5-4.5 4.5 4.5",
  down: "m4.5 7 4.5 4.5L13.5 7",
  grip: "M6.5 5h.01M11.5 5h.01M6.5 9h.01M11.5 9h.01M6.5 13h.01M11.5 13h.01",
  copy: "M6.5 6.500h8v8h-8zM11.5 3.500h-8v8",
  redo: "M14.5 9A5.5 5.5 0 1 1 12.7 4.900M13.2 2.300v3h-3",
  send: "M9 14.500v-11M4.5 8 9 3.5 13.5 8",
  edit: "m11.5 3.5 3 3-8 8h-3v-3z",
  doc: "M4.5 2.500h6l3 3v10h-9zM10.5 2.500v3h3M6.8 9h4.400M6.8 11.800h4.4",
  scale: "M9 2.800v12.400M5.5 15.200h7M3.5 5h11M3.5 5l-2 5h4zM14.5 5l-2 5h4z",
  more: "M4.5 9h.01M9 9h.01M13.5 9h.01",
  person: "M9 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3.5 15.500c.4-3 2.6-4.5 5.5-4.500s5.1 1.5 5.5 4.5",
  settings: "M2.5 5.500h7M13.5 5.500h2M2.5 12.500h2M8.5 12.500h7M13.5 5.500a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM8.5 12.500a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
};
export type IconName = keyof typeof LINES;

export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={name === "grip" || name === "more" ? 2.2 : 1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={LINES[name]} />
  </svg>
);

/* Filled symbols. The shape says it as well as the colour. */

const SYMBOLS: Record<Severity | "pass", [shape: ReactNode, mark: string]> = {
  blocker: [<path d="M5.3 1.400h5.400l3.9 3.900v5.400l-3.9 3.900H5.300l-3.9-3.900V5.300z" />, "M8 4.600v4M8 11.200v.01"],
  serious: [<path d="M8 2.2 14.4 13.700H1.600z" />, "M8 6.200v3.200M8 11.500v.01"],
  polish: [<circle cx="8" cy="8" r="6.7" />, "M5.2 8h5.6"],
  pass: [<circle cx="8" cy="8" r="6.7" />, "m5 8.3 2.1 2.100L11 6"],
};
export type SymbolName = Severity | "pass" | "waiting" | "running";

export function Sym({ name }: { name: SymbolName }) {
  const props = { viewBox: "0 0 16 16", "aria-hidden": true };
  if (name === "waiting") return <svg className="sym wait" {...props}><circle cx="8" cy="8" r="6" /></svg>;
  if (name === "running") return <svg className="sym spin" {...props}><circle cx="8" cy="8" r="6" /><path d="M8 2a6 6 0 0 1 6 6" /></svg>;
  const [shape, mark] = SYMBOLS[name];
  return <svg className={`sym ${name === "pass" ? "ok" : name}`} {...props}>{shape}<path className="mk" d={mark} /></svg>;
}

/** How far a run is into its spending limit. */
export const Ring = ({ part }: { part: number }) => (
  <svg className="ring" viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="10" cy="10" r="7.5" />
    <circle cx="10" cy="10" r="7.5" pathLength="100" strokeDasharray={`${Math.max(3, Math.min(100, part * 100))} 100`} />
  </svg>
);
