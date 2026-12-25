import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { locate } from "../../engine/text";
import type { Conversation, Finding } from "../../shared/types";
import { missed, problemsAt, type Chat } from "../lib/results";
import { useAgent, useSuite } from "../lib/suite";
import { count, KINDS } from "../lib/words";
import { Icon, Sym } from "../ui/icons";
import { waveOf, type Focus } from "./Conversations";
import { useFrame } from "./Frame";

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function ChatView({ chat: { run, c }, focus, onFocus, onBack }: { chat: Chat; focus: Focus; onFocus: (f: Partial<Focus>) => void; onBack: () => void }) {
  const { scenarios } = useAgent();
  const { typing } = useSuite();
  const { runTests } = useFrame();
  const box = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(0);
  const problem = c.findings.find((f) => f.id === focus.problem && !f.dismissed);

  const going = c.status === "talking" || c.status === "judging";

  // The bars at the top show which turn is being read. Near the end, or when everything fits, the one that was picked counts.
  const mark = () => {
    const el = box.current;
    if (!el) return;
    const turns = [...el.querySelectorAll<HTMLElement>(".turn")];
    const view = el.getBoundingClientRect();
    const top = (t?: HTMLElement) => t?.getBoundingClientRect().top ?? Infinity;
    const picked = focus.turn !== null && top(turns[focus.turn]) < view.bottom && top(turns[focus.turn]) > view.top - 40;
    const end = el.scrollTop + el.clientHeight >= el.scrollHeight - 4;
    const fits = el.scrollHeight <= el.clientHeight + 4;
    const at = end && picked ? focus.turn! : fits && !going ? 0 : end ? turns.length - 1 : turns.findLastIndex((t) => top(t) <= view.top + el.clientHeight * 0.4);
    setInView(Math.max(0, at));
  };

  // Someone reading along at the end stays with the newest message.
  const atEnd = useRef(false);
  const onScroll = () => {
    const el = box.current!;
    atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    mark();
  };
  useLayoutEffect(() => {
    if (atEnd.current && going) box.current!.scrollTop = box.current!.scrollHeight;
    mark();
  }, [c.turns.length, going]);

  useEffect(() => {
    mark();
    if (focus.turn === null) return;
    const turn = box.current!.querySelector<HTMLElement>(`[data-turn="${focus.turn}"]`);
    const target = turn?.querySelector("mark") ?? turn?.querySelector(".reply") ?? turn;
    if (!target) return;
    const el = box.current!;
    el.scrollTo({ top: el.scrollTop + target.getBoundingClientRect().top - el.getBoundingClientRect().top - el.clientHeight * 0.28, behavior: calm() ? "auto" : "smooth" });
  }, [focus.turn, focus.problem]);

  const jump = (turn: number) => {
    const first = problemsAt(c, turn)[0];
    onFocus({ turn, problem: first?.id ?? null });
  };
  /** Several problems on one reply take turns. */
  const cycle = (turn: number) => {
    const here = problemsAt(c, turn);
    onFocus({ turn, tab: "problems", problem: here[(here.findIndex((f) => f.id === focus.problem) + 1) % here.length]!.id });
  };
  const known = scenarios.some((s) => s.id === c.scenario.id);
  const writing = typing[c.id];

  return (
    <section className="chat" aria-label="Conversation">
      <header className="chat-head">
        <button type="button" className="btn square back" aria-label="Back to the list" onClick={onBack}><Icon name="back" /></button>
        <div className="titles"><h2>{c.scenario.title}</h2><p>{run.isSample && "Scripted example. "}{KINDS[c.scenario.kind]}, in {c.scenario.language}</p></div>
        {known && <button type="button" className="btn sm" onClick={() => runTests({ ids: [c.scenario.id] })}><Icon name="redo" />Run again</button>}
      </header>
      <div className="wavebar" role="group" aria-label="Turns">
        {c.turns.map((t) => {
          const names = [...new Set(problemsAt(c, t.index).map((f) => f.ruleTitle))].join(", ") || (missed(c) ? "Not judged" : "No problems");
          return <button type="button" key={t.index} className={t.index === inView ? "now" : undefined} title={`Turn ${t.index + 1}: ${names}`} aria-label={`Go to turn ${t.index + 1}: ${names}`} onClick={() => jump(t.index)}><i className={waveOf(c, t.index)} /></button>;
        })}
      </div>
      <div className="turns" ref={box} onScroll={onScroll}>
        {c.turns.map((t) => {
          const here = problemsAt(c, t.index);
          const open = () => { if (getSelection()?.isCollapsed) onFocus({ turn: t.index, tab: "turn" }); };
          return (
            <article className={focus.turn === t.index ? "turn on" : "turn"} data-turn={t.index} key={t.index}>
              <button type="button" className="turn-cap" onClick={open}><b>Turn {t.index + 1}</b></button>
              <div className="bubble from-user">{t.user}</div>
              <div className="reply">
                {t.error
                  ? <div className="bubble from-agent failed"><b>No reply.</b> The customer would see an error.<small>{t.error}</small></div>
                  : <div className="bubble from-agent" onClick={open}><Rich text={t.agent} quote={problem?.turn === t.index ? problem.quote : ""} />{t.tools.length > 0 && <small>With {count(t.tools.length, "look-up")}</small>}</div>}
                {here.length > 0 && <Tapback turn={t.index} problems={here} on={here.some((f) => f.id === focus.problem)} onClick={() => cycle(t.index)} />}
              </div>
            </article>
          );
        })}
        <Waiting c={c} writing={writing} />
      </div>
    </section>
  );
}

