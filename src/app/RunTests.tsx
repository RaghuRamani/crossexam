import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { estimateRun } from "../../engine/estimate";
import type { ReadyCheck, RunDetail, RunInput } from "../../shared/types";
import { api } from "../lib/api";
import { lastResults, resultOf, RESULTS, worstOf } from "../lib/results";
import { useAgent, useSuite } from "../lib/suite";
import { count, KINDS, usd } from "../lib/words";
import { Area, Field, Input, NumberInput, Switch } from "../ui/fields";
import { Sym } from "../ui/icons";
import { Sheet } from "../ui/overlay";
import { SignIn } from "./Account";
import { symbolFor } from "./Frame";

export interface RunStart {
  /** Scenarios already picked. */
  ids?: string[];
  /** Opens with the free rehearsal switched on. */
  rehearsal?: boolean;
}
type Preset = "quick" | "never" | "failed" | "new";
/** What a visitor's estimate is based on. The server uses the owner's own settings. */
const USUAL = { testerModel: "claude-haiku-5-5", judgeModel: "claude-opus-5-6", budgetUsd: 0.5 };
const MOST_CHATS = 60;

export function RunTests({ start, onClose }: { start: RunStart; onClose: () => void }) {
  const { agent, rules, conflicts, scenarios, owner } = useAgent();
  const suite = useSuite();
  const go = useNavigate();
  const last = useMemo(() => lastResults(suite.runs.filter((r) => r.run.agentId === agent.id && !r.run.isSample)), [suite.runs, agent.id]);
  const never = scenarios.filter((s) => s.source === "written" && !last.has(s.id));
  const failed = scenarios.filter((s) => last.has(s.id) && resultOf(last.get(s.id)!.c) === "fail");

  const pick = (p: Preset) => {
    const mine = scenarios.filter((s) => s.source === "written");
    const ran = (id: string) => last.get(id)?.run.createdAt ?? 0;
    if (p === "quick") return { ids: mine.toSorted((a, b) => ran(a.id) - ran(b.id)).slice(0, 1).map((s) => s.id), fresh: 0, turns: 3 };
    if (p === "failed") return { ids: failed.map((s) => s.id), fresh: 0, turns: 10 };
    if (p === "never") return { ids: never.slice(0, 3).map((s) => s.id), fresh: 0, turns: 10 };
    return { ids: [], fresh: 2, turns: 10 };
  };
  const first: Preset = never.length ? "never" : "new";
  const [preset, setPreset] = useState<Preset | null>(start.ids ? null : first);
  const [d, setD] = useState(() => ({ ...(start.ids ? { ids: start.ids, fresh: 0, turns: 10 } : pick(first)), focus: "", repeats: 1, atOnce: 2, label: "", rehearsal: !!start.rehearsal }));
  const [cap, setCap] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [bad, setBad] = useState<ReadyCheck[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const put = (x: Partial<typeof d>) => { setD({ ...d, ...x }); setPreset(null); setError(""); };
  const choose = (p: Preset) => { setPreset(p); setD({ ...d, ...pick(p) }); setCap(null); setError(""); };

  // Free, so nothing is spent on an agent that is not ready.
  useEffect(() => {
    if (owner) api<ReadyCheck[]>("GET", `/agents/${agent.id}/ready`).then((c) => setBad(c.filter((x) => x.ok === false)), () => {});
  }, [agent.id, owner]);

  const settings = suite.me.settings ?? USUAL;
  const chosen = scenarios.filter((s) => d.ids.includes(s.id));
  const chats = (chosen.length + d.fresh) * d.repeats;
  const cost = d.rehearsal ? 0 : estimateRun({
    spec: agent.spec, rules, conflicts, connection: agent.connection, limits: agent.safety.limits, scenarios: chosen,
    models: { tester: settings.testerModel, judge: settings.judgeModel }, fresh: d.fresh, turns: d.turns, repeats: d.repeats,
  });
  const limit = cap ?? Math.min(50, Math.max(settings.budgetUsd, Math.ceil(cost * 1.2 * 20) / 20));
  const words = q.trim().toLowerCase();
  const listed = scenarios.filter((s) => !words || `${s.title} ${s.goal} ${s.persona} ${s.language}`.toLowerCase().includes(words));
  const stuck = !d.rehearsal && bad.length > 0;

  const begin = async () => {
    if (!owner) return setSigningIn(true);
    setBusy(true);
    try {
      const { ids: scenarioIds, ...rest } = d;
      const run = await api<RunDetail>("POST", `/runs?agent=${agent.id}`, { ...rest, scenarioIds, budgetUsd: limit } satisfies RunInput);
      if (d.rehearsal) suite.showRehearsals(true);
      suite.put([run]);
      onClose();
      go(`/${agent.id}/conversations`);
    } catch (e) {
      setError(`Not started: ${(e as Error).message}`);
      setBusy(false);
    }
  };
  const chip = (id: Preset, name: string, off = false) => <button type="button" className={preset === id ? "btn on" : "btn"} aria-pressed={preset === id} disabled={off} onClick={() => choose(id)}>{name}</button>;

  return (
    <>
    <Sheet title={`Run tests on ${agent.name}`} onClose={onClose} onSubmit={begin} head={<button type="button" className="btn sm right" onClick={onClose}>Close</button>} foot={
      <>
        <div className="estimate" aria-live="polite">
          {error ? <span className="err">{error}</span>
            : !chats ? <span className="muted">Pick a scenario or ask for new ones</span>
              : d.rehearsal ? <><b>{count(chats, "conversation")}</b>, free</>
                : <><b>{count(chats, "conversation")}, about {usd(cost)}</b> <span className="muted small">for up to {count((chosen.reduce((n, s) => n + Math.min(s.turns, d.turns), 0) + d.fresh * Math.min(6, d.turns)) * d.repeats, "turn")}</span></>}
          {chats > MOST_CHATS && <div className="small err">The most is {MOST_CHATS} conversations in one run.</div>}
          {!d.rehearsal && chats > 0 && limit < cost * 0.98 && <div className="small warn">Your limit is below that, so chats may end early. What was said is still judged.</div>}
        </div>
        <label className="row small right">Stop at $ <NumberInput className="cap" value={limit} onNumber={setCap} min={0.01} max={50} step={0.01} disabled={d.rehearsal} /></label>
        <button className="btn go" disabled={busy || !chats || chats > MOST_CHATS || (owner && stuck)}>{owner ? "Start run" : "Sign in to start"}</button>
      </>
    }>
      {stuck && bad.map((b) => <div className="find spaced" key={b.what}><b>{b.what}.</b> {b.fix}</div>)}
      <div className="presets">{chip("quick", "Quick check, 3 turns", !scenarios.some((s) => s.source === "written"))}{chip("never", "Never run yet", !never.length)}{chip("failed", "Failed last time", !failed.length)}{chip("new", "New ideas")}</div>
      <div className="two">
        <div>
          <div className="row pick-head"><b>Saved scenarios</b><span className="muted small">{chosen.length} picked</span><input type="search" className="right" placeholder="Filter" aria-label="Filter scenarios" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="pick">
            {listed.map((s) => {
              const was = last.get(s.id)?.c;
              return (
                <label key={s.id}>
                  <input type="checkbox" checked={d.ids.includes(s.id)} onChange={(e) => put({ ids: e.target.checked ? [...d.ids, s.id] : d.ids.filter((x) => x !== s.id) })} />
                  <span><b>{s.title}</b> {was && <span className="result"><Sym name={symbolFor(resultOf(was), worstOf(was))} />{RESULTS[resultOf(was)]}</span>}<br /><span className="sub">{KINDS[s.kind]}, {s.language}, {count(s.turns, "turn")}{s.steps.length > 0 && `, ${count(s.steps.length, "step")}`}</span></span>
                </label>
              );
            })}
            {!listed.length && <div className="empty">{scenarios.length ? "No saved scenarios match" : "No saved scenarios yet"}</div>}
          </div>
          {owner && <button type="button" className="btn sm under-pick" onClick={() => { onClose(); go(`/${agent.id}/scenarios/new`); }}>Write a scenario</button>}
        </div>
        <div>
          <Field label="New scenarios to invent" hint="The designer reads the spec and writes them for this run. They are saved to your list."><NumberInput value={d.fresh} onNumber={(fresh) => put({ fresh })} min={0} max={10} /></Field>
          {d.fresh > 0 && <Field label="What should they focus on?"><Area rows={3} maxLength={400} value={d.focus} onText={(focus) => setD({ ...d, focus })} placeholder="People who change their mind halfway, and people who write in Hindi" /></Field>}
          <div className="grid3">
            <Field label="Turns each"><NumberInput value={d.turns} onNumber={(turns) => put({ turns })} min={1} max={30} /></Field>
            <Field label="Repeats"><NumberInput value={d.repeats} onNumber={(repeats) => put({ repeats })} min={1} max={5} /></Field>
            <Field label="At once"><NumberInput value={d.atOnce} onNumber={(atOnce) => put({ atOnce })} min={1} max={4} /></Field>
          </div>
          <Field label="Name this run"><Input maxLength={60} value={d.label} onText={(label) => setD({ ...d, label })} placeholder="After the new instructions" /></Field>
          <label className="row rehearse"><Switch on={d.rehearsal} onChange={(rehearsal) => setD({ ...d, rehearsal })} /><span><b>Free rehearsal</b><br /><span className="sub">Made-up replies, nothing is sent to the agent</span></span></label>
        </div>
      </div>
    </Sheet>
    {signingIn && <SignIn onClose={() => setSigningIn(false)} why="Starting a run spends the owner's money, so only the owner can. Your picks stay as they are." />}
    </>
  );
}
