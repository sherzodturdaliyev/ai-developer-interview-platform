// Placeholder until the React + Vite frontend is added. Emits a minimal page so the server can serve web/dist.
import { mkdirSync, writeFileSync } from "node:fs";

mkdirSync("dist", { recursive: true });
writeFileSync(
  "dist/index.html",
  `<!doctype html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AI Developer Interview</title></head><body><p>Frontend tez orada qo'shiladi.</p></body></html>\n`,
);
