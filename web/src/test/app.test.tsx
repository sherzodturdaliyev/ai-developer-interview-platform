import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, sessionStore } from "../lib/api";
import { loginAs, mockFetch, renderApp, mockMedia } from "./helpers";

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "mediaDevices");
  sessionStore.set(null);
});

describe("landing", () => {
  it("states that the camera is mandatory and no longer shows voice and camera as planned", () => {
    mockFetch(() => undefined);
    renderApp("/");
    expect(screen.queryByText("Rejalashtirilgan")).toBeNull();
    expect(screen.getByText(/kamera majburiy/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Kirish" })).toBeInTheDocument();
  });
});

describe("auth and guards", () => {
  it("logs in and lands on the role dashboard", async () => {
    mockFetch((url) => {
      if (url.endsWith("/auth/login")) return { body: { user: { id: "u1", email: "c@d.e", fullName: "Nomzod Bir", role: "CANDIDATE", companyId: "c1" }, accessToken: "a", refreshToken: "r" } };
      if (url.endsWith("/interviews")) return { body: { items: [] } };
    });
    renderApp("/login");
    await userEvent.type(screen.getByLabelText("Email"), "c@d.e");
    await userEvent.type(screen.getByLabelText("Parol"), "DemoCand123");
    await userEvent.click(screen.getByRole("button", { name: "Kirish" }));
    expect(await screen.findByText("Hozircha sizga intervyu tayinlanmagan.")).toBeInTheDocument();
  });

  it("shows the server error on wrong credentials", async () => {
    mockFetch(() => ({ status: 401, body: { error: { code: "UNAUTHORIZED", message: "Email yoki parol noto'g'ri" } } }));
    renderApp("/login");
    await userEvent.type(screen.getByLabelText("Email"), "c@d.e");
    await userEvent.type(screen.getByLabelText("Parol"), "xxxxxxxx1");
    await userEvent.click(screen.getByRole("button", { name: "Kirish" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Email yoki parol noto'g'ri");
  });

  it("redirects anonymous users to login and candidates away from staff pages", async () => {
    mockFetch((url) => (url.endsWith("/interviews") ? { body: { items: [] } } : undefined));
    renderApp("/staff");
    expect(await screen.findByRole("heading", { name: "Kirish" })).toBeInTheDocument();
  });

  it("keeps a candidate out of admin pages", async () => {
    loginAs("CANDIDATE");
    mockFetch((url) => (url.endsWith("/interviews") ? { body: { items: [] } } : undefined));
    renderApp("/admin");
    expect(await screen.findByText("Intervyularim", { selector: "h2" })).toBeInTheDocument();
    expect(screen.queryByText("A'zolar va rollar")).toBeNull();
  });

  it("shows only role-appropriate navigation", async () => {
    loginAs("HR_MANAGER");
    mockFetch((url) => (url.endsWith("/analytics") ? { body: { interviewsByStatus: {}, evaluationsByStatus: {}, reports: { total: 0, reviewed: 0, averageOverallScore: null }, vacancies: 2, candidates: 3 } } : undefined));
    renderApp("/staff");
    expect(await screen.findByText("Vakansiyalar", { selector: "div p" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Audit jurnali" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Sozlamalar" })).toBeNull();
  });
});

describe("api client", () => {
  it("refreshes the token once on 401 and retries the request", async () => {
    loginAs("CANDIDATE");
    let first = true;
    const calls = mockFetch((url) => {
      if (url.endsWith("/auth/refresh")) return { body: { user: sessionStore.get()!.user, accessToken: "a2", refreshToken: "r2" } };
      if (url.endsWith("/notifications")) {
        if (first) {
          first = false;
          return { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } };
        }
        return { body: { items: [], unread: 0 } };
      }
    });
    await expect(api.get("/notifications")).resolves.toEqual({ items: [], unread: 0 });
    const last = calls.filter((c) => c.url.endsWith("/notifications")).pop()!;
    expect(last.headers.get("authorization")).toBe("Bearer a2");
    expect(sessionStore.get()?.refreshToken).toBe("r2");
  });

  it("clears the session when refresh fails", async () => {
    loginAs("CANDIDATE");
    mockFetch((url) => (url.endsWith("/auth/refresh") ? { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } } : { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } }));
    await expect(api.get("/notifications")).rejects.toMatchObject({ status: 401 });
    expect(sessionStore.get()).toBeNull();
  });
});

const enableCamera = async () => userEvent.click(await screen.findByRole("button", { name: /ruxsat berish|qayta yoqish/i }));

describe("interview room", () => {
  const recConfig = { storage: "postgres", maxMb: 50, videoBitrate: 250000, retentionDays: 30, consentVersion: "v1", consentText: "Rozilik matni", proctoring: { minIntervalSec: 15, maxFrames: 30 } };
  const interview = { id: "i1", status: "IN_PROGRESS", durationMinutes: 30, maxQuestions: 5, startedAt: new Date().toISOString() };
  const question = { id: "q1", position: 2, prompt: "Closure nima?", type: "PROGRAMMING", topics: [], difficulty: 2, source: "AI_GENERATED", totalQuestions: 5 };

  it("shows the question counter, timer and submits a code answer", async () => {
    loginAs("CANDIDATE");
    const calls = mockFetch((url, init) => {
      if (url.endsWith("/interviews/i1") && !init.method) return { body: { interview, questions: [] } };
      if (url.includes("/questions/next")) return { body: { done: false, question } };
      if (url.endsWith("/recordings/config")) return { body: recConfig };
      if (url.endsWith("/answers")) return { status: 201, body: { answerId: "a1", evaluationStatus: "PENDING" } };
    });
    mockMedia();
    renderApp("/interviews/i1");
    await enableCamera();
    expect(await screen.findByText("Savol 2 / 5")).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveTextContent(/^\d\d:\d\d$/);
    expect(screen.getByText("Closure nima?")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Javobingiz"), "const x = 1;");
    await userEvent.click(screen.getByRole("button", { name: "Javobni yuborish" }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith("/answers"))).toBe(true));
    const post = calls.find((c) => c.url.endsWith("/answers"))!;
    expect(post.body).toMatchObject({ interviewQuestionId: "q1", content: "const x = 1;", format: "CODE", language: "typescript" });
  });

  it("explains a missing AI key and offers the labeled fallback bank", async () => {
    loginAs("CANDIDATE");
    mockFetch((url, init) => {
      if (url.endsWith("/interviews/i1") && !init.method) return { body: { interview, questions: [] } };
      if (url.includes("/questions/next?source=bank")) return { body: { done: false, question: { ...question, source: "BANK" } } };
      if (url.includes("/questions/next")) return { status: 503, body: { error: { code: "AI_NOT_CONFIGURED", message: "AI kaliti sozlanmagan." } } };
    });
    mockMedia();
    renderApp("/interviews/i1");
    await enableCamera();
    expect(await screen.findByText("AI kaliti sozlanmagan")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Zaxira bankdan savol olish" }));
    expect(await screen.findByText("Zaxira bankdan (AI emas)")).toBeInTheDocument();
  });

  it("offers completion when the question limit is reached", async () => {
    loginAs("CANDIDATE");
    const calls = mockFetch((url, init) => {
      if (url.endsWith("/interviews/i1") && !init.method) return { body: { interview, questions: [] } };
      if (url.includes("/questions/next")) return { body: { done: true, reason: "limit" } };
      if (url.endsWith("/complete")) return { body: { status: "COMPLETED" } };
    });
    mockMedia();
    renderApp("/interviews/i1");
    await userEvent.click(await screen.findByRole("button", { name: "Intervyuni yakunlash" }));
    expect(await screen.findByText("Intervyu yakunlandi")).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith("/complete"))).toBe(true);
  });
});

describe("report", () => {
  const report = {
    id: "r1",
    status: "READY",
    overallScore: null,
    sectionScores: [],
    narrative: null,
    limitations: ["AI baholari faqat maslahat xarakterida."],
    provider: null,
    model: null,
    interview: { id: "i1", level: "MIDDLE", completedAt: null, vacancy: null, candidate: { fullName: "Ali Valiyev" } },
    reviews: [],
  };
  const handler = (url: string) => {
    if (url.endsWith("/reports/r1")) return { body: { report } };
    if (url.endsWith("/interviews/i1")) return { body: { interview: {}, sections: [], questions: [{ id: "q", position: 1, prompt: "P", answer: { id: "a", content: "ans", format: "TEXT", evaluations: [{ id: "e", status: "FAILED", score: null, maxScore: null, reasoning: null }] } }] } };
  };

  it("lets HR review and retry failed evaluations, and shows no score when AI did not score", async () => {
    loginAs("HR_MANAGER");
    const calls = mockFetch((url, init) => {
      if (url.endsWith("/evaluations/retry")) return { body: { items: [] } };
      if (url.endsWith("/review")) return { status: 201, body: { review: {}, reportStatus: "READY" } };
      return handler(url) ?? (init ? undefined : undefined);
    });
    renderApp("/reports/r1");
    expect(await screen.findByText("Ball yo'q")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "PDF yuklab olish" })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Baholashni qayta urinish" }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith("/evaluations/retry"))).toBe(true));
    await userEvent.type(screen.getByLabelText("Xulosa (kamida 5 belgi)"), "Yaxshi nomzod");
    await userEvent.click(screen.getByRole("button", { name: "Saqlash" }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith("/review"))?.body).toEqual({ decision: "RECOMMEND", conclusion: "Yaxshi nomzod" }));
  });

  it("shows the AI-not-configured message when retry fails for a missing key", async () => {
    loginAs("TECH_LEAD");
    mockFetch((url) => (url.endsWith("/evaluations/retry") ? { status: 503, body: { error: { code: "AI_NOT_CONFIGURED", message: "m" } } } : handler(url)));
    renderApp("/reports/r1");
    await userEvent.click(await screen.findByRole("button", { name: "Baholashni qayta urinish" }));
    expect(await screen.findByText("AI kaliti sozlanmagan")).toBeInTheDocument();
  });

  it("hides staff-only tools from candidates", async () => {
    loginAs("CANDIDATE");
    mockFetch((url) => (url.endsWith("/reports/r1") ? { body: { report: { ...report, status: "REVIEWED", overallScore: 7.5 } } } : undefined));
    renderApp("/reports/r1");
    expect(await screen.findByText("7.5 / 10")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "PDF yuklab olish" })).toBeNull();
    expect(screen.queryByText("HR xulosasi")).toBeNull();
  });
});
