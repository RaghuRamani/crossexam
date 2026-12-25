import { useEffect, useRef, useState } from "react";
import type { AgentReply } from "../../engine/connectors";
import { api } from "../lib/api";
import { useAgent, useSuite } from "../lib/suite";
import { count, seconds, usd } from "../lib/words";
import { Icon } from "../ui/icons";
import { ask } from "../ui/overlay";
import { SignIn } from "./Account";
import { Face } from "./Agents";
import { Rich } from "./Chat";

interface Said {
  me: string;
  reply?: AgentReply;
  error?: string;
}
/* Kept while the app is open, so a look at another page does not lose the chat. */
const chats = new Map<string, { session: string; said: Said[] }>();
let asked = false;

/** A small chat with the agent, to see that it answers. */
export function TryIt() {
  const { agent, owner } = useAgent();
  const { loadSpend } = useSuite();
  const [chat, setChat] = useState(() => chats.get(agent.id) ?? { session: crypto.randomUUID(), said: [] });
  const [text, setText] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const keep = (said: Said[], session = chat.session) => { chats.set(agent.id, { session, said }); setChat({ session, said }); };
  const last = chat.said.at(-1);
  const waiting = !!last && !last.reply && !last.error;
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [chat]);

  const send = async () => {
    const me = text.trim();
    if (!me || waiting) return;
    if (!asked && !await ask({ title: "Send a real message?", text: `It goes to ${agent.name} and may cost a little. You won't be asked again until you reload the page.`, ok: "Send" })) return;
    asked = true;
    setText("");
    const before = chat.said;
    keep([...before, { me }]);
    const history = before.flatMap((s) => (s.reply ? [{ user: s.me, agent: s.reply.text }] : [])).slice(-20);
    try {
      keep([...before, { me, reply: await api<AgentReply>("POST", `/agents/${agent.id}/try`, { message: me, history, session: chat.session }) }]);
    } catch (e) {
      keep([...before, { me, error: (e as Error).message }]);
    }
    void loadSpend().catch(() => {});
  };

  return (
    <div className="phone">
      <header>
        <Face id={agent.id} small /><b>Try it</b><small>{owner ? `Real replies from ${agent.name}` : agent.name}</small>
        {chat.said.length > 0 && !waiting && <button type="button" className="btn square" aria-label="Start over" title="Start over" onClick={() => keep([], crypto.randomUUID())}><Icon name="redo" /></button>}
      </header>
      <div className="msgs" ref={box} aria-live="polite">
        {!chat.said.length && <div className="hint">{owner ? "Say hello to check that it answers. It remembers this chat until you start over." : "Only the owner can talk to it, because every reply costs money. Its past chats are in Conversations."}</div>}
        {chat.said.map((s, i) => (
          <Message key={i} {...s} />
        ))}
      </div>
      {owner ? (
        <form onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <input placeholder="Message" aria-label="Message to the agent" autoComplete="off" maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
          <button className="sendb" aria-label="Send" disabled={!text.trim() || waiting}><Icon name="send" /></button>
        </form>
      ) : <div className="phone-foot"><button type="button" className="btn" onClick={() => setSigningIn(true)}>Sign in to try it</button></div>}
      {signingIn && <SignIn onClose={() => setSigningIn(false)} />}
    </div>
  );
}

const Message = ({ me, reply, error }: Said) => (
  <>
    <div className="bubble from-user">{me}</div>
    {reply ? (
      <>
        <div className="bubble from-agent"><Rich text={reply.text} /></div>
        <div className="under">{seconds(reply.latencyMs)}{reply.costUsd > 0 && `, ${usd(reply.costUsd)}`}{reply.tools.length > 0 && `, ${count(reply.tools.length, "look-up")}`}</div>
      </>
    ) : error ? <div className="bubble from-agent failed">{error}</div>
      : <div className="bubble from-agent typing" role="img" aria-label="Waiting for the reply"><i /><i /><i /></div>}
  </>
);
