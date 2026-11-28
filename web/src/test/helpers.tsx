import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { App } from "../App";
import { AuthProvider } from "../lib/auth";
import { sessionStore, type Role } from "../lib/api";

export type Handler = (url: string, init: RequestInit) => { status?: number; body?: unknown } | undefined;

export function mockFetch(handler: Handler) {
  const calls: { url: string; method: string; headers: Headers; body: unknown }[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const headers = new Headers(init.headers);
    calls.push({ url, method: init.method ?? "GET", headers, body: typeof init.body === "string" ? JSON.parse(init.body) : init.body });
    const r = handler(url, init) ?? { status: 404, body: { error: { code: "NOT_FOUND", message: "Topilmadi" } } };
    const status = r.status ?? 200;
    return new Response(status === 204 ? null : JSON.stringify(r.body ?? {}), { status, headers: { "content-type": "application/json" } });
  });
  vi.stubGlobal("fetch", fn);
  return calls;
}

export function loginAs(role: Role) {
  sessionStore.set({ user: { id: "u1", email: "x@y.z", fullName: `Test ${role}`, role, companyId: "c1" }, accessToken: "a1", refreshToken: "r1" });
}

export function renderApp(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

export interface FakeTrack {
  kind: string;
  stopped: boolean;
  onended: (() => void) | null;
  stop(): void;
  addEventListener(t: string, fn: () => void): void;
  removeEventListener(): void;
}
const track = (kind: string): FakeTrack => ({
  kind,
  stopped: false,
  onended: null,
  stop() {
    this.stopped = true;
  },
  addEventListener(t, fn) {
    if (t === "ended") this.onended = fn;
  },
  removeEventListener() {},
});

// jsdom has no camera, MediaStream or MediaRecorder. These fakes stand in for them (no real media is exercised).
export function mockMedia(opts: { deny?: boolean; noMediaRecorder?: boolean } = {}) {
  const stream = { getTracks: () => [stream.v, stream.a], getVideoTracks: () => [stream.v], getAudioTracks: () => [stream.a], v: track("video"), a: track("audio") };
  const getUserMedia = vi.fn(async () => {
    if (opts.deny) throw Object.assign(new Error("denied"), { name: "NotAllowedError" });
    return stream;
  });
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
  class FakeRecorder {
    static isTypeSupported = (t: string) => t === "video/webm;codecs=vp8,opus" || t === "audio/webm;codecs=opus";
    state = "inactive";
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    private listeners: (() => void)[] = [];
    onstop: (() => void) | null = null;
    constructor(public s: unknown, public o: unknown) {
      FakeRecorder.instances.push(this);
    }
    static instances: FakeRecorder[] = [];
    start() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob(["voice"], { type: "audio/webm" }) });
      this.onstop?.();
      this.listeners.forEach((l) => l());
    }
    addEventListener(_t: string, fn: () => void) {
      this.listeners.push(fn);
    }
  }
  if (!opts.noMediaRecorder) vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal("MediaStream", class { constructor(public tracks: unknown[]) {} });
  return { stream, getUserMedia, recorders: FakeRecorder.instances };
}
