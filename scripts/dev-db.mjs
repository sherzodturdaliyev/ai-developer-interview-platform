// Starts a local embedded PostgreSQL for development (no Docker or system Postgres needed).
// Usage: npm run db:dev   (data kept in .pgdata, listens on localhost:5433)
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const dataDir = resolve(process.env.PGDATA_DIR ?? ".pgdata");
const port = Number(process.env.PGPORT ?? 5433);
const dbName = process.env.PGDATABASE ?? "interview";

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: "postgres",
  password: "postgres",
  port,
  persistent: true,
  postgresFlags: process.env.PG_SOCKET_DIR ? ["-c", `unix_socket_directories=${process.env.PG_SOCKET_DIR}`] : [],
  onLog: (m) => process.env.PG_VERBOSE && console.log(String(m)),
  onError: (e) => console.error(String(e)),
});

const fresh = !existsSync(resolve(dataDir, "PG_VERSION"));
if (fresh) await pg.initialise();
await pg.start();
if (fresh) await pg.createDatabase(dbName);

console.log(`Postgres ready: postgresql://postgres:postgres@localhost:${port}/${dbName}?schema=public`);
console.log("Press Ctrl+C to stop.");

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
setInterval(() => {}, 1 << 30);
