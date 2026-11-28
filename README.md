# AI Developer Interview

SaaS platform for IT companies: adaptive technical interviews with AI-assisted evaluation and human review. AI scores are advisory only. The platform makes no automatic hiring decision. Candidate code is never executed.

Status: foundation only (monorepo, database schema, auth, RBAC, seed). See [TASKS.md](TASKS.md) for what is implemented and what is planned.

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

See `.env.example`. Required: `DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (at least 32 characters each). The server validates the environment at startup and prints every problem. The project uses free services only. The one AI key needed is `GEMINI_API_KEY` (model `gemini-2.5-flash`, set by `GEMINI_MODEL`). It is optional at startup. Without it, AI endpoints return a clear `AI_NOT_CONFIGURED` error and no AI output is invented. `AI_TIMEOUT_MS`, `AI_MAX_RETRIES`, `AI_RETRY_DELAY_MS` tune provider calls. DeepSeek is paid and not used. Its provider code stays as an option: set `AI_EVALUATION_PROVIDER=deepseek` and `DEEPSEEK_API_KEY` to use it. Both `AI_INTERVIEW_PROVIDER` and `AI_EVALUATION_PROVIDER` default to `gemini`. Never commit real secrets.

Hosting target is Render's free tier only (free web service and free PostgreSQL). There is no `render.yaml` yet.

## Tests

`npm test` needs no installed database by default. It starts PGlite (PostgreSQL compiled to WebAssembly, served over a local socket on port 5435), applies `prisma/migrations` with `prisma migrate deploy` and runs the tests. This works as root. To use a real server instead, set `TEST_DATABASE_URL`, for example `postgresql://postgres:postgres@localhost:5433/interview_test?schema=public`. The database name must end in `_test`. It is dropped and recreated on every run.

Tests named `*.mocked.test.ts` replace the Gemini HTTP calls (and the optional DeepSeek ones) with a mock (`server/test/ai-mock.ts`). `*.live.test.ts` call the real Gemini API and are skipped unless `GEMINI_API_KEY` is set. No live AI run has been performed so far.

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

Gemini generates questions, evaluates answers against the rubric and writes the report narrative (DeepSeek can evaluate instead only if configured as above). Answers are stored before any AI call. If evaluation fails or a key is missing the evaluation stays `PENDING` or `FAILED` with no score, and staff can retry. `POST /interviews/:id/questions/next?source=bank` uses the fixed fallback bank, and the question is marked `source: "BANK"` (not AI). Candidate code is never executed. A candidate sees their own report only after both HR and tech lead have reviewed it.

Roles: `CANDIDATE`, `HR_MANAGER`, `TECH_LEAD`, `ADMIN`. All data is scoped to the caller's company. Auth responses carry a short-lived access token and a refresh token. Logout invalidates every refresh token of that user.

## Demo accounts (demo only)

`npm run db:seed` creates company `demo-company` and one user per role (`admin@demo.example`, `hr@demo.example`, `techlead@demo.example`, `candidate@demo.example`). Default demo passwords are public and for local use only. Override them with `DEMO_ADMIN_PASSWORD`, `DEMO_HR_PASSWORD`, `DEMO_TECH_PASSWORD`, `DEMO_CANDIDATE_PASSWORD`. When `NODE_ENV=production`, a demo user is only created if its password variable is set.

## Database

Schema in `prisma/schema.prisma`, migrations in `prisma/migrations`. It already covers all planned entities (vacancies, interviews, questions, answers, evaluations, reports, human reviews, notifications, audit log).
