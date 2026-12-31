import { useState } from "react";
import type { ReadyCheck } from "../../shared/types";
import { api } from "../lib/api";
import { useSuite } from "../lib/suite";
import { Field, Input } from "../ui/fields";
import { Sym } from "../ui/icons";
import { ask, attempt, say } from "../ui/overlay";

const KEYS = "https://platform.claude.com/settings/keys";

/** Adds, replaces or removes the Claude key. The server tries a key before it keeps it, which is free. */
export function KeyForm({ onSaved }: { onSaved?: () => void }) {
  const { me, restart } = useSuite();
  const [key, setKey] = useState("");
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [odd, setOdd] = useState<ReadyCheck[]>([]);

  const save = async () => {
    if (!key.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const bad = (await api<ReadyCheck[]>("PUT", "/key", { key })).filter((c) => c.ok === false);
      await restart();
      setKey("");
      setChanging(false);
      setOdd(bad);
      say("The key works");
      if (!bad.length) onSaved?.();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  const remove = async () => {
    if (!await ask({ title: "Remove the Claude key?", text: "Real runs stop working until you add one again. Your agents, chats and results stay.", ok: "Remove", danger: true })) return;
    if (await attempt(async () => { await api("DELETE", "/key"); await restart(); })) say("Key removed");
  };

  return (
    <div className="key-form">
      {me.modelReady && !changing ? (
        <div className="rows picks"><div className="line"><Sym name="pass" /><span className="text"><b>Your Claude key is in place</b><p>{me.keySaved ? "It is kept encrypted, and only Claude gets it." : "It was added on Cloudflare. One you add here is used instead."}</p></span>
          <button type="button" className="btn sm" onClick={() => setChanging(true)}>Replace</button>{me.keySaved && <button type="button" className="btn sm bad" onClick={() => void remove()}>Remove</button>}</div></div>
      ) : (
        <>
          <Field label="Claude key" hint={<>It starts with sk-ant. <a className="link" href={KEYS} target="_blank" rel="noreferrer">Make one at Claude</a>, and add a few dollars of credit there.</>}>
            <div className="key-row">
              <Input type="password" data-first autoFocus={changing} autoComplete="off" spellCheck={false} aria-label="Claude key" value={key} onText={(k) => { setKey(k); setError(""); }}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void save(); } }} />
              <button type="button" className="btn go" disabled={!key.trim() || busy} onClick={() => void save()}>{busy ? "Checking" : "Check and save"}</button>
            </div>
          </Field>
          {error ? <p className="err" role="alert">{error}</p> : <p className="fine">It is kept encrypted, and only Claude gets it. Checking it is free.</p>}
        </>
      )}
      {odd.map((c) => <div className="note" key={c.what}><b>{c.what}</b><p>{c.fix} You can choose another model in Settings.</p></div>)}
    </div>
  );
}
