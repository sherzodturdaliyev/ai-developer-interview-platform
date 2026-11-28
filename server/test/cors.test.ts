import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { corsAllowlist } from "../src/app.js";

const app = express();
app.use(corsAllowlist(["https://ok.example"]));
app.get("/x", (_req, res) => res.json({ ok: true }));

describe("CORS allowlist", () => {
  it("allows a listed origin and answers preflight", async () => {
    const res = await request(app).options("/x").set("Origin", "https://ok.example");
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe("https://ok.example");
  });
  it("sends no CORS headers for other origins", async () => {
    const res = await request(app).get("/x").set("Origin", "https://evil.example");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
