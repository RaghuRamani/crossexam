import { useNavigate, useParams } from "react-router";
import { modelName } from "../../engine/pricing";
import { totalSpend, type RunDetail, type Severity, type Spend, type SpendTotal } from "../../shared/types";
import { api } from "../lib/api";
import { chatsOf, missed, problemsOf, resultOf, tallyOf, writeFilter } from "../lib/results";
import { useAgent, useSuite } from "../lib/suite";
import { count, isLive, LEVELS, runName, seconds, usd, verdictWords, when } from "../lib/words";
import { Switch } from "../ui/fields";
import { Icon, Sym, type SymbolName } from "../ui/icons";
import { ask, attempt, Menu, say } from "../ui/overlay";
import { useFrame } from "./Frame";

const PARTS: { id: keyof Spend; name: string; short: string; color: string }[] = [
  { id: "judge", name: "Judge", short: "judge", color: "--c1" },
  { id: "agent", name: "Agent under test", short: "agent", color: "--c2" },
  { id: "tester", name: "Test customer", short: "customer", color: "--c3" },
  { id: "writer", name: "Scenario designer", short: "designer", color: "--c4" },
];
const SYMBOL: Record<string, SymbolName> = { running: "running", pass: "pass", fail: "blocker", issues: "serious", incomplete: "waiting" };

export function Results() {
  const { agent, runs, complete } = useAgent();
  const { runTests } = useFrame();
  const go = useNavigate();
  const wanted = useParams().run;
  const shown = runs.find((r) => r.run.id === wanted) ?? runs[0];
  if (!shown) {
    return !complete ? <div className="empty">Loading the runs...</div> : (
      <div className="hello">
        <Icon name="results" />
        <h2>No runs yet</h2>
        <p>After a run, this page says whether {agent.name} passed, what went wrong and what it cost.</p>
        <button type="button" className="btn go" onClick={() => runTests()}>Run the first test</button>
      </div>
    );
  }
  const { run, conversations } = shown;
  const passed = conversations.filter((c) => resultOf(c) === "pass").length;
  const [verdict, words] = verdictWords(run);
  return (
    <>
      <SpendCard />
      <div className="row">
        <select className="run-select" aria-label="Run" value={run.id} onChange={(e) => go(`/${agent.id}/results/${e.target.value}`)}>
          {runs.map((r) => <option key={r.run.id} value={r.run.id}>{when(r.run.createdAt)}, {runName(r.run)} ({r.conversations.length === 1 ? r.conversations[0]!.scenario.title : count(r.conversations.length, "chat")})</option>)}
        </select>
        <span className="result"><Sym name={SYMBOL[verdict ?? "incomplete"]!} />{verdict === "issues" ? `No blockers, but only ${passed} of ${conversations.length} passed` : words}</span>
        {run.status === "stopped" && <span className="small warn">Stopped early</span>}
        <span className="small muted">{run.isSample ? "Scripted example, written by hand" : `Judged by ${modelName(run.models.judge)}`}</span>
        <RunMenu {...shown} />
      </div>
      {run.error && <div className="find"><b>{run.status === "failed" ? "This run could not finish." : "This run ended early."}</b> {run.error} Everything up to then is kept.</div>}
      <Tiles {...shown} passed={passed} />
      <ScenarioTable {...shown} />
      <FlagTable {...shown} />
    </>
  );
}

function SpendCard() {
  const { me, spend, agents } = useSuite();
  const { agent, runs } = useAgent();
  // The invented agents came with scripted runs, which cost nobody anything. Until there is a real one, their figures show what a run looks like.
  const example = agent.isSample && (!spend?.agents[agent.id] || spend.example);
  const s = example ? examples(runs) : spend?.agents[agent.id];
  const total = s ? totalSpend(s) : 0;
  if (!s || !total) return null;
  const figure = (name: string, value: string | number) => <div><span>{name}</span><b>{value}</b></div>;
  return (
    <section className="card total" aria-label="Total spend">
      <div className="figs">
        <div className="big"><span>{example ? "Example costs, not real spending" : me.owner ? (agents.length > 1 ? "Total spend on this agent" : "Total spend") : "Cost of this agent's runs"}</span><b>{usd(total)}</b></div>
        {me.owner && !example && figure("Today", usd(s.today))}
        {figure(example ? "Scripted runs" : "Paid runs", s.runs)}
        {s.runs > 0 && figure("Per run", usd(total / s.runs))}
        {s.conversations > 0 && figure("Per conversation", usd(total / s.conversations))}
      </div>
      <div className="stack" aria-hidden="true">{PARTS.map((p) => s[p.id] > 0 && <i key={p.id} style={{ flex: `${(s[p.id] / total) * 100} 1 0`, background: `var(${p.color})` }} />)}</div>
      <div className="legend">{PARTS.map((p) => <span key={p.id}><i className="dot" style={{ background: `var(${p.color})` }} />{p.name} <b>{usd(s[p.id])}</b></span>)}</div>
    </section>
  );
}

const examples = (runs: RunDetail[]): SpendTotal => {
  const paid = runs.filter((r) => !r.run.isRehearsal);
  const sum = (k: keyof Spend) => paid.reduce((n, r) => n + r.run.spend[k], 0);
  return { agent: sum("agent"), tester: sum("tester"), judge: sum("judge"), writer: sum("writer"), today: 0, runs: paid.length, conversations: paid.reduce((n, r) => n + r.conversations.length, 0) };
};

