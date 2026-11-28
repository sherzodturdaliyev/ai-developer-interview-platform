import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
let stop: (() => Promise<void>) | undefined;

// Uses TEST_DATABASE_URL when set (database name must end in _test). Otherwise starts a
// throwaway embedded PostgreSQL (cannot run as root). The test database is recreated each run.
export default async function setup() {
  let url = process.env.TEST_DATABASE_URL;
  if (!url) {
    // Default: PGlite (PostgreSQL compiled to WebAssembly). Works as root, needs no separate user or daemon.
    const { PGlite } = await import("@electric-sql/pglite");
    const { PGLiteSocketServer } = await import("@electric-sql/pglite-socket");
    const pglite = await PGlite.create();
    const port = 5435;
    const server = new PGLiteSocketServer({ db: pglite, port, host: "127.0.0.1", maxConnections: 20 });
    await server.start();
    stop = async () => {
      await server.stop();
      await pglite.close();
    };
    url = `postgresql://postgres:postgres@127.0.0.1:${port}/postgres?schema=public&connection_limit=1&pgbouncer=true`;
    // pgbouncer=true avoids prepared statements, which PGlite's single-session socket handles poorly.
    // Async on purpose: the in-process socket server must keep serving while prisma connects.
    await execFileAsync("npx", ["prisma", "migrate", "deploy"], { cwd: root, env: { ...process.env, DATABASE_URL: url.replace("&pgbouncer=true", "") } });
    process.env.TEST_DATABASE_URL = url;
    return async () => {
      await stop?.();
    };
  }

  const parsed = new URL(url);
  const dbName = parsed.pathname.slice(1);
  if (!/_test$/.test(dbName)) throw new Error(`Refusing to reset database "${dbName}": name must end with _test`);

  const admin = new pg.Client({ connectionString: url.replace(`/${dbName}`, "/postgres") });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${dbName}"`);
  await admin.end();

  execFileSync("npx", ["prisma", "migrate", "deploy"], { cwd: root, env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
  process.env.TEST_DATABASE_URL = url;

  return async () => {
    await stop?.();
  };
}
