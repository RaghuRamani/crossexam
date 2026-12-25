export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Ids are made here, so something new is on the page at once and can be changed again before it is saved. */
export const newId = (kind: "rul" | "cfl") => `${kind}_${crypto.randomUUID().replaceAll("-", "").slice(0, 16)}`;

export async function api<T = { ok: true }>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Could not reach the server. Check your connection.", 0);
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || data === null) throw new ApiError(data?.error ?? "Something went wrong on the server.", res.status);
  return data;
}
