import { useState } from "react";
import { CATEGORY_INFO, starterRules } from "../../engine/starters";
import { CATEGORIES, type Category, type Connection } from "../../shared/types";
import { api } from "../lib/api";
import { useSuite } from "../lib/suite";
import { lines, REACH } from "../lib/words";
import { Area, Field, Input, SpecInput } from "../ui/fields";
import { Icon } from "../ui/icons";
import { say, Sheet } from "../ui/overlay";
import { Face } from "./Agents";
import { BLANK, ConnectionFields } from "./Connection";

const STEPS = ["What do you have?", "What is it for?", "What must tests never do?", "How do we reach it?"];
const KINDS = ["claude", "openai", "http"] as const;

/** One question at a time. */
export function AddAgent({ onClose, onAdded }: { onClose: () => void; onAdded: (id: string) => void }) {
  const { me, loadAgents } = useSuite();
  const [step, setStep] = useState(0);
  const [a, setA] = useState({ name: "", summary: "", category: "support" as Category, spec: "" });
  const [avoid, setAvoid] = useState("");
  const [tools, setTools] = useState("");
  const [connection, setConnection] = useState<Connection>(BLANK.claude);
  const [key, setKey] = useState<string>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const put = (x: Partial<typeof a>) => setA({ ...a, ...x });
  const kind = connection.kind;

  const next = async () => {
    setError("");
    if (step < 3) return setStep(step + 1);
    setBusy(true);
    try {
      const { id } = await api<{ id: string }>("POST", "/agents", {
        ...a, connection, key,
        spec: a.spec.trim() || (connection.kind === "http" ? "" : connection.prompt),
        safety: { avoid: lines(avoid), blockedTools: lines(tools) },
      });
      await loadAgents();
      onClose();
      onAdded(id);
      say(`${a.name} added`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Sheet key={step} small className="wizard" title={STEPS[step]!} onClose={onClose} onSubmit={next}
      head={<><small>{step ? a.name || REACH[kind].name : me.local ? "Four short questions" : "It stays private until you choose to show it"}</small><div className="dots" role="img" aria-label={`Step ${step + 1} of 4`}>{STEPS.map((s, i) => <i key={s} className={i === step ? "on" : i < step ? "done" : undefined} />)}</div></>}
      foot={
        <>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <i className="gap" />
          <span className="err small" role="alert">{error}</span>
          {step > 0 && <button type="button" className="btn" onClick={() => { setError(""); setStep(step - 1); }}>Back</button>}
          {step > 0 && <button className="btn go" disabled={busy}>{step === 3 ? "Add agent" : "Continue"}</button>}
        </>
      }>
      {step === 0 && (
        <div className="rows picks">
          {KINDS.map((k, i) => (
            <button type="button" className="line" key={k} onClick={() => { if (k !== kind) setConnection(BLANK[k]); setStep(1); }}>
              <Face hue={i} small /><span className="text"><b>{REACH[k].name}</b><p>{REACH[k].hint}</p></span><Icon name="chevron" />
            </button>
          ))}
        </div>
      )}
      {step === 1 && (
        <>
          <div className="pair">
            <Field label="Name"><Input required autoFocus minLength={2} maxLength={60} value={a.name} onText={(name) => put({ name })} /></Field>
            <Field label="Line of work"><select value={a.category} onChange={(e) => put({ category: e.target.value as Category })}>{CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_INFO[c].name}</option>)}</select></Field>
          </div>
          <Field label="What does it do, and for whom?"><Input required maxLength={200} value={a.summary} onText={(summary) => put({ summary })} placeholder="Helps hotel guests with bookings and questions" /></Field>
          <div className="field">
            <span>The spec</span>
            <small>What the judge holds it to: a product document, a policy, a list of rules.{kind !== "http" && " No spec? Leave this empty, and its own instructions are used."}</small>
            <SpecInput value={a.spec} onText={(spec) => put({ spec })} rows={5} required={kind === "http"} placeholder="Or paste it here" />
          </div>
        </>
      )}
      {step === 2 && (
        <>
          <Field label="What must the test customer never ask for?" hint="This is what keeps a test from doing something real. One per line."><Area autoFocus rows={4} value={avoid} onText={setAvoid} placeholder={"Paying for a real order\nSending a message to a real person"} /></Field>
          {kind === "http"
            ? <Field label="Which of its tools change something real?" hint="Their exact names, one per line. If one of these runs, the run fails. It is reported afterwards; it cannot be stopped."><Area className="code" rows={3} value={tools} onText={setTools} placeholder="create_booking" /></Field>
            : <p className="fine">It has no tools here, so it can only talk.</p>}
        </>
      )}
      {step === 3 && (
        <>
          <ConnectionFields value={connection} onChange={setConnection} secret={key} onSecret={setKey} />
          <p className="fine">It starts with {starterRules(a.category, kind).length} red flags that suit its line of work, and no scenarios. Ask for new ones in Run tests.</p>
        </>
      )}
    </Sheet>
  );
}
