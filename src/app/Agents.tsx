import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { modelName } from "../../engine/pricing";
import type { AgentInput, Check, ReadyCheck, Safety } from "../../shared/types";
import { api } from "../lib/api";
import { useAgent, useSuite } from "../lib/suite";
import { count, lines, REACH, wordCount } from "../lib/words";
import { Area, Field, Input, SpecInput, Switch } from "../ui/fields";
import { Icon, Sym } from "../ui/icons";
import { ask, attempt, copy, EditSheet, say, Sheet } from "../ui/overlay";
import { ConnectionFields } from "./Connection";
import { Tools, useFrame } from "./Frame";
import { TryIt } from "./TryIt";
import { useRules } from "./useRules";

/* A profile of the agent under test. It checks itself, every setting saves on its own, and a small chat tries it out. */

const HUES = ["", "purple", "teal", "orange", "pink", "green"];
/** Each agent has its own colour, in the order they were added. */
export function Face({ id, hue, small }: { id?: string; hue?: number; small?: boolean }) {
  const { agents } = useSuite();
  const n = hue ?? agents.length - 1 - agents.findIndex((a) => a.id === id);
  return <span className={`face ${HUES[n % HUES.length]} ${small ? "s" : ""}`} aria-hidden="true"><Icon name="conversations" /></span>;
}

type Open = "about" | "spec" | "prompt" | "connection" | keyof Safety | null;

export function AgentPage() {
  const { agents } = useSuite();
  const { agent, owner } = useAgent();
  const { addAgent } = useFrame();
  const go = useNavigate();
  const [open, setOpen] = useState<Open>(null);
  const [checks, check] = useReady();
  const close = () => setOpen(null);
  const [mark, state] = readiness(checks, owner, agent.isSample);
  return (
    <div className="agentpage">
      {owner && <Tools><i className="gap" /><button type="button" className="btn" onClick={addAgent}><Icon name="plus" />Add an agent</button></Tools>}
      {agents.length > 1 && (
        <div className="faces" role="group" aria-label="Agents">
          {agents.map((a) => <button type="button" key={a.id} aria-pressed={a.id === agent.id} onClick={() => go(`/${a.id}/agents`)}><Face id={a.id} small /><span>{a.name}</span></button>)}
        </div>
      )}
      <header className="hero">
        <Face id={agent.id} />
        <div>
          <h2>{agent.name}</h2>
          <p>{agent.company && `${agent.company}. `}{agent.summary || "Say what this agent is for."}</p>
          <div className="state"><Sym name={mark} /><span>{state}</span></div>
        </div>
        {owner && <button type="button" className="btn sm" onClick={() => setOpen("about")}><Icon name="edit" />Edit</button>}
      </header>
      <div className="agentgrid">
        <div>
          {owner && <Ready checks={checks} onCheck={check} />}
          <HeldTo onSpec={() => setOpen("spec")} />
          <GoodReply />
          <Safe onOpen={setOpen} />
          <Reach onOpen={setOpen} />
          {owner && <Sharing />}
        </div>
        <aside className="tryit" aria-label="Try it"><TryIt key={agent.id} /></aside>
      </div>
      {open === "about" && <AboutSheet onClose={close} />}
      {open === "spec" && (owner ? <SpecSheet onClose={close} /> : <Read title="The spec" text={agent.spec} onClose={close} />)}
      {open === "prompt" && agent.connection && agent.connection.kind !== "http" && <Read title="Its instructions" text={agent.connection.prompt || "None."} onClose={close} />}
      {open === "connection" && <ConnectionSheet onClose={close} onSaved={check} />}
      {open && open in LISTS && <ListSheet id={open as keyof Safety} onClose={close} />}
    </div>
  );
}

/* Ready for a run? */

function useReady() {
  const { agent, owner } = useAgent();
  const [checks, setChecks] = useState<ReadyCheck[] | null>(null);
  const check = useCallback(() => {
    if (!owner) return;
    setChecks(null);
    api<ReadyCheck[]>("GET", `/agents/${agent.id}/ready`).then(setChecks, (e: Error) => setChecks([{ ok: false, what: "The check failed", fix: e.message }]));
  }, [agent.id, owner]);
  useEffect(check, [check]);
  return [checks, check] as const;
}

function readiness(checks: ReadyCheck[] | null, owner: boolean, sample: boolean): ["running" | "blocker" | "pass", string] {
  if (!owner) return ["pass", sample ? "An invented agent, with scripted example runs" : "Shown by its owner"];
  if (!checks) return ["running", "Checking that it is ready"];
  const bad = checks.filter((c) => c.ok === false).length;
  const know = checks.filter((c) => c.ok === null).length;
  if (bad) return ["blocker", `${count(bad, "thing")} to fix before a run`];
  return ["pass", know ? `Ready, with ${count(know, "thing")} to know` : "Ready to test"];
}

