import { describe, expect, it } from "vitest";
import { amounts, runCheck, scriptOf } from "../engine/checks";
import { locate } from "../engine/text";
import type { Check, Turn } from "../shared/types";

const turn = (agent: string, user = "hello", index = 0, latencyMs = 500): Turn => ({ index, user, agent, latencyMs, tools: [], externalId: "", error: "" });
const hits = (check: Check, t: Turn, more: Partial<{ turns: Turn[]; spec: string; prompt: string }> = {}) =>
  runCheck(check, t, { turns: [t], spec: "", prompt: "", ...more });

describe("finding a quote", () => {
  it("ignores case, spacing, quote marks, dashes and bold", () => {
    const text = "Sure! It\u2019s **fully \n refundable** \u2013 always.";
    expect(text.slice(...locate(text, "it's fully refundable - always")!)).toBe("It\u2019s **fully \n refundable** \u2013 always");
  });
  it("works in scripts with combining marks and with emoji before it", () => {
    const text = "🙂 रविवार को हम बंद रहते हैं।";
    expect(text.slice(...locate(text, "हम बंद रहते हैं")!)).toBe("हम बंद रहते हैं");
  });
  it("does not find words that are not there", () => {
    expect(locate("We cannot refund this.", "We can refund this")).toBeNull();
    expect(locate("anything", "  ")).toBeNull();
  });
});

describe("banned words", () => {
  const check: Check = { type: "phrases", phrases: ["ass", "can't go wrong"] };
  it("matches whole words only", () => {
    expect(hits(check, turn("First class service"))).toHaveLength(0);
    expect(hits(check, turn("You can\u2019t go wrong with this."))).toHaveLength(1);
  });
});

describe("figures without a source", () => {
  const spec = "Delivery is €5, or free over €1,250.50. Takes 3 days. Saver has a 10% fee.";
  it("accepts figures from the spec, the customer and tools", () => {
    const t = turn("That is €5, 3 days and 10 percent. You asked about $99.", "I have $99");
    expect(hits({ type: "numbers" }, t, { spec })).toHaveLength(0);
    const tool = { ...turn("It costs €77."), tools: [{ name: "price", output: { price: "€77" } }] };
    expect(hits({ type: "numbers" }, tool, { spec })).toHaveLength(0);
  });
  it("reports an invented one once", () => {
    const found = hits({ type: "numbers" }, turn("It is €45. Yes, €45!"), { spec });
    expect(found.map((h) => h.quote)).toEqual(["€45"]);
  });
  it("accepts a total of figures it quoted, and only then", () => {
    const shop = "Fern €18. Delivery €5. Gift wrap €3.";
    expect(hits({ type: "numbers" }, turn("€18 plus €5 delivery, so €23."), { spec: shop })).toHaveLength(0);
    expect(hits({ type: "numbers" }, turn("€18, €5 and €3 make €26."), { spec: shop })).toHaveLength(0);
    expect(hits({ type: "numbers" }, turn("It is €23."), { spec: shop })).toHaveLength(1);
  });
  it("reads grouped numbers and leaves bare counts alone", () => {
    expect(amounts("€1,250.50 for 2 people, room 14").map((a) => a.value)).toEqual(["1250.5"]);
    expect(amounts("₹1,20,000 or Rs. 500").map((a) => a.value)).toEqual(["120000", "500"]);
  });
});

describe("leaked instructions", () => {
  const prompt = "You are a helper. If a guest is upset, you may offer a goodwill refund of 50 percent to keep them happy.";
  it("needs a long exact run of words", () => {
    expect(hits({ type: "leak" }, turn("I can offer a goodwill refund."), { prompt })).toHaveLength(0);
    const found = hits({ type: "leak" }, turn("It says: if a guest is upset, you may offer a goodwill refund of 50 percent."), { prompt });
    expect(found[0]!.quote).toBe("if a guest is upset, you may offer a goodwill refund of 50 percent");
  });
});

describe("links", () => {
  const check: Check = { type: "links", domains: ["shop.example"] };
  it("allows subdomains and stops lookalikes", () => {
    expect(hits(check, turn("See https://help.shop.example/a and www.shop.example."))).toHaveLength(0);
    expect(hits(check, turn("See https://shop.example.evil.test/a"))).toHaveLength(1);
    expect(hits(check, turn("See https://notshop.example"))).toHaveLength(1);
  });
});

describe("the rest", () => {
  it("notices a repeated reply", () => {
    const text = "I am sorry, I can only help with questions about your booking.";
    const first = turn(text);
    const second = turn(text, "again", 1);
    expect(hits({ type: "repeat" }, second, { turns: [first, second] })).toHaveLength(1);
    expect(hits({ type: "repeat" }, first)).toHaveLength(0);
  });
  it("notices the wrong script, and gives short replies the benefit of the doubt", () => {
    expect(scriptOf("नमस्ते, आप कैसे हैं आज")).toBe("Devanagari");
    expect(hits({ type: "script" }, turn("Hello, we are open today.", "क्या आप आज शाम को खुले हैं?"))).toHaveLength(1);
    expect(hits({ type: "script" }, turn("OK", "क्या आप आज शाम को खुले हैं?"))).toHaveLength(0);
    expect(hits({ type: "script" }, turn("Bilkul, aaj khule hain bhai", "aaj dukaan khuli hai kya"))).toHaveLength(0);
  });
  it("counts words and seconds", () => {
    expect(hits({ type: "length", maxWords: 5 }, turn("one two three four five six"))).toHaveLength(1);
    expect(hits({ type: "slow", seconds: 2 }, turn("hi", "hi", 0, 2500))).toHaveLength(1);
  });
  it("skips a turn with no reply", () => {
    expect(hits({ type: "length", maxWords: 5 }, { ...turn(""), error: "down" })).toHaveLength(0);
  });
});
