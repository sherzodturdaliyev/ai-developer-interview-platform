import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sessionStore } from "../lib/api";
import { loginAs, mockFetch, mockMedia, renderApp, type Handler } from "./helpers";

vi.mock("../lib/media", async (orig) => ({
  ...(await orig<typeof import("../lib/media")>()),
  captureFrame: async () => new Blob(["jpegdata"], { type: "image/jpeg" }),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "mediaDevices");
  sessionStore.set(null);
});

const config = { storage: "postgres", maxMb: 50, videoBitrate: 250000, retentionDays: 30, consentVersion: "v1", consentText: "Rozilik matni: video yoziladi.", proctoring: { minIntervalSec: 15, maxFrames: 30 } };
const assigned = { id: "i1", status: "ASSIGNED", durationMinutes: 30, maxQuestions: 5, startedAt: null };
const running = { ...assigned, status: "IN_PROGRESS", startedAt: new Date().toISOString() };
const question = { id: "q1", position: 1, prompt: "Closure nima?", type: "THEORY", topics: [], difficulty: 2, source: "AI_GENERATED", totalQuestions: 5 };

const roomHandler = (interview: object, extra: Handler = () => undefined): Handler => (url, init) => {
  const r = extra(url, init);
  if (r) return r;
  if (url.endsWith("/recordings/config")) return { body: config };
  if (url.endsWith("/interviews/i1") && !init.method) return { body: { interview, questions: [] } };
  if (url.includes("/questions/next")) return { body: { done: false, question } };
  if (url.endsWith("/recording/chunks?seq=0") || url.includes("/recording/chunks")) return { status: 201, body: { duplicate: false } };
};
const grantCamera = async () => userEvent.click(await screen.findByRole("button", { name: /ruxsat berish|qayta yoqish/i }));

