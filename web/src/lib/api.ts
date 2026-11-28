export type Role = "CANDIDATE" | "HR_MANAGER" | "TECH_LEAD" | "ADMIN";

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  companyId: string | null;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
  get isAiNotConfigured() {
    return this.code === "AI_NOT_CONFIGURED";
  }
  get isConsentRequired() {
    return this.code === "CONSENT_REQUIRED";
  }
  get isAiUnavailable() {
    return this.code === "AI_UNAVAILABLE";
  }
}

const KEY = "aiv.session";
const BASE = "/api/v1";

export interface Session {
  user: User;
  accessToken: string;
  refreshToken: string;
}

export const sessionStore = {
  get(): Session | null {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? (JSON.parse(raw) as Session) : null;
    } catch {
      return null;
    }
  },
  set(s: Session | null) {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
    listeners.forEach((l) => l());
  },
};
const listeners = new Set<() => void>();
export const onSessionChange = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

let refreshing: Promise<boolean> | null = null;

// One refresh at a time. Returns false when the session cannot be renewed.
function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    const s = sessionStore.get();
    if (!s) return false;
    try {
      const res = await fetch(`${BASE}/auth/refresh`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ refreshToken: s.refreshToken }),
      });
      if (!res.ok) {
        sessionStore.set(null);
        return false;
      }
      sessionStore.set((await res.json()) as Session);
      return true;
    } catch {
      return false;
    }
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function raw(path: string, init: RequestInit & { json?: unknown }, auth: boolean): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.json !== undefined) headers.set("content-type", "application/json");
  const s = sessionStore.get();
  if (auth && s) headers.set("authorization", `Bearer ${s.accessToken}`);
  return fetch(`${BASE}${path}`, { ...init, headers, body: init.json !== undefined ? JSON.stringify(init.json) : init.body });
}

async function request(path: string, init: RequestInit & { json?: unknown } = {}, auth = true): Promise<Response> {
  let res: Response;
  try {
    res = await raw(path, init, auth);
    if (res.status === 401 && auth && sessionStore.get() && (await refresh())) res = await raw(path, init, auth);
  } catch {
    throw new ApiError(0, "NETWORK", "Serverga ulanib bo'lmadi. Internetni tekshiring.");
  }
  if (!res.ok) {
    let code = "ERROR";
    let message = "Xatolik yuz berdi";
    try {
      const body = await res.json();
      code = body?.error?.code ?? code;
      message = body?.error?.message ?? message;
    } catch {
      /* keep defaults */
    }
    throw new ApiError(res.status, code, message);
  }
  return res;
}

async function json<T>(path: string, init: RequestInit & { json?: unknown } = {}, auth = true): Promise<T> {
  const res = await request(path, init, auth);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export const api = {
  get: <T>(p: string) => json<T>(p),
  post: <T>(p: string, body?: unknown) => json<T>(p, { method: "POST", json: body ?? {} }),
  patch: <T>(p: string, body: unknown) => json<T>(p, { method: "PATCH", json: body }),
  del: <T>(p: string) => json<T>(p, { method: "DELETE" }),
  publicPost: <T>(p: string, body: unknown) => json<T>(p, { method: "POST", json: body }, false),
  async blob(p: string): Promise<Blob> {
    return (await request(p)).blob();
  },
  // Raw binary upload (video chunks, JPEG frames, audio). Returns the JSON reply.
  postRaw: <T>(p: string, body: Blob, contentType: string) => json<T>(p, { method: "POST", body, headers: { "content-type": contentType } }),
  // JSON request that answers with binary data (spoken question audio).
  async postBlob(p: string, body: unknown): Promise<Blob> {
    return (await request(p, { method: "POST", json: body })).blob();
  },
};

export async function logoutRemote() {
  const s = sessionStore.get();
  sessionStore.set(null);
  if (s) await fetch(`${BASE}/auth/logout`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ refreshToken: s.refreshToken }) }).catch(() => undefined);
}
