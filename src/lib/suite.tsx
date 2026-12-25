import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AgentDetail, AgentListItem, LiveEvent, Me, RunDetail, RunPage, SpendReport } from "../../shared/types";
import { say, tell } from "../ui/overlay";
import { api, ApiError } from "./api";
import { isLive, midnight } from "./words";

/*
 * Everything the pages share: who is looking, the agents, and every run that has been loaded.
 * Runs are kept by id. History comes in from the API, and a run that is going keeps itself up to
 * date over a socket, so every page shows the same thing at the same moment.
 */

type Typing = Record<string, "tester" | "agent" | "judge" | null>;

interface Suite {
  me: Me;
  agents: AgentListItem[];
  /** Newest first, on every agent looked at so far. */
  runs: RunDetail[];
  /** Agents whose whole history is here. */
  complete: ReadonlySet<string>;
  typing: Typing;
  spend: SpendReport | null;
  /** Free rehearsals are left out until asked for. */
  rehearsals: boolean;
  showRehearsals: (on: boolean) => void;
  put: (runs: RunDetail[]) => void;
  drop: (runId: string) => void;
  loadSpend: () => Promise<void>;
  loadAgents: () => Promise<void>;
  loadRuns: (agentId: string) => Promise<void>;
  /** After signing in or out, everything may look different. */
  restart: () => Promise<void>;
  /** Goes up on every restart. */
  round: number;
}
const SuiteContext = createContext<Suite | null>(null);
export const useSuite = () => use(SuiteContext)!;

export function SuiteProvider({ children, waiting, failed }: { children: ReactNode; waiting: ReactNode; failed: (why: string) => ReactNode }) {
  const [start, setStart] = useState<{ me: Me; agents: AgentListItem[] } | null>(null);
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);
  const [byId, setById] = useState<ReadonlyMap<string, RunDetail>>(new Map());
  const [complete, setComplete] = useState<ReadonlySet<string>>(new Set());
  const [typing, setTyping] = useState<Typing>({});
  const [spend, setSpend] = useState<SpendReport | null>(null);
  const [rehearsals, showRehearsals] = useState(false);

  const put = useCallback((list: RunDetail[]) => setById((m) => new Map([...m, ...list.map((d) => [d.run.id, d] as const)])), []);
  const drop = useCallback((id: string) => setById((m) => new Map([...m].filter(([k]) => k !== id))), []);
  const loadSpend = useCallback(async () => setSpend(await api<SpendReport>("GET", `/spend?since=${midnight()}`)), []);
  const loadLive = useCallback(async () => put(await api<RunDetail[]>("GET", "/runs/live")), [put]);
  const loadAgents = useCallback(async () => {
    const agents = await api<AgentListItem[]>("GET", "/agents");
    setStart((s) => s && { ...s, agents });
  }, []);
  const loadRuns = useCallback(async (agentId: string) => {
    for (let before = 0, more = true; more;) {
      const page = await api<RunPage>("GET", `/runs?agent=${agentId}${before ? `&before=${before}` : ""}`);
      put(page.runs);
      more = page.more;
      before = page.runs.at(-1)?.run.createdAt ?? 0;
    }
    setComplete((c) => new Set([...c, agentId]));
  }, [put]);

  const restart = useCallback(async () => {
    const [me, agents] = await Promise.all([api<Me>("GET", "/me"), api<AgentListItem[]>("GET", "/agents")]);
    setById(new Map());
    setComplete(new Set());
    setStart({ me, agents });
    setRound((n) => n + 1);
    await Promise.all([loadSpend(), loadLive()]);
  }, [loadSpend, loadLive]);
  useEffect(() => void restart().catch((e: Error) => setError(e.message)), [restart]);

  const runs = useMemo(() => [...byId.values()].sort((a, b) => b.run.createdAt - a.run.createdAt), [byId]);
  const going = runs.filter((r) => isLive(r.run));

  // A run can be started from another tab or computer.
  const owner = !!start?.me.owner;
  useEffect(() => {
    const look = () => document.visibilityState === "visible" && void loadLive().catch(() => {});
    document.addEventListener("visibilitychange", look);
    const timer = owner ? setInterval(look, 20_000) : undefined;
    return () => {
      document.removeEventListener("visibilitychange", look);
      clearInterval(timer);
    };
  }, [owner, loadLive]);

  const soon = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hear = useCallback((runId: string, e: LiveEvent) => {
    if (e.type === "typing") return setTyping((t) => ({ ...t, [e.conversationId]: e.who }));
    if (e.type === "conversation") setTyping((t) => ({ ...t, [e.conversation.id]: null }));
    setById((m) => {
      const d = m.get(runId);
      if (!d) return m;
      const next = e.type === "run"
        ? { ...d, run: { ...e.run, isPublic: d.run.isPublic } }
        : { ...d, conversations: [...d.conversations.filter((c) => c.id !== e.conversation.id), e.conversation].sort((a, b) => a.position - b.position) };
      return new Map(m).set(runId, next);
    });
    clearTimeout(soon.current);
    soon.current = setTimeout(() => void loadSpend().catch(() => {}), 1500);
  }, [loadSpend]);

  if (error && !start) return failed(error);
  if (!start) return waiting;
  return (
    <SuiteContext value={{ ...start, runs, complete, typing, spend, rehearsals, showRehearsals, put, drop, loadSpend, loadAgents, loadRuns, restart, round }}>
      {going.map(({ run }) => <Watch key={run.id} runId={run.id} hear={hear} put={put} />)}
      {children}
    </SuiteContext>
  );
}

