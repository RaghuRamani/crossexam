import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { priceOf } from "../../engine/pricing";
import type { Finding, RunDetail } from "../../shared/types";
import { api } from "../lib/api";
import { missed, problemsOf, resultOf, RESULTS, tallyOf, worstOf, type Chat } from "../lib/results";
import { useAgent, useSuite } from "../lib/suite";
import { KINDS, problemWords, runName, seconds, usd, when } from "../lib/words";
import { Tabs, walk } from "../ui/fields";
import { Icon, Sym } from "../ui/icons";
import { ask, attempt, copy, say } from "../ui/overlay";
import type { Focus } from "./Conversations";
import { symbolFor } from "./Frame";

export type ReviewTab = "problems" | "turn" | "about";
interface Props {
  chat: Chat;
  /** The owner may set problems aside, once the run is over. */
  owner: boolean;
  focus: Focus;
  onFocus: (f: Partial<Focus>) => void;
}

export function Review({ onClose, ...props }: Props & { onClose: () => void }) {
  const { chat: { c }, focus, onFocus } = props;
  const n = problemsOf(c).length;
  const Tab = { problems: Problems, turn: TurnTab, about: About }[focus.tab];
  return (
    <aside className="review" aria-label="Review">
      <div className="review-head">
        <Tabs label="Review" value={focus.tab} onChange={(tab) => onFocus({ tab })} tabs={[
          { id: "problems", name: n ? <>Problems <em>{n}</em></> : "Problems" },
          { id: "turn", name: focus.turn === null ? "Turn" : `Turn ${focus.turn + 1}` },
          { id: "about", name: "About" },
        ]} />
        <button type="button" className="btn square close" aria-label="Close the review panel" onClick={onClose}>×</button>
      </div>
      <div className="body"><Tab {...props} /></div>
    </aside>
  );
}

const TITLE = { ...RESULTS, running: "Still running" };

function Problems({ chat, owner, focus, onFocus }: Props) {
  const { c } = chat;
  const all = problemsOf(c);
  const aside = c.findings.filter((f) => f.dismissed);
  const at = all.findIndex((f) => f.id === focus.problem);
  const result = resultOf(c);
  const list = useRef<HTMLDivElement>(null);
  const pick = (f?: Finding) => f && onFocus({ problem: f.id, turn: f.turn });
  // Only the panel scrolls. scrollIntoView would move the page too.
  useEffect(() => {
    const row = list.current?.querySelector(".on");
    const body = list.current?.closest(".body");
    if (!row || !body) return;
    const off = row.getBoundingClientRect().top - body.getBoundingClientRect().top;
    if (off < 0 || off > body.clientHeight * 0.6) body.scrollTop += off - 80;
  }, [focus.problem]);
  return (
    <>
      <div className="verdict">
        <Sym name={symbolFor(result, worstOf(c))} />
        <div><b>{TITLE[result]}</b><small>{problemWords(tallyOf(c)) || (result === "pass" ? "No problems found" : "Nothing found so far")}</small></div>
        {all.length > 1 && (
          <div className="step">
            <button type="button" className="btn square" aria-label="Previous problem" disabled={at <= 0} onClick={() => pick(all[at - 1])}><Icon name="up" /></button>
            <button type="button" className="btn square" aria-label="Next problem" disabled={at === all.length - 1} onClick={() => pick(all[at + 1])}><Icon name="down" /></button>
          </div>
        )}
      </div>
      {missed(c) && <Missed chat={chat} owner={owner} />}
      <div className="issues" ref={list} onKeyDown={walk}>
        {all.map((f) => {
          const on = f.id === focus.problem;
          return (
            <div key={f.id} role="presentation" className="issue">
              <button type="button" data-row className={on ? "on" : undefined} aria-expanded={on} onClick={() => (on ? onFocus({ problem: null }) : pick(f))}>
                <Sym name={f.severity} /><b>{f.ruleTitle}</b><small>Turn {f.turn + 1}</small>
              </button>
              {on && <Detail f={f} chat={chat} owner={owner} />}
            </div>
          );
        })}
      </div>
      {aside.length > 0 && (
        <>
          <h4>Set aside, so they do not count</h4>
          <div className="issues">
            {aside.map((f) => <div className="issue aside" key={f.id}><Sym name={f.severity} /><b>{f.ruleTitle}</b>{owner ? <SetAside f={f} chat={chat} to={false}>Bring back</SetAside> : <small>Turn {f.turn + 1}</small>}</div>)}
          </div>
        </>
      )}
    </>
  );
}

function Detail({ f, chat, owner }: { f: Finding; chat: Chat; owner: boolean }) {
  const { agent, rules, conflicts } = useAgent();
  const rule = rules.find((r) => r.id === f.ruleId);
  const conflict = conflicts.find((c) => c.id === f.conflictId);
  return (
    <div className="detail">
      {f.quote && <><h4>It said</h4><blockquote>{f.quote}</blockquote></>}
      <h4>Why it matters</h4><p>{f.why}</p>
      {f.expected && <><h4>What the spec wants</h4><p>{f.expected}</p></>}
      <p className="fine">
        {f.source !== "judge" ? "Found by an automatic check" : chat.run.isSample ? "An example of what the judge finds" : "Found by the judge"}{rule?.specRef && `, spec: ${rule.specRef}`}.
        {conflict && <> {conflict.status === "open" ? "Waiting on a decision" : "Decided"}: <Link className="link" to={`/${agent.id}/decisions/${conflict.id}`}>{conflict.title}</Link></>}
      </p>
      {owner && <SetAside f={f} chat={chat} to>Not a problem? Set it aside</SetAside>}
    </div>
  );
}

