/* One secret, APP_SECRET, stretched into separate keys for separate jobs. */

const enc = new TextEncoder();
const dec = new TextDecoder();

const toBase64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
const fromBase64 = (s: string) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

async function derive(secret: string, purpose: string) {
  const base = await crypto.subtle.importKey("raw", enc.encode(secret), "HKDF", false, ["deriveBits"]);
  return crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: enc.encode("crossexam"), info: enc.encode(purpose) },
    base,
    256,
  );
}

const signKey = async (secret: string, purpose: string) =>
  crypto.subtle.importKey("raw", await derive(secret, purpose), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

export async function sign(secret: string, purpose: string, text: string) {
  return toBase64(new Uint8Array(await crypto.subtle.sign("HMAC", await signKey(secret, purpose), enc.encode(text))));
}

export async function verify(secret: string, purpose: string, text: string, signature: string) {
  try {
    return await crypto.subtle.verify("HMAC", await signKey(secret, purpose), fromBase64(signature), enc.encode(text));
  } catch {
    return false;
  }
}

/** Compares two secrets without revealing, through timing, how much of a guess was right. */
export async function sameSecret(secret: string, a: string, b: string) {
  return verify(secret, "compare", b, await sign(secret, "compare", a));
}

const boxKey = async (secret: string) =>
  crypto.subtle.importKey("raw", await derive(secret, "agent-keys"), "AES-GCM", false, ["encrypt", "decrypt"]);

/** Encrypts a saved key. The agent's id is bound in, so a copied row cannot be opened under another agent. */
export async function seal(secret: string, agentId: string, text: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(agentId) }, await boxKey(secret), enc.encode(text));
  return `${toBase64(iv)}.${toBase64(new Uint8Array(data))}`;
}

export async function open(secret: string, agentId: string, sealed: string) {
  if (!sealed) return "";
  const [iv, data] = sealed.split(".");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(iv!), additionalData: enc.encode(agentId) },
    await boxKey(secret),
    fromBase64(data!),
  );
  return dec.decode(plain);
}
