export interface ApiResponse {
  status: number;
  body: unknown;
}

/** Minimal JSON client for the regression harness. */
export async function call(base: string, method: string, path: string, body?: unknown): Promise<ApiResponse> {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON body kept as text */
  }
  return { status: res.status, body: parsed };
}

export const get = (base: string, path: string) => call(base, 'GET', path);

/** Read a nested value like `orders.0._id` from a response body. */
export function at(body: unknown, path: string): string {
  const v = path
    .split('.')
    .reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), body);
  if (typeof v !== 'string') throw new Error(`No string at ${path}`);
  return v;
}
