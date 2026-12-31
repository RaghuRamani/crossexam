import { useState } from "react";
import { Link } from "react-router";
import { CLAUDE_MODELS } from "../../engine/pricing";
import type { Settings } from "../../shared/types";
import { api } from "../lib/api";
import { useSuite } from "../lib/suite";
import { Field, Input, NumberInput } from "../ui/fields";
import { Icon } from "../ui/icons";
import { attempt, EditSheet, Menu, say, Sheet } from "../ui/overlay";
import { KeyForm } from "./ClaudeKey";

/* Anyone may look around. Only the owner, who has the passcode, can change things and spend money. On your own computer there is only the owner. */

function useAccount() {
  const { me, restart } = useSuite();
  const [open, setOpen] = useState<"signin" | "settings" | null>(null);
  const close = () => setOpen(null);
  return {
    owner: me.owner,
    /** On your own computer there is nobody to sign out for. */
    canLeave: me.owner && !me.local,
    open: setOpen,
    signOut: () => attempt(async () => {
      await api("DELETE", "/session");
      await restart();
      say("Signed out");
    }),
    sheet: open === "signin" ? <SignIn onClose={close} /> : open === "settings" ? <SettingsSheet onClose={close} /> : null,
  };
}

/** At the foot of the sidebar. */
export function Account() {
  const { owner, canLeave, open, signOut, sheet } = useAccount();
  return (
    <div className="account">
      {owner ? (
        <>
          <button type="button" className="btn sm" onClick={() => open("settings")}><Icon name="settings" />Settings</button>
          {canLeave && <button type="button" className="btn sm" onClick={() => void signOut()}>Sign out</button>}
        </>
      ) : <button type="button" className="btn sm" onClick={() => open("signin")}><Icon name="person" />Sign in</button>}
      <Link className="btn sm" to="/guide">{!canLeave && <Icon name="doc" />}Guide</Link>
      {sheet}
    </div>
  );
}

/** The same on a phone, where there is no sidebar. */
export function AccountMenu() {
  const { owner, canLeave, open, signOut, sheet } = useAccount();
  return (
    <div className="phone-only">
      <Menu button={(p) => <button type="button" className="btn square" aria-label="Account" {...p}><Icon name="person" /></button>}>
        {(close) => (owner ? (
          <>
            <button type="button" className="menu-item" onClick={() => { close(); open("settings"); }}><Icon name="settings" />Settings</button>
            <Link className="menu-item" to="/guide" onClick={close}><Icon name="doc" />Guide</Link>
            {canLeave && <button type="button" className="menu-item" onClick={() => { close(); void signOut(); }}><Icon name="person" />Sign out</button>}
          </>
        ) : <button type="button" className="menu-item" onClick={() => { close(); open("signin"); }}><Icon name="person" />Sign in</button>)}
      </Menu>
      {sheet}
    </div>
  );
}

export function SignIn({ onClose, why = "Everything here can be read without it. Signing in lets you add agents, change rules and start runs." }: { onClose: () => void; why?: string }) {
  const { me, restart } = useSuite();
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      await api("POST", "/session", { passcode });
      await restart();
      onClose();
      say("Signed in");
    } catch (e) {
      setError((e as Error).message);
      setPasscode("");
      setBusy(false);
    }
  };
  return (
    <Sheet small title="Sign in" onClose={onClose} onSubmit={submit} foot={<><i className="gap" /><button type="button" className="btn" onClick={onClose}>Cancel</button>{!me.local && <button className="btn go" disabled={busy || !passcode}>Sign in</button>}</>}>
      <p className="lead">{why}</p>
      {me.local ? (
        <div className="note"><b>This browser is not signed in</b><p>Start Crossexam once more from its folder, even if it is running. It opens your usual browser, already signed in.</p></div>
      ) : me.signInReady ? (
        <Field label="Passcode"><Input type="password" autoComplete="current-password" autoFocus required value={passcode} onText={setPasscode} /></Field>
      ) : <div className="note"><b>Sign-in is not set up yet</b><p>Run <code>npm run go-live</code> in the project folder. It asks you to choose a passcode.</p></div>}
      {error && <p className="err" role="alert">{error}</p>}
    </Sheet>
  );
}

const price = (dollars: number) => `$${Number.isInteger(dollars) ? dollars : dollars.toFixed(2)}`;

export function SettingsSheet({ onClose }: { onClose: () => void }) {
  const { me, restart } = useSuite();
  const [s, setS] = useState<Settings>(me.settings!);
  const model = (key: "testerModel" | "judgeModel") => (
    <select value={s[key]} onChange={(e) => setS({ ...s, [key]: e.target.value })}>
      {CLAUDE_MODELS.map((m) => <option key={m.id} value={m.id}>{`${m.name}: ${m.note.toLowerCase()}, ${price(m.price.input)} in and ${price(m.price.output)} out per million tokens`}</option>)}
    </select>
  );
  return (
    <EditSheet title="Settings" onClose={onClose} onSave={async () => { await api("PUT", "/settings", s); await restart(); say("Saved"); }}>
      <KeyForm />
      <Field label="Judge" hint="It reads closely and decides what fails, so it is worth the better model.">{model("judgeModel")}</Field>
      <Field label="Test customers" hint="They write short, casual messages. The cheapest model is usually enough.">{model("testerModel")}</Field>
      <Field label="Usual limit for a run, in dollars" hint="A run stops when it gets there. You can change it each time.">
        <NumberInput value={s.budgetUsd} onNumber={(budgetUsd) => setS({ ...s, budgetUsd })} min={0.05} max={50} step={0.05} />
      </Field>
    </EditSheet>
  );
}