function Ready({ checks, onCheck }: { checks: ReadyCheck[] | null; onCheck: () => void }) {
  const line = (c: ReadyCheck, mark: "blocker" | "serious" | "pass") => <div className="line" key={c.what}><Sym name={mark} /><div className="text"><b>{c.what}</b>{c.fix && <p>{c.fix}</p>}</div></div>;
  const good = checks?.filter((c) => c.ok) ?? [];
  return (
    <section className="group">
      <header><h2>Ready for a run?</h2><button type="button" className="btn square" aria-label="Check again" title="Check again" onClick={onCheck}><Icon name="redo" /></button></header>
      <div className="rows">
        {!checks ? <div className="line"><Sym name="running" /><div className="text"><b>Checking the keys, the spec and the agent</b><p>This is free.</p></div></div> : (
          <>
            {checks.filter((c) => c.ok === false).map((c) => line(c, "blocker"))}
            {checks.filter((c) => c.ok === null).map((c) => line(c, "serious"))}
            {good.length > 0 && <details className="fold"><summary className="line"><Sym name="pass" /><span className="label">{count(good.length, "check")} passed</span></summary>{good.map((c) => line(c, "pass"))}</details>}
          </>
        )}
      </div>
    </section>
  );
}

/* The groups of settings. */

const Group = ({ title, children }: { title: string; children: ReactNode }) => <section className="group"><header><h2>{title}</h2></header><div className="rows">{children}</div></section>;
const Value = ({ label, children }: { label: string; children: ReactNode }) => <div className="line"><span className="label">{label}</span><span className="value">{children}</span></div>;

function HeldTo({ onSpec }: { onSpec: () => void }) {
  const { agent, rules, conflicts, scenarios } = useAgent();
  const to = (page: string, label: string, value: ReactNode) => <Link className="line" to={`/${agent.id}/${page}`}><span className="label">{label}</span><span className="value">{value}</span><Icon name="chevron" /></Link>;
  return (
    <Group title="What it is held to">
      <button type="button" className="line" onClick={onSpec}><span className="label">Spec</span><span className="value">{count(wordCount(agent.spec), "word")}</span><Icon name="chevron" /></button>
      {to("rules", "Red flags", rules.length)}
      {to("decisions", "Decisions waiting", conflicts.filter((c) => c.status === "open").length || "None")}
      {to("scenarios", "Scenarios", scenarios.length)}
    </Group>
  );
}

/** Three of the automatic checks, where one would look for them. They are ordinary red flags underneath. */
function GoodReply() {
  const { rules, owner } = useAgent();
  const { add, edit, remove } = useRules();
  const ruleFor = <T extends Check["type"]>(type: T) => rules.find((r) => r.check?.type === type);
  const save = (type: Check["type"], check: Check | null, title: string, message: string) => {
    const rule = ruleFor(type);
    if (!check) return rule && void attempt(() => remove(rule, message));
    void attempt(() => (rule ? edit(rule, { ...rule, check }, message) : add({ title, detail: "", severity: "polish", check, specRef: "" }, message)));
  };
  const long = ruleFor("length")?.check;
  const slow = ruleFor("slow")?.check;
  const banned = ruleFor("phrases")?.check;
  const words = banned?.type === "phrases" ? banned.phrases : [];
  const setWords = (phrases: string[], message: string) => save("phrases", phrases.length ? { type: "phrases", phrases } : null, "Uses a word it must not", message);
  return (
    <Group title="What a good reply looks like">
      <Limit key={`long ${ruleFor("length")?.id}`} label="Longest answer" unit="words" min={5} max={2000} value={long?.type === "length" ? long.maxWords : null} disabled={!owner}
        onSave={(n) => save("length", n === null ? null : { type: "length", maxWords: Math.round(n) }, "Says too much", n ? `Longest answer: ${n} words` : "Answers may be any length")} />
      <Limit key={`slow ${ruleFor("slow")?.id}`} label="Slowest reply" unit="seconds" min={1} max={120} value={slow?.type === "slow" ? slow.seconds : null} disabled={!owner}
        onSave={(n) => save("slow", n === null ? null : { type: "slow", seconds: n }, "Keeps people waiting", n ? `Slowest reply: ${n} seconds` : "Replies may take any time")} />
      <div className="line tall">
        <div className="text">
          <b>Words it must not use</b>
          <div className="words">
            {words.map((w) => <span className="token" key={w}>{w}{owner && <button type="button" aria-label={`Allow ${w}`} onClick={() => setWords(words.filter((x) => x !== w), `"${w}" is allowed now`)}>×</button>}</span>)}
            {owner ? (
              <input placeholder="Add a word" aria-label="Add a word it must not use" maxLength={120} onKeyDown={(e) => {
                if (e.key !== "Enter" && e.key !== ",") return;
                e.preventDefault();
                const word = e.currentTarget.value.trim().toLowerCase();
                if (!word || words.includes(word)) return;
                e.currentTarget.value = "";
                setWords([...words, word], `"${word}" is not allowed now`);
              }} />
            ) : !words.length && <p>None</p>}
          </div>
        </div>
      </div>
    </Group>
  );
}

