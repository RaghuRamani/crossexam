import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { brand } from "../../shared/brand";
import type { AgentListItem } from "../../shared/types";
import { useSuite } from "../lib/suite";
import { usd } from "../lib/words";
import { Icon, Sym, type IconName } from "../ui/icons";
import { Sheet } from "../ui/overlay";
import { SettingsSheet } from "./Account";
import { AddAgent } from "./AddAgent";
import { KeyForm } from "./ClaudeKey";
import { Face } from "./Agents";

/* The first minutes for the owner: a welcome of three steps, then a short list in the sidebar until the first real run. */

/** A link to this shows the welcome once more. */
export const AGAIN = "#welcome";
const SEEN = "welcomed";
const HIDDEN = "steps-hidden";
const REHEARSED = "rehearsed";
const mine = (agents: AgentListItem[]) => agents.find((a) => !a.isSample);

const WHAT: [IconName, string, string][] = [
  ["person", "Test customers talk to your agent", "They hold whole conversations and want something, the way real people do."],
  ["scale", "A strict judge reads every reply", "It marks them against your spec and your own red flags, and quotes the exact words."],
  ["results", "You see what broke, and what it cost", "Every run has a spending limit that you set."],
];
const TITLES = [`Welcome to ${brand.name}`, "Add your Claude key", "Where do you want to start?"];

/** Opens by itself the first time, and from the guide after that. */
export function Welcome() {
  const { me, agents } = useSuite();
  const go = useNavigate();
  const { hash, pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [adding, setAdding] = useState(false);
  const isNew = me.owner && !me.modelReady && !mine(agents);
  // Only ever opens it. Adding the key in step two must not close it.
  useEffect(() => { if (isNew && !localStorage.getItem(SEEN)) setOpen(true); }, [isNew]);
  const again = me.owner && hash === AGAIN;
  const close = () => {
    localStorage.setItem(SEEN, "1");
    setOpen(false);
    setStep(0);
    if (again) go(pathname, { replace: true });
  };
  const sample = agents.find((a) => a.isSample);

  if (adding) return <AddAgent onClose={() => setAdding(false)} onAdded={(id) => go(`/${id}/agents`)} />;
  if (!open && !again) return null;
  return (
    <Sheet key={step} small className="wizard welcome" title={TITLES[step]!} onClose={close} onSubmit={() => setStep(step + 1)}
      head={<div className="dots" role="img" aria-label={`Step ${step + 1} of 3`}>{TITLES.map((t, i) => <i key={t} className={i === step ? "on" : i < step ? "done" : undefined} />)}</div>}
      foot={
        <>
          <button type="button" className="btn" onClick={close}>{step === 2 ? "Close" : "Skip all this"}</button>
          <i className="gap" />
          {step > 0 && <button type="button" className="btn" onClick={() => setStep(step - 1)}>Back</button>}
          {step === 0 && <button className="btn go">Get started</button>}
          {step === 1 && <button className={me.modelReady ? "btn go" : "btn"}>{me.modelReady ? "Continue" : "Do this later"}</button>}
        </>
      }>
      {step === 0 && (
        <>
          <p className="lead">It tests an AI agent before your customers do.</p>
          <div className="rows picks">
            {WHAT.map(([icon, name, text]) => <div className="line" key={name}><span className="badge"><Icon name={icon} /></span><span className="text"><b>{name}</b><p>{text}</p></span></div>)}
          </div>
        </>
      )}
      {step === 1 && (
        <>
          <p className="lead">The test customers and the judge are Claude models, and your own key pays for them. A run stops at your limit, which is {usd(me.settings!.budgetUsd)} until you change it.</p>
          <KeyForm onSaved={() => setStep(2)} />
          {!me.modelReady && <p className="fine">Without a key you can still read the examples and do free rehearsals.</p>}
        </>
      )}
      {step === 2 && (
        <div className="rows picks">
          <button type="button" className="line" onClick={() => { close(); setAdding(true); }}><Face hue={0} small /><span className="text"><b>Test my own agent</b><p>Say what it is for and how to reach it. Four short questions.</p></span><Icon name="chevron" /></button>
          {sample && <button type="button" className="line" onClick={() => { close(); go(`/${sample.id}/conversations`); }}><span className="face s orange"><Icon name="results" /></span><span className="text"><b>Look at an example first</b><p>Three invented agents, with runs written by hand to show what the judge finds.</p></span><Icon name="chevron" /></button>}
          <button type="button" className="line" onClick={() => { close(); go("/guide"); }}><span className="face s green"><Icon name="doc" /></span><span className="text"><b>Read the guide</b><p>What to do on each page, from adding an agent to sending problems to developers.</p></span><Icon name="chevron" /></button>
        </div>
      )}
    </Sheet>
  );
}

/** What is left to do before the first real run. It ticks itself off, and goes away when all of it is done. */
export function FirstSteps() {
  const { me, agents, runs, spend } = useSuite();
  const go = useNavigate();
  const [hidden, setHidden] = useState(() => !!localStorage.getItem(HIDDEN));
  const [open, setOpen] = useState<"key" | "agent" | null>(null);
  const own = mine(agents);
  const ran = !!spend?.all.runs;
  const rehearsedNow = runs.some((r) => r.run.isRehearsal);
  useEffect(() => { if (rehearsedNow) localStorage.setItem(REHEARSED, "1"); }, [rehearsedNow]);
  const rehearsed = ran || rehearsedNow || !!localStorage.getItem(REHEARSED);
  if (!me.owner || hidden || !spend) return <i className="gap" />;

  const run = (rehearsal: boolean) => () => go(`/${own!.id}/conversations`, { state: { run: { rehearsal } } });
  const steps: [name: string, done: boolean, act: () => void, off?: boolean][] = [
    ["Add your Claude key", me.modelReady, () => setOpen("key")],
    ["Add your agent", !!own, () => setOpen("agent")],
    ["Do a free rehearsal", rehearsed, run(true), !own],
    ["Start a real run", ran, run(false), !own || !me.modelReady],
  ];
  const left = steps.filter((s) => !s[1]).length;
  if (!left) return <i className="gap" />;
  return (
    <section className="first-steps" aria-label="First steps">
      <header><b>First steps</b><button type="button" className="link" onClick={() => { localStorage.setItem(HIDDEN, "1"); setHidden(true); }}>Hide</button></header>
      {steps.map(([name, done, act, off]) => (
        <button type="button" key={name} disabled={done || off} className={done ? "done" : undefined} onClick={act}>
          <Sym name={done ? "pass" : "waiting"} /><span>{name}{done && <span className="unseen">, done</span>}</span>
        </button>
      ))}
      {open === "key" && <SettingsSheet onClose={() => setOpen(null)} />}
      {open === "agent" && <AddAgent onClose={() => setOpen(null)} onAdded={(id) => go(`/${id}/agents`)} />}
    </section>
  );
}
