import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { createDb } from "./modules/common/db.js";
import { EnvValidationError, parseEnv } from "./modules/common/env.js";

let env;
try {
  env = parseEnv();
} catch (err) {
  if (err instanceof EnvValidationError) {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}

const db = createDb(env.DATABASE_URL);
const here = path.dirname(fileURLToPath(import.meta.url));
const app = createApp({ env, db, webDist: path.resolve(here, "../../web/dist") });

const server = app.listen(env.PORT, () => console.log(`Server listening on port ${env.PORT}`));

const shutdown = () => {
  server.close(() => void db.$disconnect().finally(() => process.exit(0)));
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
