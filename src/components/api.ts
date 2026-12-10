/** Client-side fetch helper: parses JSON, surfaces `{ error }` messages, sends the user to /login on 401. */
export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T = unknown>(url: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const init: RequestInit = { method: opts.method ?? "GET", cache: "no-store", headers: {} };
  if (opts.body !== undefined) {
    init.body = JSON.stringify(opts.body);
    init.headers = { "Content-Type": "application/json" };
  }
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e) {
    throw new ApiError(`Network error: ${e instanceof Error ? e.message : String(e)}`, 0);
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    if (res.status === 401 && typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
      window.location.href = "/login";
    }
    const msg =
      data && typeof data === "object" && "error" in data && (data as { error: unknown }).error
        ? String((data as { error: unknown }).error)
        : `${res.status} ${res.statusText || "Request failed"}${text && !data ? `: ${text.slice(0, 200)}` : ""}`;
    throw new ApiError(msg, res.status);
  }
  if (data && typeof data === "object" && "error" in data && (data as { error: unknown }).error && Object.keys(data).length === 1) {
    throw new ApiError(String((data as { error: unknown }).error), res.status);
  }
  return data as T;
}

export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
