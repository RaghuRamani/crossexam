import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { report } from "../../engine/report";
import { download } from "../lib/file";
import { chatsOf, filterChats, gist, idsFor, missed, problemsAt, problemsOf, readFilter, resultOf, RESULTS, worstOf, writeFilter, type Chat, type Filter } from "../lib/results";
import { useAgent, useSuite } from "../lib/suite";
import { count, isLive, runName, when } from "../lib/words";
import { Switch, walk } from "../ui/fields";
import { Icon, Sym } from "../ui/icons";
import { copy, Menu, say } from "../ui/overlay";
import { ChatView } from "./Chat";
import { symbolFor, Tools, useFrame } from "./Frame";
import { Review, type ReviewTab } from "./Review";

/* A list of chats, the chat itself, and a review. The question it answers: what went wrong, and where? */

export interface Focus {
  turn: number | null;
  problem: string | null;
  tab: ReviewTab;
}
const NOTHING: Focus = { turn: null, problem: null, tab: "problems" };

export function Conversations() {
  const { agent, runs, conflicts, complete, owner } = useAgent();
  const { rehearsals, showRehearsals } = useSuite();
  const { runTests } = useFrame();
  const go = useNavigate();
  const wanted = useParams().chat;
  const [params, setParams] = useSearchParams();
  const filter = readFilter(params);
  const q = useDeferredValue(filter.q);
  const all = useMemo(() => chatsOf(runs), [runs]);
  const list = filterChats(all, { ...filter, q });
  const chat = list.find((x) => x.c.id === wanted) ?? list[0];

  const [focus, setFocus] = useState<Focus>(NOTHING);
  const shown = useRef(chat?.c.id);
  if (shown.current !== chat?.c.id) {
    shown.current = chat?.c.id;
    if (focus !== NOTHING) setFocus(NOTHING);
  }
  // On a narrow screen the review would cover the chat, so it opens when asked for.
  const [review, setReview] = useState(() => innerWidth > 1120);

  // A link to a rehearsal brings the rehearsals with it.
  const { runs: everything } = useSuite();
  useEffect(() => {
    if (wanted && !rehearsals && everything.some((r) => r.run.isRehearsal && r.conversations.some((c) => c.id === wanted))) showRehearsals(true);
  }, [wanted, rehearsals, everything, showRehearsals]);

  const refine = (x: Partial<Filter>) => setParams(writeFilter({ ...filter, ...x }), { replace: true });
  const to = (id: string) => `/${agent.id}/conversations/${id}${writeFilter(filter)}`;
  const starting = runs.filter((r) => r.run.status === "preparing");

  if (!all.length && !starting.length) {
    return !complete ? <div className="empty">Loading the conversations...</div> : (
      <div className="hello">
        <Icon name="conversations" />
        <h2>No conversations yet</h2>
        <p>Run a test and every chat with {agent.name} shows up here, with its problems marked.</p>
        <button type="button" className="btn go" onClick={() => runTests()}>Run the first test</button>
      </div>
    );
  }
  return (
    <div className={["panes", review && "with-review", wanted && "reading"].filter(Boolean).join(" ")}>
      <Tools>
        <i className="gap" />
        <SendToDevs chat={chat} list={list} agentName={agent.name} />
        <button type="button" className="btn square review-btn" aria-label="Review panel" aria-pressed={review} onClick={() => setReview(!review)}><Icon name="panel" /></button>
      </Tools>
      <section className="pane-list" aria-label="All conversations">
        <div className="search-bar">
          <input type="search" placeholder="Search" aria-label="Search messages or an id" value={filter.q} onChange={(e) => refine({ q: e.target.value })} />
          <FilterMenu filter={filter} all={all} refine={refine} />
        </div>
        <Tokens filter={filter} all={all} topic={conflicts.find((c) => c.id === filter.decision)?.title} refine={refine} />
        <div className="entries" onKeyDown={walk}>
          {starting.map(({ run }) => <div className="starting" key={run.id}><Sym name="running" /><span><b>Starting {run.label || "the run"}</b><br />New scenarios are written first, which takes about a minute.</span></div>)}
          {[...Map.groupBy(list, (x) => x.run)].map(([run, chats]) => (
            <section key={run.id}>
              <h3><span className="cut" title={runName(run)}>{runName(run)}</span><time>{when(run.createdAt)}</time></h3>
              {chats.map((x) => <Entry key={x.c.id} chat={x} on={x === chat} to={to(x.c.id)} />)}
            </section>
          ))}
          {!list.length && !starting.length && <div className="empty">Nothing matches.<br /><button type="button" className="link" onClick={() => setParams({}, { replace: true })}>Clear the filter</button></div>}
          {!complete && <div className="starting"><Sym name="running" /><span>Loading older runs</span></div>}
        </div>
      </section>
      {chat ? (
        <>
          <ChatView key={chat.c.id} chat={chat} focus={focus} onFocus={(f) => { setFocus({ ...focus, ...f }); if (f.tab) setReview(true); }} onBack={() => go(`/${agent.id}/conversations${writeFilter(filter)}`)} />
          <Review key={`review ${chat.c.id}`} chat={chat} owner={owner && !isLive(chat.run)} focus={focus} onFocus={(f) => setFocus({ ...focus, ...f })} onClose={() => setReview(false)} />
        </>
      ) : <><section className="chat"><div className="empty">Pick a conversation.</div></section><aside className="review" /></>}
    </div>
  );
}

