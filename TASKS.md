# Tasks

Statuses: Planned, In progress, Implemented, Verified. "Verified" requires passing automated tests as evidence.

| Area | Item | Status | Evidence |
| --- | --- | --- | --- |
| Foundation | npm workspaces monorepo, TypeScript, Vitest | Verified | `npm run typecheck`, `npm test`, `npm run build` |
| Foundation | Env validation with Zod | Verified | `server/test/env.test.ts` |
| Foundation | Prisma schema for all entities and initial migration | Verified | Migration applied on a fresh database by test global setup |
| Foundation | Local embedded PostgreSQL script | Implemented | `scripts/dev-db.mjs`, run manually (not as root) |
| Foundation | Tests on PGlite (WebAssembly Postgres) with `prisma migrate deploy` | Verified | `server/test/global-setup.ts` |
| Auth | Register (candidate), login, refresh, logout, me, bcrypt, JWT | Verified | `server/test/auth.test.ts` |
| Auth | RBAC for four roles | Verified | `server/test/rbac.test.ts` |
| Auth | Company scoping on users, memberships, audit logs | Verified | `server/test/rbac.test.ts` |
| Security | helmet, rate limiting, error handler | Verified | `server/test/auth.test.ts` |
| Platform | `/api/v1/health` with DB check | Verified | `server/test/auth.test.ts` |
| Platform | Idempotent seed with fallback question bank | Verified | `server/test/seed.test.ts` |
| Audit | Audit log writes and listing | Verified | `server/test/auth.test.ts`, `server/test/rbac.test.ts` |
| HR | Vacancies, interview templates | Verified | `server/test/interview-flow.mocked.test.ts` |
| Interview | Text and code interview flow, adaptive difficulty, evaluation retry | Verified | Mocked AI: `server/test/interview-flow.mocked.test.ts` |
| AI | Gemini (gemini-3.5-flash) for questions, evaluation and narrative behind AIProviderManager. DeepSeek stays as an optional, unused evaluator | Verified | Mocked HTTP tests, plus live on Render 2026-11-28 with gemini-3.5-flash (questions, evaluation, narrative). The 2 live Vitest tests in `server/test/ai-providers.live.test.ts` were not run in the sandbox |
| Reports | Report, human review, PDF export, notifications, analytics, membership roles | Verified | `server/test/interview-flow.mocked.test.ts` |
| Frontend | React + Vite + Tailwind Uzbek UI: landing, login/register, candidate dashboard, interview room (text/code editor, timer, question counter, AI-unavailable state), staff dashboard, vacancies, candidates, interview config, reports with human review and PDF download, admin roles, audit log, analytics, notifications | Verified | Component tests in `web/src/test/app.test.tsx` (mocked fetch). `npm run build` succeeds |
| Frontend | Express serves `web/dist` with SPA fallback | Verified | Server started and `/`, `/reports/abc` and `/assets/*.js` fetched with curl |
| Frontend | 360px layout without horizontal scroll | Implemented | Built with responsive Tailwind classes. Not verified in a real browser (none available in the sandbox) |
| Deploy | Render config (`render.yaml`), free web service and free PostgreSQL only | Verified | Deployed on Render (free plan, free Postgres), service srv-dc5cl6sipgvc73bsbfag, 2026-11-28. Health ok, UI 200 |
| Deploy | Live end-to-end flow on Render: register, demo logins, vacancy, template, assign, start, Gemini questions, answers, complete, report READY, HR and Tech Lead review (REVIEWED), PDF export, candidate report 403, invalid token 401 | Verified | Manual API calls on Render, 2026-11-28. Old model gemini-2.5-flash returned 404 and the failure path gave 502 AI_UNAVAILABLE with null scores, no fabricated output |
| Deploy | Production smoke test: built server, migrate deploy, seed on start, health, register, login | Verified | Run locally against PGlite socket (NODE_ENV=production) |
| Deploy | `CORS_ORIGINS` allowlist, `SEED_ON_START` flag | Verified | `server/test/cors.test.ts`, `server/test/env.test.ts` |
| Voice | Gemini text to speech and speech to text endpoints, browser fallback signalled by clear errors | Implemented | Backend with mocked Gemini: `server/test/recording-proctoring.mocked.test.ts`. Not run live. Browser UI planned |
| Camera | Informed consent required before start (server enforced) | Implemented | `server/test/recording-proctoring.mocked.test.ts`. Browser camera UI planned |
| Recording | Video chunk storage (Postgres or S3-compatible), stream with Range, retention purge | Implemented | Mocked tests with PGlite and a fake S3 client. Browser recorder planned. Not run against real R2 |
| Proctoring | AI frame checks (extra person, phone, absent), client events, reviewer dismiss or confirm, report section. Advisory only | Implemented | Mocked Gemini tests. Not run live. Browser capture planned |
| Voice, camera UI | Candidate room with consent, camera, recording, voice | Planned | Next feature (web). Needs a real browser with camera and microphone to verify |
| Voice, camera | Gemini Live, Deepgram, ElevenLabs | Not used | Gemini Live intentionally skipped (token complexity, free quota). Deepgram and ElevenLabs are not free
| Data retention | Per-company `dataRetentionDays` stored | Implemented | Column exists, no purge job yet |
| Review fixes | Prompt fence escape closed, narrative reset on rebuild, placeholder JWT secrets rejected in production, Retry-After honored, late answers rejected (409), double submit gives 409, bank only without AI key, missing report recreated on staff retry | Verified | `server/test/interview-flow.mocked.test.ts` (review fixes), `server/test/env.test.ts`, `server/test/ai-http.test.ts` |
| Review | Not fixed: open self-registration, tokens in `localStorage`, `embedded-postgres` installed on the Render build (needs a lockfile change that requires network), reviewed report keeps `REVIEWED` after rebuild, `prisma migrate diff` drift check | Planned | Documented in README as trade-offs |
