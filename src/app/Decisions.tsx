import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import type { Conflict, ConflictInput } from "../../shared/types";
import { api, newId } from "../lib/api";
import { countedIn, tally, writeFilter } from "../lib/results";
import { useAgent } from "../lib/suite";
import { count, times } from "../lib/words";
import { Area, Field, Input, walk } from "../ui/fields";
import { Icon, Sym } from "../ui/icons";
import { attempt, EditSheet } from "../ui/overlay";
import { Tools } from "./Frame";
import { RuleTabs } from "./Rules";

type Settled = Exclude<Conflict["status"], "open">;
const OUTCOME: Record<Settled, { title: string; after: string }> = {
  spec: { title: "The spec stands", after: "The judge still holds the agent to the spec here." },
  agent: { title: "The agent's way is accepted", after: "The judge follows this decision and no longer reports the difference." },
  custom: { title: "Decided", after: "The judge follows this decision instead of the spec." },
};
const PICKS: Record<Settled, { text: (c: Conflict) => string; after: string }> = {
  spec: { text: () => "The spec stands.", after: "The judge keeps reporting it, so the agent can be fixed." },
  agent: { text: (c) => `The agent's way is accepted: ${c.agentSays}`, after: "The judge stops reporting it from the next run." },
  custom: { text: () => "", after: "The judge follows your words here instead of the spec." },
};

