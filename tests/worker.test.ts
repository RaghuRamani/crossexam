import { describe, expect, it } from "vitest";
import { open, sameSecret, seal, sign, verify } from "../worker/crypto";
import { cell, report } from "../engine/report";
import { samples } from "../engine/samples";
import { playRun } from "../engine/samples/play";

const SECRET = "0123456789abcdef0123456789abcdef";

describe("secrets", () => {
  it("opens a key only with the right secret and for the right agent", async () => {
    const sealed = await seal(SECRET, "agent-1", "sk-live-€");
    expect(sealed).not.toContain("sk-live");
    expect(await open(SECRET, "agent-1", sealed)).toBe("sk-live-€");
    await expect(open(SECRET, "agent-2", sealed)).rejects.toThrow();
    await expect(open(`${SECRET}x`, "agent-1", sealed)).rejects.toThrow();
    expect(await seal(SECRET, "agent-1", "sk-live-€")).not.toBe(sealed);
  });
  it("signs for one purpose only", async () => {
    const s = await sign(SECRET, "session", "text");
    expect(await verify(SECRET, "session", "text", s)).toBe(true);
    expect(await verify(SECRET, "address", "text", s)).toBe(false);
    expect(await verify(SECRET, "session", "text", "!!")).toBe(false);
    expect(await sameSecret(SECRET, "abc", "abc")).toBe(true);
    expect(await sameSecret(SECRET, "abc", "abcd")).toBe(false);
  });
});

describe("the report", () => {
  it("cannot smuggle a formula into a spreadsheet", () => {
    expect(cell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(cell("plain")).toBe("plain");
    expect(cell("a,b\nc")).toBe('"a,b\nc"');
  });
  it("leaves a negative number a number", () => {
    expect(cell(-2)).toBe("-2");
  });
  it("has one line per message, with its id and what went wrong", async () => {
    expect(report([]).trim().split("\r\n")).toHaveLength(1);
    const { run, conversations } = await playRun(samples[0]!, samples[0]!.runs[0]!, 0);
    const lines = report(conversations.map((conversation) => ({ run, conversation }))).trim().split("\r\n");
    expect(lines).toHaveLength(1 + conversations.reduce((n, c) => n + c.turns.length, 0));
    expect(lines.filter((l) => /,sample-loftline-\d+,blocker,/.test(l))).toHaveLength(4);
    expect(lines.slice(1).every((l) => l.startsWith("Juniper,run_loftline_1,Example: "))).toBe(true);
  });
});