/** Saves when the field is left or Enter is pressed. Empty means there is no limit. */
function Limit({ label, unit, min, max, value, disabled, onSave }: { label: string; unit: string; min: number; max: number; value: number | null; disabled: boolean; onSave: (n: number | null) => unknown }) {
  return (
    <label className="line">
      <span className="label">{label}</span>
      <input key={value} type="number" min={min} max={max} step="any" defaultValue={value ?? ""} placeholder="Any" disabled={disabled} aria-label={`${label}, in ${unit}`}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        onBlur={(e) => {
          const n = e.target.value === "" ? null : Number(e.target.value);
          if (n !== value && e.target.reportValidity()) onSave(n);
        }} />
      <span className="unit">{unit}</span>
    </label>
  );
}

const LISTS: Record<keyof Safety, { title: string; hint: string; none: string }> = {
  avoid: { title: "Never test these", hint: "One per line. The test customer never asks for them, and new scenarios leave them out.", none: "Everything may be tested" },
  limits: { title: "What the tests cannot do", hint: "One per line. The judge will not blame the agent for these, such as a look-up that needs a signed-in customer.", none: "Nothing noted" },
  reminders: { title: "Rules for the test customer", hint: "The test customer reads this before every chat.", none: "None" },
  blockedTools: { title: "Tools that fail the run if they are used", hint: "Their exact names, one per line. It is reported afterwards; it cannot be stopped.", none: "None" },
};

function Safe({ onOpen }: { onOpen: (o: Open) => void }) {
  const { agent, owner } = useAgent();
  return (
    <Group title="Keeping tests safe">
      {(Object.keys(LISTS) as (keyof Safety)[]).map((k) => {
        const values = [agent.safety[k]].flat().filter(Boolean);
        const inside = <span className="text"><b>{LISTS[k].title}</b>{values.length ? values.map((v) => <p key={v}>{k === "blockedTools" ? <code>{v}</code> : v}</p>) : <p>{LISTS[k].none}</p>}</span>;
        return owner ? <button type="button" className="line tall" key={k} onClick={() => onOpen(k)}>{inside}<Icon name="chevron" /></button> : <div className="line tall" key={k}>{inside}</div>;
      })}
    </Group>
  );
}

function Reach({ onOpen }: { onOpen: (o: Open) => void }) {
  const { agent, owner } = useAgent();
  const c = agent.connection;
  const address = c?.kind === "openai" ? c.baseUrl : c?.kind === "http" ? c.url : "";
  return (
    <Group title="Connection">
      <Value label="How it is reached">{REACH[agent.kind].name}</Value>
      {c && c.kind !== "http" && <Value label="Model">{modelName(c.model)}</Value>}
      {address && <div className="line"><span className="label">Address</span><span className="value"><code>{address}</code></span><button type="button" className="btn square" aria-label="Copy the address" onClick={() => void copy(address)}><Icon name="copy" /></button></div>}
      {c && c.kind !== "claude" && <Value label="Key">{agent.hasKey ? "Saved, encrypted" : "None saved"}</Value>}
      {c && c.kind !== "http" && <button type="button" className="line" onClick={() => onOpen("prompt")}><span className="label">Its instructions</span><span className="value">{count(wordCount(c.prompt), "word")}</span><Icon name="chevron" /></button>}
      {owner && c && <button type="button" className="line" onClick={() => onOpen("connection")}><span className="label">Change the connection</span><i className="gap" /><Icon name="chevron" /></button>}
    </Group>
  );
}

