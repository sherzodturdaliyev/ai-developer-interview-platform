# AI Developer Interview

SaaS platform for IT companies: adaptive technical interviews with AI-assisted evaluation and human review. AI scores are advisory only. The platform makes no automatic hiring decision. Candidate code is never executed.

Status: backend, Uzbek UI and Render deployment config are implemented. The service is deployed on Render (free plan) and the main flow was verified live with Gemini (`gemini-3.5-flash`) on 2026-11-28. See [TASKS.md](TASKS.md) for what is implemented and what is planned.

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

Data and quota notes (Gemini free tier): candidate answers and code are sent to Gemini for questions, evaluation and the report narrative. The free tier terms may allow Google to use submitted content to improve its products, so tell candidates before use and review the current terms. Free quotas are per minute and per day. On HTTP 429 the server retries with backoff and honors `Retry-After` (capped at 5 seconds). If quota is still exhausted the evaluation becomes `FAILED` with no score and staff retry it later. In production the server refuses `change-me...` JWT secrets, and the two secrets must differ. Self-registration with a company slug is intentional for this version (no invite codes). Tokens are kept in `localStorage`. Both are known trade-offs.

Free tier notes: the web service sleeps after inactivity and the first request is slow. The free PostgreSQL database has a limited lifetime on Render, so check current limits before relying on it.

Production smoke test (local, PGlite): `prisma migrate deploy`, seed on start, built server, `/api/v1/health` returned `ok`, candidate registration and demo login worked.

Live verification on Render (free plan, free PostgreSQL, `GEMINI_MODEL=gemini-3.5-flash`, 2026-11-28, manual API calls): `/api/v1/health` returned `{"status":"ok","db":"ok"}`; UI index 200; candidate registration 201; HR, Tech Lead and Candidate demo logins 200; HR GET analytics, vacancies, interview templates and audit logs 200; invalid token 401. Full flow: vacancy 201, template 201 (DATABASE and ALGORITHMS sections), assignment 201, start 200, Gemini generated Uzbek questions, answers 201 with `evaluationStatus` `REQUIRES_REVIEW`, complete 200, report `READY` with provider `gemini`, model `gemini-3.5-flash`, section scores and narrative. Candidate GET report returned 403. HR review 201 and Tech Lead review 201 moved the report to `REVIEWED`. PDF export 200 `application/pdf`.

Model notes: Google returned 404 for `gemini-2.5-flash` ("no longer available to new users"), so the default changed to `gemini-3.5-flash`. With the old model the next-question call returned 502 `AI_UNAVAILABLE` with an Uzbek message and the report had null scores and no invented AI output, which confirms the failure path live. `gemini-3.8-flash` and `gemini-3.7-flash` returned 503 (high demand). `gemini-flash-latest` and `gemini-3.1-flash-lite` returned 200 with JSON mode. Not verified: the 360px layout in a real browser.

## Database

Schema in `prisma/schema.prisma`, migrations in `prisma/migrations`. It already covers all planned entities (vacancies, interviews, questions, answers, evaluations, reports, human reviews, notifications, audit log).
