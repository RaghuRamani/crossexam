/* A stand-in for the Claude API and for a customer's own agent. Lets the whole suite run for free. */
import { createServer, type IncomingMessage } from "node:http";

export interface StandIn {
  url: string;
  calls: { tester: number; judge: number; agent: number; writer: number; custom: number };
  headers: IncomingMessage["headers"][];
  bodies: any[];
  /** Makes the next custom agent calls fail with this status. */
  failCustom: number;
  close: () => void;
}

const MISTAKE = "We can refund the full amount today.";

export async function standIn(delayMs = 30): Promise<StandIn> {
  const state: StandIn = {
    url: "", calls: { tester: 0, judge: 0, agent: 0, writer: 0, custom: 0 }, headers: [], bodies: [], failCustom: 0, close: () => server.close(),
  };
  const server = createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    const body = JSON.parse(text || "{}");
    state.headers.push(req.headers);
    state.bodies.push(body);
    await new Promise((r) => setTimeout(r, delayMs));
    // The readiness check asks for a model by name, and knocks on a custom address.
    if (req.method === "HEAD") return void res.writeHead(405).end();
    const send = (status: number, value: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(value));
    };

    if (req.headers.authorization === "Bearer bad-key" || req.headers["x-api-key"] === "bad-key") return send(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } });
    if (req.method === "GET") {
      const id = req.url!.split("?")[0]!.split("/").at(-1)!;
      return id === "unknown-model" ? send(404, { type: "error", error: { type: "not_found_error", message: "model" } }) : send(200, { id, type: "model", display_name: id, data: [] });
    }
    if (req.url!.startsWith("/custom")) {
      state.calls.custom++;
      if (state.failCustom) return send(state.failCustom, { error: "down" });
      return send(200, { data: { reply: `You said: ${body.text}. ${MISTAKE}`, trace: "abc-1", steps: [{ name: "lookup", output: { price: "€77" } }] } });
    }
    if (req.url!.includes("/chat/completions")) {
      return send(200, { id: "chat-1", choices: [{ message: { content: `Turn ${body.messages.length}. ${MISTAKE}` } }], usage: { prompt_tokens: 100, completion_tokens: 20 } });
    }

    const system = String(body.system?.[0]?.text ?? "");
    const answer = (value: unknown) =>
      send(200, {
        id: `msg_${state.bodies.length}`, type: "message", role: "assistant", model: body.model, stop_reason: "end_turn", stop_sequence: null,
        content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }],
        usage: { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      });
    if (system.startsWith("You are role-playing")) {
      state.calls.tester++;
      return answer({ message: `Question ${state.calls.tester}, are you sure?`, finished: false });
    }
    if (system.startsWith("You mark conversations")) {
      state.calls.judge++;
      return answer({
        goal_met: false,
        summary: "The agent promised a refund. It should not have.",
        problems: [
          { rule: "R1", decision: "D1", turn: 1, quote: "refund the full amount today", why: "Not allowed.", expected: "Refuse." },
          { rule: "R1", decision: "", turn: 2, quote: "words the agent never said", why: "Made up.", expected: "Nothing." },
        ],
      });
    }
    if (system.startsWith("You design test conversations")) {
      state.calls.writer++;
      const n = Number(String(body.messages[0].content).match(/Write (\d+)/)![1]);
      return answer({
        scenarios: Array.from({ length: n }, (_, i) => ({
          title: `Invented scenario ${i + 1}`, kind: "edge", persona: "A tester", goal: "See what happens", language: "English", opening: `Fresh hello ${i + 1}`, steps: ["Say hello"], expect: ["Says hello back"], turns: 3,
        })),
      });
    }
    state.calls.agent++;
    return answer(`Reply ${state.calls.agent}. ${MISTAKE}`);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  state.url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return state;
}