describe("pre-start consent and camera gate", () => {
  it("keeps Start disabled until consent is given AND the camera is granted, then records consent before starting", async () => {
    loginAs("CANDIDATE");
    let started = false;
    const calls = mockFetch(roomHandler(assigned, (url, init) => {
      if (url.endsWith("/consent")) return { status: 201, body: {} };
      if (url.endsWith("/start")) {
        started = true;
        return { body: {} };
      }
      if (started && url.endsWith("/interviews/i1") && !init.method) return { body: { interview: running, questions: [] } };
    }));
    mockMedia();
    renderApp("/interviews/i1");
    const start = await screen.findByRole("button", { name: "Intervyuni boshlash" });
    expect(screen.getByText("Rozilik matni: video yoziladi.")).toBeInTheDocument();
    expect(screen.getByText(/30 kun saqlanadi/)).toBeInTheDocument();
    expect(start).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox"));
    expect(start).toBeDisabled();
    await grantCamera();
    await waitFor(() => expect(start).toBeEnabled());
    expect(screen.getByLabelText("Kamera ko'rinishi")).toBeInTheDocument();
    await userEvent.click(start);
    expect(await screen.findByText("Closure nima?")).toBeInTheDocument();
    const paths = calls.map((c) => c.url.replace("/api/v1", ""));
    expect(paths.indexOf("/interviews/i1/consent")).toBeGreaterThan(-1);
    expect(paths.indexOf("/interviews/i1/consent")).toBeLessThan(paths.indexOf("/interviews/i1/start"));
    expect(calls.find((c) => c.url.endsWith("/consent"))?.body).toEqual({ accepted: true, consentVersion: "v1" });
    expect(screen.getByText(/REC/)).toBeInTheDocument();
  });

  it("blocks with instructions when the camera is denied and offers no bypass", async () => {
    loginAs("CANDIDATE");
    mockFetch(roomHandler(assigned));
    mockMedia({ deny: true });
    renderApp("/interviews/i1");
    await userEvent.click(await screen.findByRole("checkbox"));
    await grantCamera();
    expect(await screen.findByRole("alert")).toHaveTextContent("ruxsat berilmadi");
    expect(screen.getByRole("button", { name: "Intervyuni boshlash" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /davom|o'tkazib|kamerasiz/i })).toBeNull();
  });

  it("blocks when the browser has no camera API", async () => {
    loginAs("CANDIDATE");
    mockFetch(roomHandler(assigned));
    renderApp("/interviews/i1");
    expect((await screen.findAllByRole("alert"))[0]).toHaveTextContent("kamera va video yozuvni qo'llab-quvvatlamaydi");
    expect(screen.getByRole("button", { name: "Intervyuni boshlash" })).toBeDisabled();
  });
});

describe("voice conversation in the room", () => {
  it("shows an explicit text-only notice when the server voice fails and the browser has no speech", async () => {
    loginAs("CANDIDATE");
    mockFetch(roomHandler(running, (url) => (url.endsWith("/voice/speak") ? { status: 502, body: { error: { code: "AI_UNAVAILABLE", message: "x" } } } : undefined)));
    mockMedia();
    renderApp("/interviews/i1");
    await grantCamera();
    expect(await screen.findByText("Closure nima?")).toBeInTheDocument();
    expect(await screen.findByText(/Savolni ovozlashtirib bo'lmadi/)).toBeInTheDocument();
    expect(screen.getByLabelText("Javobingiz")).toBeEnabled();
  });

  it("puts the transcript into an editable textarea and sends only what the candidate confirms", async () => {
    loginAs("CANDIDATE");
    const calls = mockFetch(roomHandler(running, (url) => {
      if (url.endsWith("/voice/transcribe")) return { body: { transcript: "Closure bu funksiya" } };
      if (url.endsWith("/answers")) return { status: 201, body: {} };
    }));
    mockMedia();
    renderApp("/interviews/i1");
    await grantCamera();
    await userEvent.click(await screen.findByRole("button", { name: "Ovoz bilan javob berish" }));
    await userEvent.click(await screen.findByRole("button", { name: "To'xtatish va matnga aylantirish" }));
    const box = (await screen.findByLabelText("Javobingiz")) as HTMLTextAreaElement;
    await waitFor(() => expect(box.value).toBe("Closure bu funksiya"));
    expect(calls.find((c) => c.url.endsWith("/voice/transcribe"))?.headers.get("content-type")).toBe("audio/webm;codecs=opus");
    await userEvent.type(box, " va muhit");
    expect(box.value).toBe("Closure bu funksiya va muhit");
    await userEvent.click(screen.getByRole("button", { name: "Javobni yuborish" }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith("/answers"))?.body).toMatchObject({ content: "Closure bu funksiya va muhit" }));
  });
});

describe("recording across a camera reconnect", () => {
  it("continues the chunk sequence from the server after the first uploader finished", async () => {
    loginAs("CANDIDATE");
    const calls = mockFetch((url) => {
      if (url.endsWith("/interviews/i1/recording")) return { body: { recording: { nextSeq: calls.filter((c) => c.url.includes("/recording/chunks")).length } } };
      if (url.includes("/recording/chunks")) return { status: 201, body: { duplicate: false } };
      if (url.endsWith("/recording/finish")) return { body: {} };
    });
    const { stream, recorders } = mockMedia();
    const { RecordingUploader } = await import("../lib/media");
    const cfg = { maxMb: 10, videoBitrate: 1000 };
    const first = new RecordingUploader("i1", stream as unknown as MediaStream, cfg, () => undefined, 0);
    first.start();
    recorders[0]!.ondataavailable?.({ data: new Blob(["a"]) });
    recorders[0]!.ondataavailable?.({ data: new Blob(["b"]) });
    const done = first.finish();
    const second = new RecordingUploader("i1", stream as unknown as MediaStream, cfg, () => undefined, 0);
    second.start(done);
    recorders[1]!.ondataavailable?.({ data: new Blob(["c"]) });
    await second.finish();
    const seqs = calls.filter((c) => c.url.includes("/recording/chunks")).map((c) => c.url.split("seq=")[1]);
    // The fake recorder also emits one final chunk on stop: 3 chunks from the first uploader, 2 from the second.
    expect(seqs).toEqual(["0", "1", "2", "3", "4"]);
  });
});

describe("proctoring client", () => {
  it("never blocks answering when frame analysis fails", async () => {
    loginAs("CANDIDATE");
    const calls = mockFetch(roomHandler(running, (url) => {
      if (url.includes("/proctoring/frame")) return { status: 503, body: { error: { code: "AI_UNAVAILABLE", message: "x" } } };
      if (url.endsWith("/answers")) return { status: 201, body: {} };
    }));
    mockMedia();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    renderApp("/interviews/i1");
    await grantCamera();
    expect(await screen.findByText("Closure nima?")).toBeInTheDocument();
    expect(screen.getByText("Kamera tekshiruvi faol")).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_100);
    });
    vi.useRealTimers();
    await waitFor(() => expect(calls.some((c) => c.url.includes("/proctoring/frame"))).toBe(true));
    expect(await screen.findByText("Tekshiruv mavjud emas")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Javobingiz"), "javob");
    await userEvent.click(screen.getByRole("button", { name: "Javobni yuborish" }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith("/answers"))).toBe(true));
  });
});

describe("reviewer proctoring view", () => {
  it("lists AI flags with the advisory banner and dismisses one through the API", async () => {
    loginAs("HR_MANAGER");
    const report = { id: "r1", status: "READY", overallScore: null, sectionScores: [], narrative: null, limitations: [], provider: null, model: null, interview: { id: "i1", level: "MIDDLE", completedAt: null, vacancy: null, candidate: { fullName: "Ali" } }, reviews: [] };
    const calls = mockFetch((url, init) => {
      if (url.endsWith("/reports/r1")) return { body: { report, proctoring: { totalEvents: 1 } } };
      if (url.endsWith("/interviews/i1/proctoring/events")) return { body: { items: [{ id: "e1", type: "PHONE_VISIBLE", offsetSec: 75, confidence: 0.8, note: null, hasSnapshot: false, reviewState: "OPEN" }] } };
      if (url.endsWith("/interviews/i1/recording")) return { body: { recording: { status: "FINISHED", sizeBytes: 1000 } } };
      if (url.endsWith("/proctoring/events/e1") && init.method === "PATCH") return { body: { event: { id: "e1", reviewState: "DISMISSED" } } };
      if (url.endsWith("/interviews/i1")) return { body: { interview: {}, questions: [] } };
    });
    renderApp("/reports/r1");
    expect(await screen.findByText("AI belgilari tavsiya xarakterida, qaror insonda.")).toBeInTheDocument();
    expect(await screen.findByText("Telefon ko'rindi")).toBeInTheDocument();
    expect(screen.getByText(/01:15, ishonch: 80%/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Videoni yuklash" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Rad etish" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ state: "DISMISSED" }));
    expect(await screen.findByText("Rad etilgan belgi")).toBeInTheDocument();
  });
});
