import { CLAUDE_MODELS } from "../../engine/pricing";
import type { Connection } from "../../shared/types";
import { Area, Field, Input, NumberInput } from "../ui/fields";

export const BLANK: { [K in Connection["kind"]]: Extract<Connection, { kind: K }> } = {
  claude: { kind: "claude", model: "claude-haiku-5-5", prompt: "" },
  openai: { kind: "openai", baseUrl: "", model: "", prompt: "", inputPrice: 0, outputPrice: 0 },
  http: { kind: "http", url: "", keyHeader: "Authorization", body: '{\n  "text": "{{message}}",\n  "conversation": "{{session}}"\n}', replyPath: "", toolsPath: "", idPath: "", pricePerMessage: 0 },
};

/** How the suite talks to the agent. The same fields when adding one and when changing it. */
export function ConnectionFields({ value: c, onChange, secret, onSecret, hasKey }: {
  value: Connection;
  onChange: (c: Connection) => void;
  /** Undefined until something is typed, so a saved key is left alone. */
  secret: string | undefined;
  onSecret: (s: string) => void;
  hasKey?: boolean;
}) {
  const put = (x: object) => onChange({ ...c, ...x } as Connection);
  const plain = { spellCheck: false, autoComplete: "off" };
  return (
    <>
      {c.kind === "claude" && (
        <Field label="Model"><select value={c.model} onChange={(e) => put({ model: e.target.value })}>{CLAUDE_MODELS.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.note.toLowerCase()})</option>)}</select></Field>
      )}
      {c.kind === "openai" && (
        <>
          <Field label="Address"><Input type="url" required {...plain} value={c.baseUrl} onText={(baseUrl) => put({ baseUrl })} placeholder="https://api.example.com/v1" /></Field>
          <Field label="Model name"><Input required {...plain} value={c.model} onText={(model) => put({ model })} /></Field>
        </>
      )}
      {c.kind === "http" && (
        <>
          <Field label="Address"><Input type="url" required {...plain} value={c.url} onText={(url) => put({ url })} placeholder="https://example.com/api/chat" /></Field>
          <Field label="What to send" hint="JSON. {{message}}, {{session}} and {{history}} are filled in for each turn."><Area required {...plain} className="code" rows={5} value={c.body} onText={(body) => put({ body })} /></Field>
          <div className="pair">
            <Field label="Where the reply is"><Input required {...plain} value={c.replyPath} onText={(replyPath) => put({ replyPath })} placeholder="data.reply" /></Field>
            <Field label="Where its reply id is"><Input {...plain} value={c.idPath} onText={(idPath) => put({ idPath })} placeholder="Optional: data.trace_id" /></Field>
          </div>
          <Field label="Where its look-ups are" hint="Optional. With them, facts are checked against what the agent really found."><Input {...plain} value={c.toolsPath} onText={(toolsPath) => put({ toolsPath })} placeholder="data.steps" /></Field>
        </>
      )}
      {c.kind !== "claude" && (
        <div className={c.kind === "http" ? "pair" : undefined}>
          <Field label="Key" after={c.kind === "http" ? "Sent as typed, so include Bearer if it is needed." : "Stored encrypted. It is never shown again."}>
            <Input type="password" {...plain} value={secret ?? ""} onText={onSecret} placeholder={hasKey && secret === undefined ? "Saved" : ""} />
          </Field>
          {c.kind === "http" && <Field label="Header for the key" after="The key is stored encrypted."><Input {...plain} value={c.keyHeader} onText={(keyHeader) => put({ keyHeader })} /></Field>}
        </div>
      )}
      {c.kind !== "http" && (
        <Field label="Its instructions" hint={c.kind === "openai" ? "Optional. Sent as the system message." : "The system prompt, exactly as the agent will have it."}>
          <Area rows={7} required={c.kind === "claude"} maxLength={60_000} value={c.prompt} onText={(prompt) => put({ prompt })} />
        </Field>
      )}
      {c.kind === "openai" && (
        <div className="pair">
          <Field label="Input price"><NumberInput value={c.inputPrice} onNumber={(inputPrice) => put({ inputPrice })} min={0} max={1000} step={0.01} /></Field>
          <Field label="Output price"><NumberInput value={c.outputPrice} onNumber={(outputPrice) => put({ outputPrice })} min={0} max={1000} step={0.01} /></Field>
        </div>
      )}
      {c.kind === "http" && <Field label="Price of a message, in dollars" hint="If you know it. The spending limit then counts it."><NumberInput value={c.pricePerMessage} onNumber={(pricePerMessage) => put({ pricePerMessage })} min={0} max={10} step={0.0001} /></Field>}
      {c.kind === "openai" && <p className="fine">Prices are in dollars per million tokens, so the spending limit can count this agent too.</p>}
    </>
  );
}