/** Where the spec and the agent's own instructions disagree, someone has to choose. */
export function Decisions() {
  const { agent, conflicts, runs, owner } = useAgent();
  const go = useNavigate();
  const wanted = useParams().decision;
  const [editing, setEditing] = useState<Conflict | "new" | null>(null);
  const seen = useMemo(() => tally(runs, "conflictId"), [runs]);
  const open = conflicts.filter((c) => c.status === "open");
  const done = conflicts.filter((c) => c.status !== "open");
  const shown = conflicts.find((c) => c.id === wanted) ?? open[0] ?? done[0];
  const list = (title: string, items: Conflict[]) => items.length > 0 && (
    <section>
      <h3>{title}<time>{items.length}</time></h3>
      {items.map((c) => (
        <Link data-row key={c.id} to={`/${agent.id}/decisions/${c.id}`} className={c === shown ? "on" : undefined} aria-current={c === shown ? "true" : undefined}>
          <Sym name={c.status === "open" ? "waiting" : "pass"} />
          <span className="text"><b>{c.title}</b><small>{c.status !== "open" ? OUTCOME[c.status].title : seen.has(c.id) ? `Came up ${times(seen.get(c.id)!)} ${countedIn(runs)}` : "Not seen in tests yet"}</small></span>
        </Link>
      ))}
    </section>
  );
  return (
    <>
      <Tools>
        <RuleTabs tab="decisions" /><i className="gap" />
        {owner && <button type="button" className="btn" onClick={() => setEditing("new")}><Icon name="plus" />New decision</button>}
      </Tools>
      {!shown ? (
        <div className="hello"><Icon name="scale" /><h2>Nothing to decide</h2><p>When the spec and the agent's own instructions disagree, write the difference down here and settle it.</p></div>
      ) : (
        <div className={wanted ? "panes two-pane reading" : "panes two-pane"}>
          <section className="pane-list" aria-label="Decisions"><div className="entries plain-entries" onKeyDown={walk}>{list("Waiting for you", open)}{list("Settled", done)}</div></section>
          <Detail key={shown.id} c={shown} seen={seen.get(shown.id) ?? 0} onEdit={() => setEditing(shown)} onBack={() => go(`/${agent.id}/decisions`)} />
        </div>
      )}
      {editing && <DecisionSheet c={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function Detail({ c, seen, onEdit, onBack }: { c: Conflict; seen: number; onEdit: () => void; onBack: () => void }) {
  const { agent, conflicts, runs, owner, change } = useAgent();
  const go = useNavigate();
  const [pick, setPick] = useState<Settled | null>(null);
  const [text, setText] = useState("");
  const settled = c.status !== "open" ? c.status : null;
  const save = (next: Conflict) => api("PUT", `/agents/${agent.id}/conflicts/${c.id}`, next);
  const put = (next: Conflict, message: string) => change(message, (d) => ({ ...d, conflicts: d.conflicts.map((x) => (x.id === c.id ? next : x)) }), () => save(next), () => save(c));
  const choose = (k: Settled) => {
    setPick(pick === k ? null : k);
    setText(PICKS[k].text(c).slice(0, 800));
  };
  const record = () => attempt(async () => {
    const open = conflicts.filter((x) => x.status === "open");
    const at = open.findIndex((x) => x.id === c.id);
    const next = open[at + 1] ?? open[at - 1];
    // On a phone the list is one tap away. Beside it, go straight to the next one.
    if (innerWidth > 760) go(`/${agent.id}/decisions/${(next ?? c).id}`);
    await put({ ...c, status: pick!, ruling: text.trim() }, next ? `Decided. ${count(open.length - 1, "decision")} left` : "Decided. That was the last one");
  });
  const side = (k: Settled, title: string, says: string) => (
    <button type="button" className={pick === k ? "side-card on" : "side-card"} aria-pressed={pick === k} disabled={!!settled || !owner} onClick={() => choose(k)}><span className="radio" /><b>{title}</b><p>{says}</p></button>
  );
  return (
    <section className="decision" aria-label={c.title}>
      <div className="decision-in">
        <button type="button" className="btn square back" aria-label="Back to the list" onClick={onBack}><Icon name="back" /></button>
        <header>
          <div>
            <h2>{c.title}</h2>
            <p>{c.specRef ? `Spec: ${c.specRef}` : "No place in the spec given"}{seen > 0 && <>. <Link className="link" to={`/${agent.id}/conversations${writeFilter({ decision: c.id })}`}>Came up {times(seen)} {countedIn(runs)}</Link></>}</p>
          </div>
          {owner && <button type="button" className="btn sm" onClick={onEdit}><Icon name="edit" />Edit</button>}
        </header>
        {!settled && <h3>Which one is right?</h3>}
        <div className="versus">{side("spec", "The spec says", c.specSays)}{side("agent", "The agent is told", c.agentSays)}</div>
        {settled ? (
          <div className="outcome">
            <Sym name="pass" />
            <div><b>{OUTCOME[settled].title}</b>{c.ruling && <p>{c.ruling}</p>}<small>{OUTCOME[settled].after}</small></div>
            {owner && <button type="button" className="btn sm" onClick={() => attempt(() => put({ ...c, status: "open", ruling: "" }, "Reopened"))}>Reopen</button>}
          </div>
        ) : !owner ? <p className="fine">Nobody has decided yet. Until then, the spec wins.</p> : (
          <>
            <button type="button" className="link own" aria-pressed={pick === "custom"} onClick={() => choose("custom")}>Neither. I'll write what should happen</button>
            {pick ? (
              <form className="decide" onSubmit={(e) => { e.preventDefault(); void record(); }}>
                <Field label={pick === "custom" ? "What should happen?" : "Your decision"}><Area required rows={2} maxLength={800} autoFocus={pick === "custom"} value={text} onText={setText} placeholder="Ask which hotel first. Say yes only for the two that take pets." /></Field>
                <div className="row"><small>{PICKS[pick].after}</small><i className="gap" /><button className="btn go">Record decision</button></div>
              </form>
            ) : <p className="fine">Until you decide, the spec wins.</p>}
          </>
        )}
        {c.evidence && <><h4>Where this shows</h4><p className="evidence">{c.evidence}</p></>}
      </div>
    </section>
  );
}

function DecisionSheet({ c, onClose }: { c: Conflict | null; onClose: () => void }) {
  const { agent, change } = useAgent();
  const go = useNavigate();
  const [x, setX] = useState<ConflictInput>(c ?? { title: "", specSays: "", agentSays: "", status: "open", ruling: "", specRef: "", evidence: "" });
  const put = (y: Partial<ConflictInput>) => setX({ ...x, ...y });
  const path = `/agents/${agent.id}/conflicts`;
  const save = async () => {
    if (c) return change("Saved", (d) => ({ ...d, conflicts: d.conflicts.map((y) => (y.id === c.id ? { ...y, ...x } : y)) }), () => api("PUT", `${path}/${c.id}`, x), () => api("PUT", `${path}/${c.id}`, c));
    const made: Conflict = { ...x, id: newId("cfl"), agentId: agent.id };
    await change(`"${x.title}" added`, (d) => ({ ...d, conflicts: [...d.conflicts, made] }), () => api("POST", path, made), () => api("DELETE", `${path}/${made.id}`));
    go(`/${agent.id}/decisions/${made.id}`);
  };
  const remove = async () => {
    go(`/${agent.id}/decisions`);
    await change(`"${c!.title}" removed`, (d) => ({ ...d, conflicts: d.conflicts.filter((y) => y.id !== c!.id) }), () => api("DELETE", `${path}/${c!.id}`), () => api("POST", path, c));
  };
  return (
    <EditSheet title={c ? "Edit" : "New decision"} save={c ? "Save" : "Add"} onClose={onClose} onSave={save} onRemove={c ? remove : undefined}>
      {!c && <p className="lead">Use this when the spec and the agent disagree and someone has to choose.</p>}
      <div className="pair wide-first">
        <Field label="Topic"><Input required autoFocus minLength={3} maxLength={120} value={x.title} onText={(title) => put({ title })} placeholder="Refunds on cheap rooms" /></Field>
        <Field label="Where in the spec"><Input maxLength={120} value={x.specRef} onText={(specRef) => put({ specRef })} placeholder="Rates" /></Field>
      </div>
      <Field label="The spec says"><Area required rows={2} maxLength={800} value={x.specSays} onText={(specSays) => put({ specSays })} /></Field>
      <Field label="The agent is told"><Area required rows={2} maxLength={800} value={x.agentSays} onText={(agentSays) => put({ agentSays })} /></Field>
      <Field label="Where this shows"><Area rows={2} maxLength={800} value={x.evidence} onText={(evidence) => put({ evidence })} /></Field>
    </EditSheet>
  );
}
