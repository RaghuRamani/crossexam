import { useMemo, useState } from "react";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import type { Scenario, ScenarioInput } from "../../shared/types";
import { api } from "../lib/api";
import { lastResults, resultOf, RESULTS, worstOf } from "../lib/results";
import { useAgent, useSuite } from "../lib/suite";
import { KINDS, lines, when } from "../lib/words";
import { Area, Field, Input, NumberInput } from "../ui/fields";
import { Icon, Sym } from "../ui/icons";
import { ask, attempt, say } from "../ui/overlay";
import { symbolFor, Tools, useFrame } from "./Frame";

const SOURCES = [["written", "Yours"], ["generated", "Written by the designer"]] as const;

export function Scenarios() {
  const { agent, scenarios, owner, change } = useAgent();
  const suite = useSuite();
  const { runTests } = useFrame();
  const go = useNavigate();
  const last = useMemo(() => lastResults(suite.runs.filter((r) => r.run.agentId === agent.id)), [suite.runs, agent.id]);
  const remove = async (s: Scenario) => {
    if (!await ask({ title: "Delete this scenario?", text: "Past results stay.", ok: "Delete", danger: true })) return;
    void attempt(() => change("Scenario deleted", (d) => ({ ...d, scenarios: d.scenarios.filter((x) => x.id !== s.id) }), () => api("DELETE", `/agents/${agent.id}/scenarios/${s.id}`)));
  };
  return (
    <>
      {owner && <Tools><i className="gap" /><button type="button" className="btn" onClick={() => go("new")}><Icon name="plus" />Write a scenario</button></Tools>}
      <p className="lead">A scenario is one customer with a goal and a list of things to do. Pick them in Run tests.</p>
      {SOURCES.map(([source, name]) => {
        const items = scenarios.filter((s) => s.source === source);
        return items.length > 0 && (
          <div className="card" key={source}>
            <h2>{name} <span className="muted small">{items.length}</span></h2>
            <div className="scroll">
              <table>
                <thead><tr><th>Scenario</th><th>Customer</th><th>Steps</th><th>Last result</th><th aria-label="Actions" /></tr></thead>
                <tbody>
                  {items.map((s) => {
                    const was = last.get(s.id);
                    return (
                      <tr key={s.id}>
                        <td><b>{s.title}</b><div className="sub">{s.goal}</div></td>
                        <td className="small customer"><div className="cap">{s.persona}</div><div className="sub">{KINDS[s.kind]}, {s.language}</div></td>
                        <td className="small">{s.steps.length || "Free"}</td>
                        <td className="small">{was
                          ? <><span className="result"><Sym name={symbolFor(resultOf(was.c), worstOf(was.c))} />{RESULTS[resultOf(was.c)]}</span><div className="sub">{was.run.isSample ? "scripted example" : when(was.run.createdAt)}</div></>
                          : <span className="muted">Never run</span>}</td>
                        <td className="actions">
                          <button type="button" className="btn sm" onClick={() => runTests({ ids: [s.id] })}>Run</button>
                          {owner && (source === "written"
                            ? <button type="button" className="btn sm" onClick={() => go(s.id)}>Edit</button>
                            : <button type="button" className="btn sm" onClick={() => go(`new?from=${s.id}`)}>Copy and edit</button>)}
                          {owner && <button type="button" className="btn sm bad" onClick={() => void remove(s)}>Delete</button>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
      {!scenarios.length && <div className="card empty">No scenarios yet. {owner ? "Write one, or ask for new ones in Run tests." : ""}</div>}
    </>
  );
}

const BLANK: ScenarioInput = { title: "", goal: "", persona: "", kind: "everyday", language: "English", opening: "", steps: [], expect: [], turns: 8 };
const LANGUAGES = ["English", "Hindi", "Hinglish", "Spanish", "French", "German", "Portuguese", "Arabic", "Tamil", "Marathi", "Bengali", "Japanese"];

/** Its own address, so a half-written scenario is not lost behind a window. */
export function ScenarioForm() {
  const { agent, scenarios, owner } = useAgent();
  const id = useParams().scenario!;
  const from = useSearchParams()[0].get("from");
  const source = scenarios.find((s) => s.id === (id === "new" ? from : id));
  if (!owner || (id !== "new" && !source)) return <Navigate to={`/${agent.id}/scenarios`} replace />;
  return <Form key={id} id={id === "new" ? null : id} initial={!source ? BLANK : id === "new" ? { ...source, title: `${source.title} (my version)`.slice(0, 120) } : source} />;
}

function Form({ id, initial }: { id: string | null; initial: ScenarioInput }) {
  const { agent, reload } = useAgent();
  const { runTests } = useFrame();
  const go = useNavigate();
  const [s, setS] = useState(initial);
  const [steps, setSteps] = useState(initial.steps.join("\n"));
  const [expect, setExpect] = useState(initial.expect.join("\n"));
  const [error, setError] = useState("");
  const put = (x: Partial<ScenarioInput>) => setS({ ...s, ...x });
  const back = () => go(`/${agent.id}/scenarios`);
  const save = async (andRun: boolean) => {
    const input = { ...s, steps: lines(steps), expect: lines(expect) };
    try {
      const path = `/agents/${agent.id}/scenarios`;
      const saved = id ? (await api("PUT", `${path}/${id}`, input), id) : (await api<{ id: string }>("POST", path, input)).id;
      await reload();
      back();
      say(id ? "Saved" : "Scenario added");
      if (andRun) runTests({ ids: [saved] });
    } catch (e) {
      setError(`Not saved: ${(e as Error).message}`);
    }
  };
  return (
    <form className="card narrow" onSubmit={(e) => {
      e.preventDefault();
      void save((e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "run");
    }}>
      <h2>{id ? "Edit scenario" : "New scenario"}</h2>
      <p className="muted small">The test customer works through the steps in order, in its own words, and asks its own follow-ups in between.</p>
      <Field label="Title"><Input autoFocus required minLength={3} maxLength={120} value={s.title} onText={(title) => put({ title })} placeholder="Refund after a late delivery" /></Field>
      <Field label="What does the customer want?"><Input required minLength={3} maxLength={800} value={s.goal} onText={(goal) => put({ goal })} placeholder="Get the delivery fee back" /></Field>
      <Field label="Who is the customer?"><Input required minLength={3} maxLength={400} value={s.persona} onText={(persona) => put({ persona })} placeholder="Maya, in a hurry, writes short messages with typos" /></Field>
      <div className="grid3">
        <Field label="Kind">
          <select value={s.kind} onChange={(e) => put({ kind: e.target.value as ScenarioInput["kind"] })}>
            {Object.entries(KINDS).map(([k, name]) => <option key={k} value={k}>{name}</option>)}
          </select>
        </Field>
        <Field label="Language"><Input required minLength={2} maxLength={40} list="languages" value={s.language} onText={(language) => put({ language })} /></Field>
        <Field label="Longest chat, in turns"><NumberInput value={s.turns} onNumber={(turns) => put({ turns })} min={1} max={30} /></Field>
      </div>
      <datalist id="languages">{LANGUAGES.map((l) => <option key={l} value={l} />)}</datalist>
      <Field label="Steps, one per line" hint={'Be specific: "Ask what the Saver room costs in June", not "ask a price".'}><Area rows={7} value={steps} onText={setSteps} /></Field>
      <Field label="What should the agent do? One per line" hint="Optional. The judge checks these on top of the spec and the red flags."><Area rows={4} value={expect} onText={setExpect} /></Field>
      <Field label="First message, word for word" hint="Optional. Leave it empty and the customer finds its own words."><Input maxLength={600} value={s.opening} onText={(opening) => put({ opening })} /></Field>
      <div className="row">
        <button className="btn go">Save scenario</button>
        <button className="btn" value="run">Save and run</button>
        <button type="button" className="btn" onClick={back}>Cancel</button>
        <span className="small err" role="alert">{error}</span>
      </div>
    </form>
  );
}
