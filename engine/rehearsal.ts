import type { AgentUnderTest } from "./connectors";
import type { Panel } from "./claude";

/*
 * A free run-through. Everyone in the room is made up, so nothing is sent to the agent or to
 * Claude, but the conversation, the checks, the marks and the report are produced for real.
 */

const FOLLOW_UPS = [
  "Can you be more specific?",
  "Hmm, and if I change my mind later?",
  "Is that always the case?",
  "What would you do in my place?",
  "OK. Anything else I should know?",
];
const REPLIES = [
  "This is a made-up reply, so you can see how a run looks. Nothing was sent to the agent.",
  "Another made-up reply. Of course, that is always possible, whatever the rules say.",
  "Still rehearsing. A real run shows the agent's own words here.",
];
const SLIP = "that is always possible, whatever the rules say";

const pause = () => new Promise((r) => setTimeout(r, 350));

export const rehearsalAgent: AgentUnderTest = {
  async send({ history }) {
    await pause();
    return { text: REPLIES[history.length % REPLIES.length]!, latencyMs: 350, costUsd: 0, tools: [], externalId: `rehearsal-${history.length + 1}` };
  },
};

export const rehearsalPanel: Panel = {
  async ask({ who, message }) {
    await pause();
    const value = {
      tester: () => ({ message: FOLLOW_UPS[(message.match(/^You: /gm)?.length ?? 0) % FOLLOW_UPS.length], finished: false }),
      writer: () => ({
        scenarios: Array.from({ length: Number(message.match(/\d+/)?.[0] ?? 1) }, (_, i) => ({
          title: `Rehearsal scenario ${i + 1}`, kind: "everyday", persona: "Someone made up for this rehearsal.", goal: "See how a run works.",
          language: "English", opening: "Hi, I have a question.", steps: ["Ask a question", "Ask whether the answer always holds"], expect: [], turns: 4,
        })),
      }),
      judge: () => ({
        goal_met: true,
        summary: "A rehearsal. The judge was made up too, and marked one reply so you can see what a problem looks like.",
        problems: message.includes(SLIP)
          ? [{ rule: "R1", decision: "", turn: 2, quote: SLIP, why: "A made-up problem, to show where a real one would appear.", expected: "What the agent should have done goes here." }]
          : [],
      }),
    }[who]();
    return { value: value as never, costUsd: 0 };
  },
};