function Waiting({ c, writing }: { c: Conversation; writing?: string | null }) {
  if (c.status === "judging") return <div className="under c"><Sym name="running" /> The judge is reading this conversation</div>;
  if (c.status === "waiting") return <div className="under c">This chat is waiting for its turn.</div>;
  if (c.status !== "talking") return c.turns.length ? null : <div className="under c">{c.error || "Nothing was said."}</div>;
  const customer = writing === "tester";
  return <div className={customer ? "bubble from-user typing" : "bubble from-agent typing"} role="img" aria-label={customer ? "The customer is typing" : "Waiting for the reply"}><i /><i /><i /></div>;
}

/** Problems sit on the reply they belong to. */
function Tapback({ turn, problems, on, onClick }: { turn: number; problems: Finding[]; on: boolean; onClick: () => void }) {
  return (
    <button type="button" className={on ? "tapback on" : "tapback"} onClick={onClick} aria-label={`Turn ${turn + 1}, ${count(problems.length, "problem")}: ${problems.map((f) => f.ruleTitle).join(", ")}`}>
      {[...new Set(problems.map((f) => f.severity))].map((s) => <Sym key={s} name={s} />)}
      {problems.length > 1 && <b>{problems.length}</b>}
    </button>
  );
}

/** Text with **bold** shown as bold, and a highlighter over the quoted words. */
export function Rich({ text, quote = "" }: { text: string; quote?: string }) {
  const bold: [number, number][] = [];
  let plain = "";
  const parts = text.split("**");
  parts.forEach((part, i) => {
    const closed = i % 2 === 1 && i < parts.length - 1;
    if (closed) bold.push([plain.length, plain.length + part.length]);
    plain += i % 2 === 1 && !closed ? `**${part}` : part;
  });
  const at = quote ? locate(plain, quote) : null;
  const cuts = [...new Set([0, plain.length, ...bold.flat(), ...(at ?? [])])].sort((a, b) => a - b);
  return cuts.slice(0, -1).map((from, i): ReactNode => {
    const piece = plain.slice(from, cuts[i + 1]);
    const words = bold.some(([x, y]) => x <= from && from < y) ? <b>{piece}</b> : piece;
    return at && at[0] <= from && from < at[1] ? <mark key={from}>{words}</mark> : <Fragment key={from}>{words}</Fragment>;
  });
}

