// HTTP to the app, as the admin (session cookie) or as a board (Bearer token).
export interface Res<T> { status: number; body: T }
type AdminMethod = "GET" | "POST" | "DELETE";

async function read<T>(r: Response): Promise<Res<T>> {
  const text = await r.text();
  return { status: r.status, body: (text ? JSON.parse(text) : null) as T };
}

export class AqaClient {
  private cookie: string | null = null;

  // timeoutMs: a request that hangs must not freeze the simulator (one tick waits for all boards).
  constructor(private readonly baseUrl: string, private readonly password: string, private readonly timeoutMs = 10_000) {}

  private async login(): Promise<void> {
    const r = await fetch(`${this.baseUrl}/api/v1/session`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: this.password }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!r.ok) throw new Error(`admin login failed: HTTP ${r.status}`);
    this.cookie = (r.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
  }

  private send(method: AdminMethod, path: string, body: unknown): Promise<Response> {
    return fetch(this.baseUrl + path, {
      method,
      signal: AbortSignal.timeout(this.timeoutMs),
      headers: { cookie: this.cookie ?? "", ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  /** An admin call; logs in when needed, and once more if the session has expired. */
  async admin<T>(method: AdminMethod, path: string, body?: unknown): Promise<Res<T>> {
    if (this.cookie === null) await this.login();
    let r = await this.send(method, path, body);
    if (r.status === 401) {
      await this.login();
      r = await this.send(method, path, body);
    }
    return read<T>(r);
  }

  /** A board call (POST /api/v1/devices/{id}{path}). */
  async device<T>(id: string, token: string, path: string, body: unknown): Promise<Res<T>> {
    const r = await fetch(`${this.baseUrl}/api/v1/devices/${id}${path}`, {
      method: "POST",
      signal: AbortSignal.timeout(this.timeoutMs),
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return read<T>(r);
  }
}
