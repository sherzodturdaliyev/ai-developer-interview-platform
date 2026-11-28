import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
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
    const { default: EmbeddedPostgres } = await import("embedded-postgres");
    const dir = mkdtempSync(path.join(tmpdir(), "interview-pg-"));
    const port = 5434;
    const embedded = new EmbeddedPostgres({ databaseDir: dir, user: "postgres", password: "postgres", port, persistent: false, onLog: () => {}, onError: () => {} });
    await embedded.initialise();
    await embedded.start();
    stop = async () => {
      await embedded.stop();
      rmSync(dir, { recursive: true, force: true });
    };
    url = `postgresql://postgres:postgres@localhost:${port}/interview_test?schema=public`;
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
