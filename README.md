# AI Developer Interview

SaaS platform for IT companies: adaptive technical interviews with AI-assisted evaluation and human review. AI scores are advisory only. The platform makes no automatic hiring decision. Candidate code is never executed.

Status: backend, Uzbek UI (including the camera, recording and voice room) and Render deployment config are implemented. The service is deployed on Render (free plan) and the main flow was verified live with Gemini (`gemini-3.5-flash`) on 2026-11-28. See [TASKS.md](TASKS.md) for what is implemented and what is planned.

## Voice, camera and proctoring (owner decision)

The owner decided that interviews are spoken conversations with the AI, with the candidate in front of a camera. The scope is:

- Voice conversation is required. The method is free to choose: Gemini text to speech (`GEMINI_TTS_MODEL`, default `gemini-3.8-flash-tts`) speaks the question, Gemini speech to text (`GEMINI_MODEL`) transcribes the answer, and the browser speech APIs or typing are the fallback when Gemini fails. Gemini Live is intentionally not used: it needs ephemeral browser tokens and a streaming session per candidate, which adds complexity and uses up the free quota quickly. `GEMINI_API_KEY` is never sent to browsers.
- The camera is mandatory and needs informed consent before the interview can start. Without consent `POST /interviews/:id/start` returns `CONSENT_REQUIRED`. The consent text and its SHA-256 hash are stored with the time, IP and user agent.
- The video is recorded and stored for human review.
- AI proctoring checks single camera frames for three facts only: another person in view, a phone in view, the candidate absent. Other events come from the browser: camera blocked, camera lost, tab hidden.