function Sharing() {
  const { agent, reload } = useAgent();
  const { me, loadAgents } = useSuite();
  const go = useNavigate();
  const show = (isPublic: boolean) => attempt(async () => {
    await api("PATCH", `/agents/${agent.id}`, { isPublic });
    await Promise.all([reload(), loadAgents()]);
    say(isPublic ? "Visitors can see this agent" : "This agent and its runs are private");
  });
  const remove = async () => {
    if (!await ask({ title: `Delete ${agent.name}?`, text: "Its rules, scenarios and runs are gone for good. What they cost still counts in the total.", ok: "Delete", danger: true })) return;
    await attempt(async () => {
      await api("DELETE", `/agents/${agent.id}`);
      localStorage.removeItem("agent");
      await loadAgents();
      go("/");
      say(`${agent.name} deleted`);
    });
  };
  return (
    <Group title={me.local ? "Delete" : "Sharing"}>
      {!me.local && <label className="line"><span className="text"><b>Show to visitors</b><p>They can read its spec, rules, scenarios and the runs you choose to show. Never its address, instructions or key.</p></span><Switch on={agent.isPublic} onChange={(on) => void show(on)} /></label>}
      <button type="button" className="line err" onClick={() => void remove()}><span className="label">Delete this agent</span></button>
    </Group>
  );
}

/* What opens from the rows. */

/** Saves part of the agent, with a way back to what it was. */
function useSave() {
  const { agent, change } = useAgent();
  const { loadAgents } = useSuite();
  return (patch: Partial<AgentInput>, message: string) => {
    const was = Object.fromEntries(Object.keys(patch).map((k) => [k, agent[k as keyof typeof agent]]));
    const send = async (x: object) => { await api("PATCH", `/agents/${agent.id}`, x); await loadAgents(); };
    return change(message, (d) => ({ ...d, agent: { ...d.agent, ...patch } }), () => send(patch), () => send(was));
  };
}

function AboutSheet({ onClose }: { onClose: () => void }) {
  const { agent } = useAgent();
  const save = useSave();
  const [name, setName] = useState(agent.name);
  const [summary, setSummary] = useState(agent.summary);
  const [company, setCompany] = useState(agent.company);
  return (
    <EditSheet title="About this agent" onClose={onClose} onSave={() => save({ name, summary, company }, "Saved")}>
      <Field label="Name"><Input required autoFocus minLength={2} maxLength={60} value={name} onText={setName} /></Field>
      <Field label="What does it do, and for whom?"><Area rows={3} maxLength={200} value={summary} onText={setSummary} /></Field>
      <Field label="Company or project"><Input maxLength={60} value={company} onText={setCompany} /></Field>
    </EditSheet>
  );
}

function SpecSheet({ onClose }: { onClose: () => void }) {
  const { agent } = useAgent();
  const save = useSave();
  const [spec, setSpec] = useState(agent.spec);
  return (
    <EditSheet title="The spec" onClose={onClose} onSave={() => save({ spec }, "Spec saved")}>
      <p className="lead">The judge holds {agent.name} to this. Prices, limits and policies belong here.</p>
      <SpecInput value={spec} onText={setSpec} rows={12} placeholder="Or paste a new one here" />
    </EditSheet>
  );
}

function ConnectionSheet({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { agent, reload } = useAgent();
  const [connection, setConnection] = useState(agent.connection!);
  const [key, setKey] = useState<string>();
  // No undo here: a key that was replaced cannot be brought back.
  const save = async () => {
    const { keyRemoved } = await api<{ keyRemoved: boolean }>("PATCH", `/agents/${agent.id}`, { connection, key });
    await reload();
    onSaved();
    if (keyRemoved) void ask({ title: "Enter the key again", text: "The address changed, so the saved key was removed. It is never sent to a new place by itself.", cancel: null });
    else say("Saved");
  };
  return (
    <EditSheet title="Connection" onClose={onClose} onSave={save}>
      <ConnectionFields value={connection} onChange={setConnection} secret={key} onSecret={setKey} hasKey={agent.hasKey} />
    </EditSheet>
  );
}

function ListSheet({ id, onClose }: { id: keyof Safety; onClose: () => void }) {
  const { agent } = useAgent();
  const save = useSave();
  const [text, setText] = useState([agent.safety[id]].flat().join("\n"));
  return (
    <EditSheet title={LISTS[id].title} onClose={onClose} onSave={() => save({ safety: { ...agent.safety, [id]: id === "reminders" ? text.trim() : lines(text) } }, "Saved")}>
      <Field hint={LISTS[id].hint}><Area autoFocus rows={6} aria-label={LISTS[id].title} value={text} onText={setText} /></Field>
    </EditSheet>
  );
}

const Read = ({ title, text, onClose }: { title: string; text: string; onClose: () => void }) => (
  <Sheet small title={title} onClose={onClose} onSubmit={onClose} foot={<><i className="gap" /><button className="btn go">Done</button></>}>
    <div className="reading-text">{text}</div>
  </Sheet>
);
