import { createContext, use, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from "react-router";
import { brand } from "../../shared/brand";
import { totalSpend, type RunDetail } from "../../shared/types";
import { api } from "../lib/api";
import { resultOf, RESULTS, worstOf } from "../lib/results";
import { AgentProvider, useAgent, useSuite } from "../lib/suite";
import { count, isLive, usd, useTitle } from "../lib/words";
import { Icon, Ring, Sym, type IconName, type SymbolName } from "../ui/icons";
import { ask, attempt, Menu, say } from "../ui/overlay";
import { Account, AccountMenu } from "./Account";
import { AddAgent } from "./AddAgent";
import { FirstSteps } from "./Welcome";
import { AgentPage } from "./Agents";
import { Conversations } from "./Conversations";
import { Decisions } from "./Decisions";
import { Results } from "./Results";
import { RedFlags } from "./Rules";
import { RunTests, type RunStart } from "./RunTests";
import { ScenarioForm, Scenarios } from "./Scenarios";

const PAGES: { path: string; name: string; icon: IconName }[] = [
  { path: "conversations", name: "Conversations", icon: "conversations" },
  { path: "results", name: "Run results", icon: "results" },
  { path: "scenarios", name: "Scenarios", icon: "scenarios" },
  { path: "rules", name: "Rules", icon: "rules" },
  { path: "agents", name: "Agents", icon: "agents" },
];

/* What a page may ask of the frame around it. */

interface FrameTools {
  slot: HTMLElement | null;
  runTests: (start?: RunStart) => void;
  addAgent: () => void;
}
const FrameContext = createContext<FrameTools>({ slot: null, runTests: () => {}, addAgent: () => {} });
export const useFrame = () => use(FrameContext);

/** Puts a page's own buttons in the bar at the top. */
export function Tools({ children }: { children: ReactNode }) {
  const { slot } = useFrame();
  return slot && createPortal(children, slot);
}

const LAST = "agent";
export function Home() {
  const { agents } = useSuite();
  const last = localStorage.getItem(LAST);
  const agent = agents.find((a) => a.id === last) ?? agents[0];
  return agent ? <Navigate to={`/${agent.id}/conversations`} replace /> : <NoAgents />;
}

function NoAgents() {
  const { me } = useSuite();
  const go = useNavigate();
  const [adding, setAdding] = useState(false);
  useTitle("Agents");
  return (
    <div className="hello">
      <Icon name="agents" />
      <h2>{me.owner ? "Add your first agent" : "Nothing here yet"}</h2>
      <p>{me.owner ? "Say what it is for, what it must never do and how to reach it. Then start testing." : "The owner has not shown any agent. If that is you, sign in."}</p>
      {me.owner ? <button type="button" className="btn go" onClick={() => setAdding(true)}>Add an agent</button> : <Account />}
      {adding && <AddAgent onClose={() => setAdding(false)} onAdded={(id) => go(`/${id}/agents`)} />}
    </div>
  );
}

export function Frame() {
  const id = useParams().agent!;
  const blank = (inside: ReactNode) => <div className="app"><aside className="side"><div className="brand">{brand.name}</div></aside><div className="page"><main>{inside}</main></div></div>;
  return (
    <AgentProvider id={id} waiting={blank(<div className="empty">Loading...</div>)} missing={blank(
      <div className="hello">
        <Icon name="agents" />
        <h2>This agent is not here</h2>
        <p>It was removed, or it is private and you are not signed in.</p>
        <Link className="btn go" to="/">See the others</Link>
        <Account />
      </div>,
    )}>
      <Inside />
    </AgentProvider>
  );
}

function Inside() {
  const { agents } = useSuite();
  const { agent, conflicts } = useAgent();
  const go = useNavigate();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [running, setRunning] = useState<RunStart | null>(null);
  const [adding, setAdding] = useState(false);
  const { pathname, state } = useLocation();
  const path = pathname.split("/")[2] ?? "";
  const tab = path === "decisions" ? "rules" : path;
  const page = PAGES.find((p) => p.path === tab);
  const waiting = conflicts.filter((c) => c.status === "open").length;
  useTitle(page?.name ?? agent.name);
  useEffect(() => localStorage.setItem(LAST, agent.id), [agent.id]);
  // Another page can send someone here to start a run. Taken once, so going back does not open it again.
  const asked = (state as { run?: RunStart } | null)?.run;
  useEffect(() => {
    if (!asked) return;
    setRunning(asked);
    go(pathname, { replace: true, state: null });
  }, [asked, go, pathname]);

  return (
    <FrameContext value={{ slot, runTests: (start = {}) => setRunning(start), addAgent: () => setAdding(true) }}>
      <div className={path === "conversations" || path === "decisions" ? "app full" : "app"}>
        <aside className="side">
          <div className="brand">{brand.name}</div>
          <label className="testing">
            <span>Testing</span>
            <select value={agent.id} onChange={(e) => go(`/${e.target.value}/${tab}`)}>
              {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <nav aria-label="Sections">
            {PAGES.map((p) => (
              <Link key={p.path} to={`/${agent.id}/${p.path}`} className={p.path === tab ? "on" : undefined} aria-current={p.path === tab ? "page" : undefined}>
                <Icon name={p.icon} /><span>{p.name}</span>
                {p.path === "rules" && waiting > 0 && <em aria-label={`${count(waiting, "decision")} waiting`}>{waiting}</em>}
              </Link>
            ))}
          </nav>
          <FirstSteps />
          <Spend />
          <Account />
        </aside>
        <div className="page">
          <header className="top">
            <h1>{page?.name}</h1>
            <div className="tools" ref={setSlot} />
            <div className="live"><Island /></div>
            <AccountMenu />
            <button type="button" className="btn go run-btn" onClick={() => setRunning({})}>Run tests</button>
          </header>
          <main key={`${agent.id} ${path}`} className="enter">
            <Routes>
              <Route path="conversations/:chat?" element={<Conversations />} />
              <Route path="results/:run?" element={<Results />} />
              <Route path="scenarios" element={<Scenarios />} />
              <Route path="scenarios/:scenario" element={<ScenarioForm />} />
              <Route path="rules" element={<RedFlags />} />
              <Route path="decisions/:decision?" element={<Decisions />} />
              <Route path="agents" element={<AgentPage />} />
              <Route path="*" element={<Navigate to={`/${agent.id}/conversations`} replace />} />
            </Routes>
          </main>
        </div>
      </div>
      {running && <RunTests key={agent.id} start={running} onClose={() => setRunning(null)} />}
      {adding && <AddAgent onClose={() => setAdding(false)} onAdded={(id) => go(`/${id}/agents`)} />}
    </FrameContext>
  );
}

/** Everything spent so far, on every agent, always in view. */
function Spend() {
  const { me, spend } = useSuite();
  const { agent } = useAgent();
  if (!spend) return null;
  const { all, example } = spend;
  return (
    <Link className="spend" to={`/${agent.id}/results`}>
      <span>{me.owner ? "Total spend" : example ? "Example costs" : "Cost of these runs"}</span>
      <b>{usd(totalSpend(all))}</b>
      <span>{me.owner && `${usd(all.today)} today, `}{count(all.runs, example ? "scripted run" : "run")}</span>
    </Link>
  );
}

/* The run going on now: one capsule in the bar. The details open from it. */

function Island() {
  const { runs } = useSuite();
  const going = runs.filter((r) => isLive(r.run));
  const first = going[0]?.run;
  if (!first) return null;
  const spent = totalSpend(first.spend);
  return (
    <Menu button={(p) => (
      <button type="button" className="island" {...p}>
        {first.status === "preparing" ? <Sym name="running" /> : <Ring part={first.isRehearsal ? first.counts.finished / Math.max(1, first.counts.conversations) : spent / first.budgetUsd} />}
        <b>{first.status === "preparing" ? "Starting" : first.isRehearsal ? "Free rehearsal" : first.label || "Run"}</b>
        <span>{first.isRehearsal ? `${first.counts.finished} of ${first.counts.conversations}` : `${usd(spent)} of ${usd(first.budgetUsd)}`}</span>
      </button>
    )}>
      {(close) => going.map((d) => <LiveRun key={d.run.id} {...d} close={close} />)}
    </Menu>
  );
}

function LiveRun({ run, conversations, close }: RunDetail & { close: () => void }) {
  const { me } = useSuite();
  const go = useNavigate();
  const stop = async () => {
    close();
    if (!await ask({ title: "Stop this run?", text: "Turns under way finish, and what was said so far is judged.", ok: "Stop", danger: true })) return;
    if (await attempt(() => api("POST", `/runs/${run.id}/stop`))) say("Stopping after the turns under way");
  };
  return (
    <>
      <div className="menu-head">{run.label || run.agentName}<span>{run.isRehearsal ? "Free" : `${usd(totalSpend(run.spend))} of ${usd(run.budgetUsd)}`}</span></div>
      {conversations.map((c) => {
        const result = resultOf(c);
        return (
          <button type="button" className="menu-item" key={c.id} onClick={() => { close(); go(`/${run.agentId}/conversations/${c.id}`); }}>
            <Sym name={c.status === "waiting" ? "waiting" : symbolFor(result, worstOf(c))} />
            <span className="cut">{c.scenario.title}</span>
            <em>{c.status === "talking" ? `Turn ${Math.max(1, c.turns.length)}` : c.status === "judging" ? "Being judged" : c.status === "waiting" ? "Waiting" : RESULTS[result]}</em>
          </button>
        );
      })}
      {run.status === "preparing" && <p>New scenarios are written first, which takes about a minute.</p>}
      {me.owner && <div className="menu-foot"><button type="button" className="btn sm bad" onClick={() => void stop()}>Stop this run</button></div>}
    </>
  );
}

export const symbolFor = (result: ReturnType<typeof resultOf>, worst: ReturnType<typeof worstOf>): SymbolName =>
  result === "running" ? "running" : result === "pass" ? "pass" : result === "incomplete" ? "waiting" : worst ?? "blocker";