function Entry({ chat: { c }, on, to }: { chat: Chat; on: boolean; to: string }) {
  return (
    <Link data-row to={to} className={on ? "on" : undefined} aria-current={on ? "true" : undefined}>
      <Sym name={c.status === "waiting" ? "waiting" : symbolFor(resultOf(c), worstOf(c))} />
      <span className="text"><b>{c.scenario.title}</b><small>{gist(c)}</small><span className="wave" aria-hidden="true">{c.turns.map((t) => <i key={t.index} className={waveOf(c, t.index)} />)}</span></span>
    </Link>
  );
}

/** One bar for each turn. The taller it is, the worse the turn went. */
export const waveOf = (c: Chat["c"], turn: number) => problemsAt(c, turn)[0]?.severity ?? (missed(c) ? "unjudged" : "");

const SHOW = [["", "Everything"], ...Object.entries(RESULTS)] as [string, string][];

function FilterMenu({ filter, all, refine }: { filter: Filter; all: Chat[]; refine: (f: Partial<Filter>) => void }) {
  const { runs, rules } = useAgent();
  const { rehearsals, showRehearsals } = useSuite();
  const seen = new Map(all.flatMap((x) => problemsOf(x.c).map((f) => [f.ruleId, rules.find((r) => r.id === f.ruleId)?.title ?? f.ruleTitle] as const)));
  return (
    <Menu button={(p) => <button type="button" className="btn square" aria-label="Filter" {...p}><Icon name="filter" /></button>}>
      {() => (
        <>
          <div className="menu-head">Show</div>
          {SHOW.map(([id, name]) => <button type="button" key={id} className="menu-item" aria-pressed={filter.result === id} onClick={() => refine({ result: id })}><span className="tick">{filter.result === id && "✓"}</span>{name}</button>)}
          <hr />
          <label className="menu-field">Problem
            <select value={filter.rule} onChange={(e) => refine({ rule: e.target.value })}>
              <option value="">Any</option>
              {[...seen].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label className="menu-field">Run
            <select value={filter.run} onChange={(e) => refine({ run: e.target.value })}>
              <option value="">All runs</option>
              {runs.map(({ run }) => <option key={run.id} value={run.id}>{when(run.createdAt)}, {runName(run)}</option>)}
            </select>
          </label>
          <label className="menu-field">Free rehearsals<Switch on={rehearsals} onChange={showRehearsals} /></label>
        </>
      )}
    </Menu>
  );
}

function Tokens({ filter, all, topic, refine }: { filter: Filter; all: Chat[]; topic?: string; refine: (f: Partial<Filter>) => void }) {
  const { runs, rules } = useAgent();
  const { rehearsals, showRehearsals } = useSuite();
  const token = (name: string, off: () => void) => <button type="button" className="token" key={name} aria-label={`Stop filtering by ${name}`} onClick={off}>{name}<span aria-hidden="true">×</span></button>;
  const run = runs.find((r) => r.run.id === filter.run)?.run;
  const rule = rules.find((r) => r.id === filter.rule)?.title ?? all.flatMap((x) => x.c.findings).find((f) => f.ruleId === filter.rule)?.ruleTitle;
  return (
    <div className="tokens">
      {filter.result && token(RESULTS[filter.result as keyof typeof RESULTS] ?? filter.result, () => refine({ result: "" }))}
      {filter.rule && token(rule ?? "One problem", () => refine({ rule: "" }))}
      {filter.decision && token(topic ?? "One decision", () => refine({ decision: "" }))}
      {filter.run && token(run ? when(run.createdAt) : "One run", () => refine({ run: "" }))}
      {rehearsals && token("With rehearsals", () => showRehearsals(false))}
    </div>
  );
}

function SendToDevs({ chat, list, agentName }: { chat?: Chat; list: Chat[]; agentName: string }) {
  const save = () => {
    download(`${agentName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${new Date().toLocaleDateString("en-CA")}.csv`, report(list.map(({ run, c }) => ({ run, conversation: c }))), "text/csv;charset=utf-8");
    say("CSV saved to your downloads");
  };
  return (
    <Menu button={(p) => <button type="button" className="btn" {...p}><Icon name="share" />Send to devs</button>}>
      {(close) => (
        <>
          <button type="button" className="menu-item" disabled={!chat} onClick={() => { close(); void copy(idsFor(chat!)); }}><Icon name="copy" />Copy the ids of this chat</button>
          <button type="button" className="menu-item" disabled={!list.length} onClick={() => { close(); save(); }}><Icon name="doc" />Export {list.length === 1 ? "this chat" : `these ${count(list.length, "chat")}`} as CSV</button>
          <p>The CSV has one line per message, with its reply id and problems.</p>
        </>
      )}
    </Menu>
  );
}
