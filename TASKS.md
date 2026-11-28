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
| Voice | Gemini text to speech and speech to text endpoints, browser fallback signalled by clear errors | Implemented | Backend with mocked Gemini: `server/test/recording-proctoring.mocked.test.ts`. Not run live. Browser UI implemented, see below |
| Camera | Informed consent (v2, names Gemini and browser speech processing) required before start (server enforced). The camera itself is required by the browser UI only, not by the server | Implemented | `server/test/recording-proctoring.mocked.test.ts`. API clients can bypass camera, recording and proctoring. Google free-tier data terms not checked |
| Recording | Video chunk storage (Postgres or S3-compatible), stream with Range, retention purge | Implemented | Mocked tests with PGlite and a fake S3 client. Browser recorder implemented, see below. Not run against real R2 |
| Proctoring | AI frame checks (extra person, phone, absent), client events, reviewer dismiss or confirm, report section. Advisory only | Implemented | Mocked Gemini tests. Not run live. Browser frame capture implemented, see below |
| Camera UI | Pre-start consent screen (Uzbek), checkbox plus camera and microphone permission gate, live preview, blocking message when denied or unsupported, no bypass | Verified | `web/src/test/voice-camera.test.tsx` (fake camera, mocked fetch). Not run in a real browser |
| Recording UI | MediaRecorder with codec negotiation, 5 s chunks, sequential upload with retry, REC and upload status, size limit stop, CAMERA_LOST and TAB_HIDDEN events, finish on complete | Implemented | Reconnect sequence continuation is tested with a fake recorder (`voice-camera.test.tsx`). Codec choice, retry and limit stop are not covered. Not run with a real camera or R2 |
| Proctoring UI | Frame every 15 s (max 640 px, JPEG 0.6), honest status text, never blocks answering | Verified | `web/src/test/voice-camera.test.tsx` for the failure path with a stubbed frame capture. Real canvas capture not run |
| Voice UI | Spoken question (server TTS, then speechSynthesis, then text-only notice), voice answer with transcript in an editable textarea, Web Speech fallback | Verified | Fallback notice and transcript flow tested with mocks. Not run with real audio, Gemini TTS or speech to text. Web Speech live dictation not tested |
| Reviewer UI | Video player (auth blob), flag list with thumbnail, seek, Dismiss and Confirm, advisory banner | Verified | Flag list and dismiss call tested (`voice-camera.test.tsx`). Video playback, seek and thumbnails not tested |
| Docs | Owner configuration, limits, not-verified list and manual checklist | Implemented | README "Browser side" and "Verification status" |
| Voice, camera | Gemini Live, Deepgram, ElevenLabs | Not used | Gemini Live intentionally skipped (token complexity, free quota). Deepgram and ElevenLabs are not free
| AI diagnostics | Structured `ai_call_failed` warn log per failed attempt (provider, operation, model, HTTP and Google status, attempt, latency; no key, prompt, answer, audio or image), `GEMINI_FALLBACK_MODELS` and `GEMINI_TTS_FALLBACK_MODELS` chains on 404/429/5xx/timeout, used model recorded on evaluations and reports, `npm run ai:check` live diagnostic | Verified (mocked) | `server/test/ai-http.test.ts`, `server/test/env.test.ts`. Never run against live Gemini. Run `npm run ai:check` on Render to confirm |
| Voice | TTS request changed to the Interactions API for `gemini-3.8-*` TTS models (default `gemini-3.8-flash-tts`), generateContent kept for older previews. Audio MIME normalized for transcription | Implemented | Matches the docs read on 2026-11-28, mocked tests only. WebM transcription acceptance by Gemini is unverified |
| Data retention | Per-company `dataRetentionDays` stored | Implemented | Column exists, no purge job yet |
| Review fixes | Prompt fence escape closed, narrative reset on rebuild, placeholder JWT secrets rejected in production, Retry-After honored, late answers rejected (409), double submit gives 409, bank only without AI key, missing report recreated on staff retry | Verified | `server/test/interview-flow.mocked.test.ts` (review fixes), `server/test/env.test.ts`, `server/test/ai-http.test.ts` |
| Review | Not fixed: open self-registration, tokens in `localStorage`, `embedded-postgres` installed on the Render build (needs a lockfile change that requires network), reviewed report keeps `REVIEWED` after rebuild, `prisma migrate diff` drift check | Planned | Documented in README as trade-offs |