Constraints that stay in force: AI output is advisory. Proctoring flags are evidence for human reviewers. They never change scores, the recommendation or the interview status, and never reject anyone automatically. There is no face recognition or identity matching and no emotion, personality, gaze, appearance or accent scoring. Only free services are used. Frames are sent to Gemini for analysis and are not stored by this app (Google's own handling of free-tier requests is outside our control, see the data note under Deployment). Only a small JPEG of a flagged frame is kept as evidence. If the AI is not configured or fails, the server says proctoring is unavailable (and records one `PROCTORING_UNAVAILABLE` note) and never invents results. Reports show the flags in a section labeled "AI belgilari, inson tekshiruvi kerak".

Storage: Render free has an ephemeral file system and a 1 GB Postgres, so video chunks go to S3-compatible storage (for example Cloudflare R2 free tier) when `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` are all set (`S3_REGION`, `S3_FORCE_PATH_STYLE` optional). Otherwise chunks are stored in Postgres (`bytea`) with limits: `RECORDING_MAX_MB` (default 40 per interview), `RECORDING_VIDEO_BITRATE` (hint for the browser recorder, default 400000), `RECORDING_RETENTION_DAYS` (default 14). Deleting an interview, candidate or company removes the chunk rows but not S3 objects. Only the purge job deletes objects, so for S3 either let the retention purge run before deleting data or add a bucket lifecycle rule (expire objects after `RECORDING_RETENTION_DAYS`). A failed object delete during purge is logged and skipped, and retried on the next run. Expired recordings are purged at startup and every `RECORDING_PURGE_INTERVAL_MIN` minutes. `GET /recordings/config` shows the active backend and limits. Proctoring is tuned by `PROCTORING_MODEL` (defaults to `GEMINI_MODEL`), `PROCTORING_MAX_FRAMES` (default 60 per interview), `PROCTORING_MIN_INTERVAL_SEC` (default 15) and `PROCTORING_MIN_CONFIDENCE` (default 0.7). Frame counters live in server memory, so they restart with the process.

### Browser side (candidate room and reviewer view)

- Before the interview starts, the candidate sees the consent text from `GET /recordings/config`, the retention period, who sees the video and the right to stop and contact HR. The Start button stays disabled until the checkbox is ticked and the browser has granted camera and microphone. Consent is posted, then `/start` is called. If the camera is denied or the browser has no camera or `MediaRecorder` support, a blocking message with instructions is shown. The camera gate is enforced in the browser only. The server requires consent but does not require that a recording or any frame ever arrives, so a candidate who calls the API directly can skip camera, recording and proctoring. A report with no flags therefore means "no flags raised", not "every frame was checked". Staff can see the recording status on the report page.
- During the interview the camera is recorded with `MediaRecorder` (VP9, then VP8, then plain WebM, then MP4 for Safari, chosen with `isTypeSupported`) in 5 second chunks, uploaded one at a time with retry. A REC indicator and the upload status are visible. When the size limit is near, recording stops gracefully and the interview continues. If the camera track ends, a `CAMERA_LOST` event is sent and the questions are hidden until the camera is back. Hiding the tab sends `TAB_HIDDEN`. When the camera is reconnected, the new recorder continues the chunk sequence from the server's `nextSeq`, and the server reopens a finished recording while the interview is in progress (a `FINISHED` recording is only closed for good once the interview is completed). Client-reported events are candidate-supplied and can be omitted by a modified client.
- Every 15 seconds (or `PROCTORING_MIN_INTERVAL_SEC` if larger) one frame (max 640 px wide, JPEG quality 0.6) is sent for AI checking. The candidate only sees "Kamera tekshiruvi faol" or "Tekshiruv mavjud emas". Proctoring failures never block answering.
- Each question is spoken: server text to speech first, then the browser `speechSynthesis` (uz, ru or en voice if present), otherwise a text-only notice. The candidate answers by voice with a separate audio-only recorder per answer. The server transcribes it and the text goes into the answer box, where the candidate edits it before sending. If server transcription fails and the browser has the Web Speech API (Chrome, Edge, Safari; not Firefox), a live browser dictation button is offered. Typing always works. A page reload during the interview restarts the recorder with a new container header, so the video may then need a player that tolerates concatenated WebM files.
- Reviewers (HR, tech lead, admin) see "Video yozuv va AI belgilari" on the report page: the recording (loaded with the auth token as a blob, so the whole file is downloaded to the browser first), the flag list with type, time, confidence, snapshot thumbnail, a button that seeks the video, and Dismiss or Confirm buttons. The banner reads "AI belgilari tavsiya xarakterida, qaror insonda." Candidates never see flags.

### Owner configuration (Render)

Set these environment variables on the Render service. Nothing is required except the existing `GEMINI_API_KEY`; the rest have defaults.

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Existing key, used for questions, evaluation, speech to text, text to speech and proctoring |
| `GEMINI_TTS_MODEL` | Optional, default `gemini-3.8-flash-tts` (Interactions API). Older preview TTS models use `generateContent` with `speechConfig` |
| `GEMINI_TTS_FALLBACK_MODELS` | Optional, comma separated, default `gemini-3.8-flash-lite-tts,gemini-2.5-flash-preview-tts` |
| `GEMINI_FALLBACK_MODELS` | Optional, comma separated, default `gemini-flash-latest,gemini-3.1-flash-lite`. Empty disables fallback |
| `PROCTORING_MODEL` | Optional vision model, defaults to `GEMINI_MODEL` |
| `PROCTORING_MAX_FRAMES` | Frames analyzed per interview (default 60), protects the free Gemini quota |
| `RECORDING_MAX_MB` | Max recording size per interview (default 40) |
| `RECORDING_RETENTION_DAYS` | Days before recordings are purged (default 14) |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION` | Cloudflare R2 (or other S3-compatible) storage. Set all four of the first ones to leave Postgres storage |

Honest limits: without S3 the video is stored in the free 1 GB Postgres, shared with everything else. Render free has an ephemeral disk, so the disk is not used. The default 400 kbps bitrate gives roughly 3 MB per minute, so the default 40 MB cap is reached after about 13 minutes of a 30 minute interview and recording then stops (raise `RECORDING_MAX_MB` with R2). The reviewer player downloads the whole file, and the server reads the whole recording into memory to serve it, which matters on Render's 512 MB. The free Gemini quota limits how many interviews can be proctored: one frame per 15 seconds is roughly 120 requests per 30 minute interview before `PROCTORING_MAX_FRAMES` cuts it off at 60. Browsers only allow the camera on HTTPS or localhost. Render serves HTTPS.

### Verification status

Verified by automated tests (mocked fetch, fake `MediaRecorder` and camera, PGlite): consent and camera gate, recording reopen and seq continuation after a camera reconnect, chunk DB errors not reported as duplicates, purge continuing after one failure, camera denied block, voice fallback notice, transcript in an editable textarea, proctoring failure not blocking answers, reviewer flag list and dismiss call, and the backend in `server/test/recording-proctoring.mocked.test.ts`.

Not verified: a real browser, a real camera and microphone, live Gemini audio, text to speech and vision, R2 upload, Render memory and bandwidth, Safari and Firefox behavior, and the 360px layout of the new screens.

Manual checklist for the owner on the deployed site (HTTPS):

1. Open an assigned interview in Chrome. Start must stay disabled until you tick consent and allow the camera.
2. Block the camera in the browser and reload. The block message must appear and Start must stay disabled.
3. Start the interview. Check the REC indicator, and that questions are spoken (server voice or browser voice).
4. Answer with the microphone. The transcript must appear in the box and be editable.
5. Hold a phone in view or bring a second person into view for a minute. Check for flags later.
6. Complete the interview. As HR open the report, load the video, seek from a flag, dismiss and confirm flags.
7. Repeat once in Safari and once in Firefox and note which fallbacks show.
8. Watch Render memory while a reviewer loads a long video.

## Stack

Node.js, Express, TypeScript, PostgreSQL, Prisma, Zod, Vitest. Frontend: React, Vite, TypeScript and Tailwind in `web/`, UI in Uzbek (Latin). The server serves the built `web/dist` with an SPA fallback, so one process serves both the API and the UI at `/`.

## Requirements

Node.js 20 or newer (developed on 22), npm.

## Setup

```bash
npm install
cp .env.example .env        # then edit values
npm run db:dev              # local embedded PostgreSQL on localhost:5433 (keep running)
npm run db:migrate          # in another terminal: apply migrations
npm run db:seed             # demo company, demo users, fallback question bank
npm run dev                 # API on PORT (default 3000)
```

`npm run db:dev` uses the `embedded-postgres` package, so no Docker or system PostgreSQL is needed. It cannot run as the root user. Any other PostgreSQL 14+ works too: set `DATABASE_URL`. Prisma loads `.env` from the repository root automatically.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the API with file watching (loads `.env` if present) |
| `npm run dev -w web` | Vite dev server for the UI, proxies `/api` to `localhost:3000` |
| `npm run build` | Generate Prisma client, compile the server, build `web/` |
| `npm start` | Apply migrations, then run `server/dist/index.js` |
| `npm run typecheck` | Type-check server and web |
| `npm test` | Run server tests (Vitest + supertest on PGlite) and then web component tests (Vitest + Testing Library) |
| `npm run db:dev` | Start the local embedded PostgreSQL |
| `npm run db:generate` | Generate the Prisma client |
| `npm run db:migrate` | `prisma migrate deploy` |
| `npm run db:seed` | Idempotent seed |

## Environment

See `.env.example`. Required: `DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (at least 32 characters each). The server validates the environment at startup and prints every problem. The project uses free services only. The one AI key needed is `GEMINI_API_KEY` (model `gemini-3.5-flash`, set by `GEMINI_MODEL`). It is optional at startup. Without it, AI endpoints return a clear `AI_NOT_CONFIGURED` error and no AI output is invented. `AI_TIMEOUT_MS`, `AI_MAX_RETRIES`, `AI_RETRY_DELAY_MS` tune provider calls. DeepSeek is paid and not used. Its provider code stays as an option: set `AI_EVALUATION_PROVIDER=deepseek` and `DEEPSEEK_API_KEY` to use it. Both `AI_INTERVIEW_PROVIDER` and `AI_EVALUATION_PROVIDER` default to `gemini`. Never commit real secrets.

Also: `CORS_ORIGINS` (comma-separated allowlist, empty by default because the UI is served from the same origin) and `SEED_ON_START` (`true` runs the idempotent seed at start, default `false`).

## Tests

`npm test` needs no installed database by default. It starts PGlite (PostgreSQL compiled to WebAssembly, served over a local socket on port 5435), applies `prisma/migrations` with `prisma migrate deploy` and runs the tests. This works as root. To use a real server instead, set `TEST_DATABASE_URL`, for example `postgresql://postgres:postgres@localhost:5433/interview_test?schema=public`. The database name must end in `_test`. It is dropped and recreated on every run.

Tests named `*.mocked.test.ts` replace the Gemini HTTP calls (and the optional DeepSeek ones) with a mock (`server/test/ai-mock.ts`). `*.live.test.ts` call the real Gemini API and are skipped unless `GEMINI_API_KEY` is set. The two live Vitest tests in `server/test/ai-providers.live.test.ts` have not been run in the sandbox. A manual live run against the Render deployment is described under Deployment.

## API

All routes are under `/api/v1`. Errors use `{ "error": { "code", "message" } }`.

- `GET /health` returns `{ status, db }` after a database check.
- `POST /auth/register` (candidate only), `/auth/login`, `/auth/refresh`, `/auth/logout`, `GET /auth/me`
- `GET /users`, `GET /users/:id`, `POST /users` (admin), `PATCH /users/:id/role` (admin)
- `GET /companies/me`, `GET /memberships`, `PATCH|DELETE /memberships/:id` (admin), `GET /audit-logs`
- `/vacancies`, `/interview-templates`: CRUD (HR and admin write, tech lead can read vacancies and edit templates)
- `POST /interviews` (assign), `GET /interviews`, `GET /interviews/:id`, candidate only: `POST /interviews/:id/start`, `/questions/next`, `/answers`, `/complete`; `GET /interviews/:id/report`
- Candidate only: `POST /interviews/:id/consent`, `POST /interviews/:id/recording/chunks?seq=` (raw `video/webm` body), `POST /interviews/:id/recording/finish`, `POST /interviews/:id/proctoring/frame?offsetSec=` (raw `image/jpeg`), `POST /interviews/:id/proctoring/events`, `POST /interviews/:id/voice/transcribe` (raw audio body), `POST /interviews/:id/voice/speak` (`{ interviewQuestionId }`, returns WAV)
- `GET /recordings/config`; `GET /interviews/:id/recording` and `/recording/stream` (Range supported; the candidate or company staff); staff: `GET /interviews/:id/proctoring/events`, `GET /proctoring/events/:id/snapshot`, `PATCH /proctoring/events/:id` (`DISMISSED`, `CONFIRMED`, `OPEN`, audited)
- `POST /interviews/:id/evaluations/retry`, `POST /evaluations/:id/retry` (staff)
- `GET /reports`, `GET /reports/:id`, `GET /reports/:id/export` (PDF), `POST /reports/:id/review` (HR, tech lead)
- `GET /notifications`, `POST /notifications/:id/read`, `POST /notifications/read-all`, `GET /analytics`

Gemini generates questions, evaluates answers against the rubric and writes the report narrative (DeepSeek can evaluate instead only if configured as above). Answers are stored before any AI call. If evaluation fails or a key is missing the evaluation stays `PENDING` or `FAILED` with no score, and staff can retry. `POST /interviews/:id/questions/next?source=bank` uses the fixed fallback bank only while no Gemini key is configured (otherwise 409), and the question is marked `source: "BANK"` (not AI). Answers submitted after the interview time limit are rejected with 409. A report rebuild never keeps an old narrative: if a new one cannot be written, the narrative is empty. Staff retry also creates a report that is missing from a completed interview. Candidate code is never executed. A candidate sees their own report only after both HR and tech lead have reviewed it.

Roles: `CANDIDATE`, `HR_MANAGER`, `TECH_LEAD`, `ADMIN`. All data is scoped to the caller's company. Auth responses carry a short-lived access token and a refresh token. Logout invalidates every refresh token of that user.

## Demo accounts (demo only)

`npm run db:seed` creates company `demo-company` and one user per role (`admin@demo.example`, `hr@demo.example`, `techlead@demo.example`, `candidate@demo.example`). Default demo passwords are public and for local use only. Override them with `DEMO_ADMIN_PASSWORD`, `DEMO_HR_PASSWORD`, `DEMO_TECH_PASSWORD`, `DEMO_CANDIDATE_PASSWORD`. When `NODE_ENV=production`, a demo user is only created if its password variable is set.

## Deployment (Render, free tier only)

`render.yaml` is a Blueprint with one free web service and one free PostgreSQL database. No paid plan is used.

1. Push the repository to GitHub and in Render choose New, Blueprint, then select the repository.
2. When asked, enter `GEMINI_API_KEY` (the only required secret). `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` are generated by Render. `DATABASE_URL` comes from the free database.
3. Build: `npm ci --include=dev && npm run build` (Prisma client, server, web). Start: `npm start`, which runs `prisma migrate deploy` and then `node server/dist/index.js`. The free plan has no pre-deploy command, so migrations run at start. `prisma` is a regular dependency so the CLI exists at runtime.
4. Health check: `/api/v1/health`. The server serves the built UI and the API on one origin, so no CORS setup is needed.
5. Demo data (optional): set `DEMO_ADMIN_PASSWORD`, `DEMO_HR_PASSWORD`, `DEMO_TECH_PASSWORD`, `DEMO_CANDIDATE_PASSWORD` and `SEED_ON_START=true`, then redeploy. In production only users with a password variable set are created. Alternatively run `node server/dist/seed.js` from the Render shell with the same variables. The seed is idempotent. Set `SEED_ON_START` back to `false` afterwards if you prefer.
6. Redeploy: push to the connected branch (auto deploy) or use Manual Deploy in the dashboard. Pending migrations apply at the next start.

Data and quota notes (Gemini free tier): candidate answers and code are sent to Gemini for questions, evaluation and the report narrative. Camera frames (about every 15 s), recorded voice answers and question text for speech are sent to Gemini too, and the Web Speech dictation fallback may send audio to the browser vendor. The consent text (version `2026-11-v2`) names these. The current free-tier terms were not checked in this sandbox, so review them before using real candidate video. The free tier terms may allow Google to use submitted content to improve its products, so tell candidates before use and review the current terms. Free quotas are per minute and per day. On HTTP 429 the server retries with backoff and honors `Retry-After` (capped at 5 seconds). If quota is still exhausted the evaluation becomes `FAILED` with no score and staff retry it later. In production the server refuses `change-me...` JWT secrets, and the two secrets must differ. Self-registration with a company slug is intentional for this version (no invite codes). Tokens are kept in `localStorage`. Both are known trade-offs.

Free tier notes: the web service sleeps after inactivity and the first request is slow. The free PostgreSQL database has a limited lifetime on Render, so check current limits before relying on it.

Production smoke test (local, PGlite): `prisma migrate deploy`, seed on start, built server, `/api/v1/health` returned `ok`, candidate registration and demo login worked.

Live verification on Render (free plan, free PostgreSQL, `GEMINI_MODEL=gemini-3.5-flash`, 2026-11-28, manual API calls): `/api/v1/health` returned `{"status":"ok","db":"ok"}`; UI index 200; candidate registration 201; HR, Tech Lead and Candidate demo logins 200; HR GET analytics, vacancies, interview templates and audit logs 200; invalid token 401. Full flow: vacancy 201, template 201 (DATABASE and ALGORITHMS sections), assignment 201, start 200, Gemini generated Uzbek questions, answers 201 with `evaluationStatus` `REQUIRES_REVIEW`, complete 200, report `READY` with provider `gemini`, model `gemini-3.5-flash`, section scores and narrative. Candidate GET report returned 403. HR review 201 and Tech Lead review 201 moved the report to `REVIEWED`. PDF export 200 `application/pdf`.

Model notes: Google returned 404 for `gemini-2.5-flash` ("no longer available to new users"), so the default changed to `gemini-3.5-flash`. With the old model the next-question call returned 502 `AI_UNAVAILABLE` with an Uzbek message and the report had null scores and no invented AI output, which confirms the failure path live. `gemini-3.8-flash` and `gemini-3.7-flash` returned 503 (high demand). `gemini-flash-latest` and `gemini-3.1-flash-lite` returned 200 with JSON mode. Not verified: the 360px layout in a real browser.

## Database

Schema in `prisma/schema.prisma`, migrations in `prisma/migrations`. It already covers all planned entities (vacancies, interviews, questions, answers, evaluations, reports, human reviews, notifications, audit log).

## AI diagnostics and model fallback

Every failed Gemini or DeepSeek attempt is written to the server log as one JSON line on stderr: `{"level":"warn","event":"ai_call_failed","provider","operation","model","httpStatus","errorStatus","message","attempt","latencyMs"}`. `errorStatus` is Google's error status (for example `RESOURCE_EXHAUSTED`, `NOT_FOUND`, `UNAVAILABLE`, `INVALID_ARGUMENT`) and `message` is Google's message cut to 200 characters with anything that looks like an API key removed. The API key, request bodies, prompts, candidate answers, audio and images are never logged. Search Render logs for `ai_call_failed`.

Model fallback: text, evaluation, report, vision and transcription calls try `GEMINI_MODEL` (vision: `PROCTORING_MODEL`), then each model in `GEMINI_FALLBACK_MODELS`. TTS tries `GEMINI_TTS_MODEL`, then `GEMINI_TTS_FALLBACK_MODELS`. The next model is tried only after a 404, 429, 5xx, network error or timeout (after the usual bounded retries; with fallback models configured, a timeout is not retried on the same model). A 400, 401 or 403, or invalid output, is not retried on another model. The stored `model` of an evaluation or report is the model that actually answered. When all models fail the API still returns `AI_UNAVAILABLE` and nothing is invented. Worst case latency is about `AI_TIMEOUT_MS` times the number of models, so keep `AI_TIMEOUT_MS` below the platform request limit divided by that.

Live check: `GEMINI_API_KEY=... npm run ai:check` (or with `.env`) makes one minimal call per configured model for text JSON, vision (1x1 PNG), transcription (one second of silence) and TTS, with no retries, and prints `OK` or `FAIL` with HTTP status, Google error status, latency and a short message. It prints no key or model output. It uses free quota, and exits 1 when any call fails. On Render, open the service Shell and run `npm run ai:check`.

TTS request format (checked against the Gemini docs on 2026-11-28): `gemini-3.8-*` TTS models use `POST /v1beta/interactions` with `input` (`user_input` text), `response_format` `{type:"audio",mime_type:"audio/wav"}` and `generation_config.speech_config` `[{voice:"Kore"}]`, and return base64 audio in `steps[].content[]`. Earlier previews (`gemini-3.1-flash-tts-preview`, `gemini-2.5-*-tts`) use `generateContent` with `responseModalities: ["AUDIO"]` and `speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName`, returning raw PCM that the server wraps as WAV. Audio sent for transcription has codec parameters removed (`audio/webm;codecs=opus` becomes `audio/webm`) and `audio/mp4` is sent as `audio/m4a`. WebM is not in Google's documented audio format list, so transcription of browser recordings is unverified live. If it is rejected, the client falls back to browser speech or typing.