/** Follows one run for as long as it is going. */
function Watch({ runId, hear, put }: { runId: string; hear: (runId: string, e: LiveEvent) => void; put: (d: RunDetail[]) => void }) {
  useEffect(() => {
    let closed = false;
    let retry: ReturnType<typeof setTimeout>;
    let socket: WebSocket;
    const open = () => {
      socket = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/runs/${runId}/live`);
      // Anything that happened before the socket opened is already saved.
      socket.onopen = () => void api<RunDetail>("GET", `/runs/${runId}`).then((d) => put([d]), () => {});
      socket.onmessage = (m) => hear(runId, JSON.parse(m.data) as LiveEvent);
      socket.onclose = () => { if (!closed) retry = setTimeout(open, 2000); };
    };
    open();
    return () => {
      closed = true;
      clearTimeout(retry);
      socket.close();
    };
  }, [runId, hear, put]);
  return null;
}

/* The agent on screen. */

interface OnScreen extends AgentDetail {
  /** Its runs, newest first. Rehearsals only when they are wanted. */
  runs: RunDetail[];
  /** False while older runs are still coming in. */
  complete: boolean;
  /** Whether the reader may change anything. */
  owner: boolean;
  reload: () => Promise<void>;
  /**
   * Shows a change straight away, saves it, and offers a way back. If saving fails, the screen
   * goes back to what the server has and the error is passed on.
   */
  change: (message: string, preview: (d: AgentDetail) => AgentDetail, save: () => Promise<unknown>, undo?: () => Promise<unknown>) => Promise<void>;
}
const AgentContext = createContext<OnScreen | null>(null);
export const useAgent = () => use(AgentContext)!;

export function AgentProvider({ id, children, waiting, missing }: { id: string; children: ReactNode; waiting: ReactNode; missing: ReactNode }) {
  const suite = useSuite();
  const { round, loadRuns } = suite;
  // Kept by id, so going back to an agent shows it at once and then brings it up to date.
  const [details, setDetails] = useState<Record<string, AgentDetail>>({});
  const [gone, setGone] = useState(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const reload = useCallback(async () => {
    const fresh = await api<AgentDetail>("GET", `/agents/${id}`);
    setDetails((all) => ({ ...all, [id]: fresh }));
  }, [id]);
  useEffect(() => {
    setGone(false);
    void reload().catch((e: ApiError) => (e.status === 404 ? setGone(true) : void tell(e)));
    void loadRuns(id).catch(() => {});
  }, [id, round, reload, loadRuns]);

  const runs = useMemo(() => suite.runs.filter((r) => r.run.agentId === id && (suite.rehearsals || !r.run.isRehearsal)), [suite.runs, suite.rehearsals, id]);

  // When a run ends, new scenarios may have been written, and it may have something to say.
  const ends = suite.runs.filter((r) => r.run.agentId === id && isLive(r.run)).map((r) => r.run.id).join();
  const before = useRef("");
  useEffect(() => {
    const over = before.current.split(",").filter((x) => x && !ends.includes(x));
    before.current = ends;
    if (!over.length) return;
    void reload().catch(() => {});
    const failed = suite.runs.find((r) => over.includes(r.run.id) && r.run.status === "failed");
    if (failed) void tell(new Error(failed.run.error || "The run could not start."));
  }, [ends, reload, suite.runs]);

  const change: OnScreen["change"] = (message, preview, save, undo) => {
    setDetails((all) => (all[id] ? { ...all, [id]: preview(all[id]) } : all));
    const work = queue.current.catch(() => {}).then(async () => {
      try {
        await save();
      } finally {
        await reload();
      }
      say(message, undo && (async () => { await undo(); await reload(); say("Undone"); }));
    });
    queue.current = work;
    return work;
  };

  if (gone) return missing;
  const detail = details[id];
  if (!detail) return waiting;
  return <AgentContext value={{ ...detail, runs, complete: suite.complete.has(id), owner: suite.me.owner, reload, change }}>{children}</AgentContext>;
}