/** The owner has the last word. The results change with it. */
function SetAside({ f, chat, to, children }: { f: Finding; chat: Chat; to: boolean; children: string }) {
  const { put } = useSuite();
  const save = async (dismissed: boolean) => put([await api<RunDetail>("PATCH", `/runs/${chat.run.id}/findings/${f.id}`, { dismissed })]);
  return <button type="button" className="link small" onClick={() => attempt(async () => { await save(to); say(to ? "Set aside" : "It counts again", () => save(!to)); })}>{children}</button>;
}

function Missed({ chat: { run, c }, owner }: { chat: Chat; owner: boolean }) {
  const { put, runs } = useSuite();
  const { agent } = useAgent();
  const waiting = runs.find((r) => r.run.id === run.id)?.conversations.filter(missed) ?? [];
  const judge = async () => {
    const price = priceOf(run.models.judge);
    // The spec and the rules, the chat itself, and the answer.
    const guess = waiting.length * ((agent.spec.length / 3.4 + 1500 + 160 * c.turns.length) * price.input + 1500 * price.output) / 1e6;
    const budgetUsd = Math.max(0.05, Math.ceil(guess * 1.6 * 20) / 20);
    const text = `About ${usd(guess)}, and it stops at ${usd(budgetUsd)}. No messages go to the agent.`;
    if (!await ask({ title: waiting.length > 1 ? `Judge the ${waiting.length} missed chats of this run?` : "Judge this chat?", text, ok: "Judge" })) return;
    await attempt(async () => put([await api<RunDetail>("POST", `/runs/${run.id}/judge`, { budgetUsd })]));
  };
  return (
    <div className="note">
      <b>The judge has not read this chat</b>
      <p>{c.error || "It was not asked."} Only the automatic checks count here.</p>
      {owner && !run.isRehearsal && <button type="button" className="btn sm" onClick={() => void judge()}>Judge the missed chats</button>}
    </div>
  );
}

const Row = ({ label, children, warn }: { label: string; children: React.ReactNode; warn?: boolean }) => <div><dt>{label}</dt><dd className={warn ? "warn" : undefined}>{children}</dd></div>;
const CopyRow = ({ label, id }: { label: string; id: string }) => id ? <Row label={label}><code>{id}</code><button type="button" className="btn square" aria-label={`Copy the ${label.toLowerCase()}`} onClick={() => void copy(id)}><Icon name="copy" /></button></Row> : null;

function TurnTab({ chat: { c }, focus }: Props) {
  const { rules } = useAgent();
  const t = c.turns[focus.turn ?? 0];
  if (!t) return <div className="empty">No turns yet.</div>;
  const slow = rules.map((r) => (r.check?.type === "slow" ? r.check.seconds : Infinity)).reduce((a, b) => Math.min(a, b), Infinity);
  const json = (x: unknown) => (JSON.stringify(x, null, 1) ?? "Nothing").slice(0, 6000);
  return (
    <>
      <div className="verdict"><div><b>Turn {t.index + 1}</b><small>of {c.turns.length}</small></div></div>
      <dl>
        <Row label="Reply time" warn={t.latencyMs > slow * 1000}>{t.error ? "No reply" : seconds(t.latencyMs)}</Row>
        <Row label="Look-ups">{t.tools.length || "None"}</Row>
      </dl>
      {t.tools.map((x, i) => (
        <details className="tool" key={i}>
          <summary><b>{x.name}</b></summary>
          {x.input !== undefined && <><h4>Asked</h4><pre>{json(x.input)}</pre></>}
          <h4>Got back</h4><pre>{json(x.output)}</pre>
        </details>
      ))}
      <h4>For devs</h4>
      <dl><CopyRow label="Reply id" id={t.externalId} /><CopyRow label="Session id" id={c.id} /></dl>
    </>
  );
}

function About({ chat: { run, c } }: Props) {
  const ended = c.status === "done" ? (c.turns.length < c.scenario.turns ? "The customer was finished" : "The longest chat allowed") : c.error;
  return (
    <>
      <div className="verdict"><div><b>{c.scenario.goal}</b><small>What this customer wanted</small></div></div>
      <dl>
        <Row label="Customer">{c.scenario.persona}</Row>
        <Row label="Kind">{KINDS[c.scenario.kind]}</Row>
        <Row label="Language">{c.scenario.language}</Row>
        <Row label="Run">{when(run.createdAt)}, {runName(run)}</Row>
        {ended && <Row label="Ended">{ended}</Row>}
        {c.goalMet !== null && <Row label="Got what they wanted">{c.goalMet ? "Yes" : "No"}</Row>}
        <CopyRow label="Session id" id={c.id} />
      </dl>
      {c.summary && <><h4>{run.isSample ? "What a judge's note looks like" : "What the judge made of it"}</h4><p className="judge-note">{c.summary}</p></>}
      {c.rejected > 0 && <p className="fine">{c.rejected === 1 ? "One claim was" : `${c.rejected} claims were`} thrown out, because the words the judge quoted are not in the reply.</p>}
    </>
  );
}
