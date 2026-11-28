# AI Developer Interview

SaaS platform for IT companies: adaptive technical interviews with AI-assisted evaluation and human review. AI scores are advisory only. The platform makes no automatic hiring decision. Candidate code is never executed.

Status: foundation only (monorepo, database schema, auth, RBAC, seed). See [TASKS.md](TASKS.md) for what is implemented and what is planned.

## Stack

Node.js, Express, TypeScript, PostgreSQL, Prisma, Zod, Vitest. The React + Vite frontend is not built yet (`web/` holds a placeholder build step).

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
| `npm run build` | Generate Prisma client, compile the server, build `web/` |
| `npm start` | Apply migrations, then run `server/dist/index.js` |
| `npm run typecheck` | Type-check server and web |
| `npm test` | Run server tests (Vitest + supertest, real PostgreSQL) |
| `npm run db:dev` | Start the local embedded PostgreSQL |
| `npm run db:generate` | Generate the Prisma client |
| `npm run db:migrate` | `prisma migrate deploy` |
| `npm run db:seed` | Idempotent seed |

## Environment

See `.env.example`. Required: `DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (at least 32 characters each). The server validates the environment at startup and prints every problem. AI keys (`GEMINI_API_KEY`, `DEEPSEEK_API_KEY`) are optional for now because AI features are not implemented yet. Never commit real secrets.

## Tests

`npm test` needs a PostgreSQL server. Either:

- run as a non-root user and it starts a throwaway embedded PostgreSQL on port 5434, or
- set `TEST_DATABASE_URL` to a server, for example `postgresql://postgres:postgres@localhost:5433/interview_test?schema=public`. The database name must end in `_test`. It is dropped and recreated on every run.

No test calls a live AI provider.

## API (so far)

All routes are under `/api/v1`. Errors use `{ "error": { "code", "message" } }`.

- `GET /health` returns `{ status, db }` after a database check.
- `POST /auth/register` (candidate only), `/auth/login`, `/auth/refresh`, `/auth/logout`, `GET /auth/me`
- `GET /users`, `GET /users/:id`, `POST /users` (admin), `PATCH /users/:id/role` (admin)
- `GET /companies/me`, `GET /memberships`, `GET /audit-logs`

Roles: `CANDIDATE`, `HR_MANAGER`, `TECH_LEAD`, `ADMIN`. All data is scoped to the caller's company. Auth responses carry a short-lived access token and a refresh token. Logout invalidates every refresh token of that user.

## Demo accounts (demo only)

`npm run db:seed` creates company `demo-company` and one user per role (`admin@demo.example`, `hr@demo.example`, `techlead@demo.example`, `candidate@demo.example`). Default demo passwords are public and for local use only. Override them with `DEMO_ADMIN_PASSWORD`, `DEMO_HR_PASSWORD`, `DEMO_TECH_PASSWORD`, `DEMO_CANDIDATE_PASSWORD`. When `NODE_ENV=production`, a demo user is only created if its password variable is set.

## Database

Schema in `prisma/schema.prisma`, migrations in `prisma/migrations`. It already covers all planned entities (vacancies, interviews, questions, answers, evaluations, reports, human reviews, notifications, audit log). Only auth, users, companies and audit have API routes so far.
