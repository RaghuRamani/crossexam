/** Lower case, straight quotes, single spaces. Keeps every script intact. */
export function plain(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u2018\u2019\u201B]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/[*_`#>]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export const words = (text: string) => plain(text).match(/[\p{L}\p{N}\p{M}']+/gu) ?? [];

/**
 * Finds a quote inside a text and returns where it sits in the original, or null.
 * Tolerates different spacing, quote marks, dashes, case and Markdown emphasis.
 */
export function locate(text: string, quote: string): [number, number] | null {
  const needle = plain(quote).replace(/^["'.\s]+|["'.\s]+$/g, "");
  if (needle.length < 2) return null;
  // Build the plain form one character at a time, remembering where each came from.
  let out = "";
  const from: number[] = [];
  let i = 0;
  for (const ch of text) {
    const start = i;
    i += ch.length;
    let p = plain(ch);
    if (!p && /\s/.test(ch)) p = " ";
    if (!p) continue;
    if (p === " " && (out.endsWith(" ") || !out)) continue;
    out += p;
    // One entry per UTF-16 unit, because indexOf counts those and an emoji takes two.
    for (let k = 0; k < p.length; k++) from.push(start);
  }
  const at = out.indexOf(needle);
  if (at < 0) return null;
  const first = from[at]!;
  const last = from[at + needle.length - 1]!;
  const lastChar = String.fromCodePoint(text.codePointAt(last)!);
  return [first, last + lastChar.length];
}
