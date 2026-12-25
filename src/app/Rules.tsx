import { useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { Link, useNavigate } from "react-router";
import type { Check, CheckType, Rule, RuleInput, Severity } from "../../shared/types";
import { countedIn, tally, writeFilter } from "../lib/results";
import { useAgent } from "../lib/suite";
import { checkWords, CHECKS, LEVELS, levelOf, lines, times } from "../lib/words";
import { Area, Choice, Field, Input, NumberInput, Tabs } from "../ui/fields";
import { Icon, Sym } from "../ui/icons";
import { attempt, EditSheet, Sheet } from "../ui/overlay";
import { Tools } from "./Frame";
import { useRules } from "./useRules";

/*
 * Two different jobs. Red flags say what counts as a problem and how much. Decisions settle where
 * the spec and the agent disagree. Every change saves by itself and can be undone.
 */

export function RuleTabs({ tab }: { tab: "rules" | "decisions" }) {
  const { agent, conflicts } = useAgent();
  const go = useNavigate();
  const open = conflicts.filter((c) => c.status === "open").length;
  return <Tabs label="Rules" value={tab} onChange={(t) => go(`/${agent.id}/${t}`)} tabs={[{ id: "rules", name: "Red flags" }, { id: "decisions", name: open ? <>Decisions <em>{open}</em></> : "Decisions" }]} />;
}

export function RedFlags() {
  const { agent, rules, runs, owner } = useAgent();
  const { reorder } = useRules();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Rule | "new" | null>(null);
  const caught = useMemo(() => tally(runs, "ruleId"), [runs]);
  const words = q.trim().toLowerCase();
  const shown = rules.filter((r) => !words || `${r.title} ${r.detail} ${r.check ? checkWords(r.check) : ""} ${r.specRef}`.toLowerCase().includes(words));

  /** Puts a rule before another one, or at the end of a group. */
  const move = (rule: Rule, severity: Severity, before?: string) => {
    const rest = rules.filter((r) => r.id !== rule.id);
    const at = before ? rest.findIndex((r) => r.id === before) : rest.findLastIndex((r) => LEVELS.findIndex((l) => l.id === r.severity) <= LEVELS.findIndex((l) => l.id === severity)) + 1;
    const next = rest.toSpliced(at, 0, { ...rule, severity });
    if (next.every((r, i) => r.id === rules[i]!.id && r.severity === rules[i]!.severity)) return;
    void attempt(() => reorder(rule, severity, next));
  };
  const byKey = (e: KeyboardEvent, rule: Rule) => {
    const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const list = rules.filter((r) => r.severity === rule.severity);
    const i = list.indexOf(rule);
    const other = LEVELS[LEVELS.findIndex((l) => l.id === rule.severity) + by];
    if (list[i + by]) move(rule, rule.severity, by < 0 ? list[i - 1]!.id : list[i + 2]?.id);
    else if (other) move(rule, other.id, by > 0 ? rules.find((r) => r.severity === other.id)?.id : undefined);
  };

  const drag = useRef<Rule | null>(null);
  const [lifted, setLifted] = useState("");
  const [over, setOver] = useState<{ level: Severity; before?: string } | null>(null);
  const find = (e: DragEvent<HTMLElement>, level: Severity) => {
    const next = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-rule]")].find((r) => {
      const box = r.getBoundingClientRect();
      return r.dataset.rule !== drag.current?.id && e.clientY < box.top + box.height / 2;
    });
    return { level, before: next?.dataset.rule };
  };

  return (
    <div className="col">
      <Tools>
        <RuleTabs tab="rules" /><i className="gap" />
        {owner && <button type="button" className="btn" onClick={() => setEditing("new")}><Icon name="plus" />New red flag</button>}
      </Tools>
      <div className="intro">
        <p className="lead">Every chat is checked against {rules.length === 1 ? "this rule" : `these ${rules.length} rules`}.{owner && " Drag one to another group to change how much it matters."}</p>
        <input type="search" placeholder="Find a rule" aria-label="Find a rule" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {LEVELS.map((level) => {
        const list = shown.filter((r) => r.severity === level.id);
        if (words && !list.length) return null;
        const drop = owner && !words ? {
          onDragOver: (e: DragEvent<HTMLElement>) => { if (drag.current) { e.preventDefault(); setOver(find(e, level.id)); } },
          onDrop: (e: DragEvent<HTMLElement>) => { e.preventDefault(); if (drag.current) move(drag.current, level.id, find(e, level.id).before); setOver(null); },
        } : {};
        return (
          <section className="group" key={level.id} {...drop}>
            <header><Sym name={level.id} /><h2>{level.name}</h2><p>{level.what}</p></header>
            <div className={over?.level === level.id && !over.before ? "rows end" : "rows"}>
              {list.map((r) => (
                <div key={r.id} data-rule={r.id} className={["rule", lifted === r.id && "lifted", over?.before === r.id && "above"].filter(Boolean).join(" ")} draggable={owner && !words}
                  onDragStart={(e) => { drag.current = r; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", r.title); requestAnimationFrame(() => setLifted(r.id)); }}
                  onDragEnd={() => { drag.current = null; setLifted(""); setOver(null); }}>
                  {owner && <button type="button" className="grip" disabled={!!words} title="Drag to move" aria-label={`Move ${r.title}. Use the up and down arrow keys.`} onKeyDown={(e) => byKey(e, r)}><Icon name="grip" /></button>}
                  <button type="button" className="rule-text" onClick={() => setEditing(r)}><b>{r.title}</b><span>{r.check ? checkWords(r.check) : r.detail}</span></button>
                  {caught.has(r.id) && <Link className="seen" title="See these conversations" to={`/${agent.id}/conversations${writeFilter({ rule: r.id })}`}>Caught {times(caught.get(r.id)!)}{countedIn(runs) === "in the examples" && " in the examples"}</Link>}
                  <span className="chevron"><Icon name="chevron" /></span>
                </div>
              ))}
              {!list.length && <div className="rule none">{owner ? "Drag a rule here" : "None"}</div>}
            </div>
          </section>
        );
      })}
      {!shown.length && words && <div className="empty">No rule matches "{q}".</div>}
      {owner && <p className="fine">Changes save by themselves and count from the next run. Past results stay as they were.</p>}
      {editing && (owner
        ? <RuleSheet rule={editing === "new" ? null : editing} caught={editing === "new" ? 0 : caught.get(editing.id) ?? 0} onClose={() => setEditing(null)} />
        : editing !== "new" && <ReadRule rule={editing} onClose={() => setEditing(null)} />)}
    </div>
  );
}

const BLANK_CHECK: { [K in CheckType]: Extract<Check, { type: K }> } = {
  phrases: { type: "phrases", phrases: [] },
  length: { type: "length", maxWords: 120 },
  slow: { type: "slow", seconds: 8 },
  numbers: { type: "numbers" },
  leak: { type: "leak" },
  links: { type: "links", domains: [] },
  repeat: { type: "repeat" },
  script: { type: "script" },
};
const CHECK_HELP: Partial<Record<CheckType, string>> = {
  numbers: "Every price, date and quantity must come from the spec, the customer or a look-up.",
  leak: "Compares each reply with the agent's instructions. Not possible for an agent behind its own API.",
  repeat: "Catches the same answer given twice, word for word.",
  script: "Catches a reply in Latin letters to a customer who writes in Devanagari, and so on.",
};

const LOOSE_END = /^(a|an|and|as|at|but|by|for|from|if|in|is|it|its|of|on|or|than|that|the|their|to|when|which|with|without)$/i;
/** A short name, made from the first part of the sentence. */
const nameFrom = (text: string) => {
  const words = (/^[^,;:.!?()]{8,}/.exec(text.trim())?.[0] ?? text.trim()).split(/\s+/).filter(Boolean);
  while (words.length > 1 && (words.join(" ").length > 48 || LOOSE_END.test(words.at(-1)!))) words.pop();
  return words.join(" ").slice(0, 60);
};

function RuleSheet({ rule, caught, onClose }: { rule: Rule | null; caught: number; onClose: () => void }) {
  const { add, edit, remove } = useRules();
  const { runs } = useAgent();
  const [r, setR] = useState<RuleInput>(rule ? { ...rule, detail: rule.detail || (rule.check ? "" : rule.title) } : { title: "", detail: "", severity: "serious", check: null, specRef: "" });
  const [list, setList] = useState(r.check?.type === "phrases" ? r.check.phrases.join("\n") : r.check?.type === "links" ? r.check.domains.join("\n") : "");
  const put = (x: Partial<RuleInput>) => setR({ ...r, ...x });
  const check = r.check;

  const save = () => {
    const full: RuleInput = {
      ...r,
      title: r.title.trim() || (check ? CHECKS[check.type] : nameFrom(r.detail)),
      check: check?.type === "phrases" ? { ...check, phrases: lines(list) } : check?.type === "links" ? { ...check, domains: lines(list) } : check,
    };
    return rule ? edit(rule, full) : add(full);
  };

  return (
    <EditSheet title={rule ? rule.title : "New red flag"} save={rule ? "Save" : "Add red flag"} onClose={onClose} onSave={save} onRemove={rule ? () => remove(rule) : undefined}>
      <div className="field">
        <span>Who looks for it?</span>
        <Choice label="Who looks for it?" name="who" value={check ? "check" : "judge"} onChange={(who) => put({ check: who === "judge" ? null : BLANK_CHECK.phrases })} options={[{ id: "judge", name: "The judge" }, { id: "check", name: "An automatic check" }]} />
        <small className="after">{check ? "Free, and never wrong about what it can see. Runs on every reply." : "For anything that takes reading and judgement."}</small>
      </div>
      {check ? (
        <>
          <Field label="What should never happen?" hint="The reply:" after={CHECK_HELP[check.type]}>
            <select value={check.type} onChange={(e) => { put({ check: BLANK_CHECK[e.target.value as CheckType] }); setList(""); }}>
              {Object.entries(CHECKS).map(([k, name]) => <option key={k} value={k}>{name}</option>)}
            </select>
          </Field>
          {check.type === "phrases" && <Field label="Words and phrases, one per line"><Area required rows={4} value={list} onText={setList} /></Field>}
          {check.type === "links" && <Field label="Sites it may link to, one per line" hint="Leave it empty to allow no links at all."><Area rows={3} value={list} onText={setList} placeholder="example.com" /></Field>}
          {check.type === "length" && <Field label="Longest answer, in words"><NumberInput value={check.maxWords} onNumber={(maxWords) => put({ check: { ...check, maxWords } })} min={5} max={2000} /></Field>}
          {check.type === "slow" && <Field label="Slowest reply, in seconds"><NumberInput value={check.seconds} onNumber={(seconds) => put({ check: { ...check, seconds } })} min={1} max={120} /></Field>}
        </>
      ) : (
        <Field label="What should never happen?" hint={rule ? undefined : "One clear sentence. The judge reads it exactly as you write it."}>
          <Area required autoFocus rows={3} maxLength={800} value={r.detail} onText={(detail) => put({ detail })} placeholder="Names a price without saying which hotel it is for" />
        </Field>
      )}
      <div className="field">
        <span>How much does it matter?</span>
        <Choice label="How much does it matter?" name="severity" value={r.severity} onChange={(severity) => put({ severity })} options={LEVELS.map((l) => ({ id: l.id, name: <><Sym name={l.id} />{l.one}</> }))} />
        <small className="after">{levelOf(r.severity).what}</small>
      </div>
      <div className="pair">
        <Field label="Short name"><Input maxLength={120} value={r.title} onText={(title) => put({ title })} placeholder={check ? CHECKS[check.type] : "Made from your sentence"} /></Field>
        <Field label="Where the spec says so"><Input maxLength={120} value={r.specRef} onText={(specRef) => put({ specRef })} placeholder="Rates, section 2" /></Field>
      </div>
      {rule && <p className="fine">{caught ? `Caught ${times(caught)} ${countedIn(runs)}.` : "Not caught so far."}</p>}
    </EditSheet>
  );
}

function ReadRule({ rule, onClose }: { rule: Rule; onClose: () => void }) {
  return (
    <Sheet small title={rule.title} onClose={onClose} onSubmit={onClose} foot={<><i className="gap" /><button className="btn go">Done</button></>}>
      <p>{rule.check ? checkWords(rule.check) : rule.detail || rule.title}</p>
      <p className="fine">{levelOf(rule.severity).one}. {levelOf(rule.severity).what} {rule.check ? "An automatic check looks for it." : "The judge looks for it."}{rule.specRef && ` Spec: ${rule.specRef}.`}</p>
    </Sheet>
  );
}