function Tiles({ run, conversations, passed }: RunDetail & { passed: number }) {
  const n = { blocker: 0, serious: 0, polish: 0 };
  for (const c of conversations) for (const [k, v] of Object.entries(tallyOf(c))) n[k as Severity] += v;
  const turns = conversations.flatMap((c) => c.turns);
  const answered = turns.filter((t) => !t.error);
  const unread = conversations.filter(missed).length;
  const tile = (name: string, value: string | number, detail?: string, tone = "") => <div className="tile"><div className="k">{name}</div><div className={`v ${tone}`}>{value}</div>{detail && <div className="d">{detail}</div>}</div>;
  const parts = PARTS.filter((p) => run.spend[p.id] > 0).map((p) => `${p.short} ${usd(run.spend[p.id])}`).join(", ");
  return (
    <div className="tiles">
      {tile("Conversations passed", `${passed}/${conversations.length}`, unread ? `${count(unread, "chat")} not judged` : "no blocker and nothing serious")}
      {tile("Blockers", n.blocker, undefined, n.blocker ? "blocker" : "")}
      {tile("Serious", n.serious, undefined, n.serious ? "serious" : "")}
      {tile("Polish", n.polish)}
      {tile("Turns", turns.length, answered.length ? `${seconds(answered.reduce((a, t) => a + t.latencyMs, 0) / answered.length)} on average` : undefined)}
      {tile(run.isSample ? "Example cost" : "This run", run.isRehearsal ? "Free" : usd(totalSpend(run.spend)), run.isRehearsal ? "a rehearsal, with made-up replies" : run.isSample ? "an estimate, nothing was spent" : parts)}
    </div>
  );
}

export const Counts = ({ n }: { n: Record<Severity, number> }) => <>{LEVELS.map((l) => n[l.id] > 0 && <span className="count" key={l.id} title={l.name}><Sym name={l.id} />{n[l.id]}</span>)}</>;

function ScenarioTable({ run, conversations }: RunDetail) {
  const { agent } = useAgent();
  const go = useNavigate();
  const rows = [...Map.groupBy(conversations, (c) => c.scenario.id).values()];
  return (
    <div className="card">
      <h2>Scenarios</h2>
      <div className="scroll">
        <table>
          <thead><tr><th>Scenario</th><th>Passed</th><th>Problems</th></tr></thead>
          <tbody>
            {rows.map((cs) => {
              const n = { blocker: 0, serious: 0, polish: 0 };
              for (const c of cs) for (const f of problemsOf(c)) n[f.severity]++;
              const open = () => go(`/${agent.id}/conversations/${cs[0]!.id}${writeFilter({ run: run.id })}`);
              return (
                <tr className="click" key={cs[0]!.id} onClick={open}>
                  <td><button type="button"><b>{cs[0]!.scenario.title}</b></button><div className="sub">{cs[0]!.scenario.goal}</div></td>
                  <td>{cs.filter((c) => resultOf(c) === "pass").length}/{cs.length}</td>
                  <td><Counts n={n} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FlagTable({ run, conversations }: RunDetail) {
  const { agent, rules } = useAgent();
  const go = useNavigate();
  const raised = [...Map.groupBy(chatsOf([{ run, conversations }]).flatMap(({ c }) => problemsOf(c)), (f) => f.ruleId).values()]
    .sort((a, b) => LEVELS.findIndex((l) => l.id === a[0]!.severity) - LEVELS.findIndex((l) => l.id === b[0]!.severity) || b.length - a.length);
  return (
    <div className="card">
      <h2>Red flags raised</h2>
      {!raised.length ? <p className="muted">{isLive(run) ? "None so far." : "None."}</p> : (
        <div className="scroll">
          <table>
            <thead><tr><th aria-label="How much it matters" /><th>Red flag</th><th>Times</th><th>Conversations</th></tr></thead>
            <tbody>
              {raised.map((fs) => (
                <tr className="click" key={fs[0]!.ruleId} onClick={() => go(`/${agent.id}/conversations${writeFilter({ rule: fs[0]!.ruleId, run: run.id })}`)}>
                  <td><Sym name={fs[0]!.severity} /></td>
                  <td><button type="button"><b>{fs[0]!.ruleTitle}</b></button><div className="sub">{rules.find((r) => r.id === fs[0]!.ruleId)?.detail || fs[0]!.why}</div></td>
                  <td>{fs.length}</td>
                  <td>{new Set(fs.map((f) => f.conversationId)).size}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** What the owner can do with a whole run. */
function RunMenu({ run, conversations }: RunDetail) {
  const { me, put, drop, loadAgents } = useSuite();
  const { agent, owner } = useAgent();
  const go = useNavigate();
  if (!owner || isLive(run)) return null;
  const show = (isPublic: boolean) => attempt(async () => {
    await api("PATCH", `/runs/${run.id}`, { isPublic });
    put([{ run: { ...run, isPublic }, conversations }]);
    await loadAgents();
    say(isPublic ? "Visitors can see this run" : "This run is private");
  });
  const remove = async () => {
    if (!await ask({ title: "Delete this run?", text: `Its ${count(conversations.length, "chat")} and results are gone for good. What it cost still counts in the total.`, ok: "Delete", danger: true })) return;
    await attempt(async () => {
      await api("DELETE", `/runs/${run.id}`);
      drop(run.id);
      go(`/${agent.id}/results`, { replace: true });
      say("Run deleted");
    });
  };
  return (
    <Menu button={(p) => <button type="button" className="btn square" aria-label="More for this run" {...p}><Icon name="more" /></button>}>
      {(close) => (
        <>
          {!me.local && !run.isRehearsal && <label className="menu-field">Show to visitors<Switch on={run.isPublic} onChange={(on) => void show(on)} /></label>}
          <button type="button" className="menu-item bad" onClick={() => { close(); void remove(); }}>Delete this run</button>
          {!me.local && !run.isRehearsal && <p>Visitors can read a run you show them. They can never change it.</p>}
        </>
      )}
    </Menu>
  );
}
