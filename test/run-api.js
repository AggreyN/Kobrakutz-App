// npm run test:api -> starts a throwaway Supabase in Docker, runs test/api, then deletes it.
// Needs Docker Desktop running. The first run downloads about 1 GB; later runs are quick.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const parent = fs.mkdtempSync(path.join(os.tmpdir(), "kk-"));
const dir = path.join(parent, "kobrakutz-test"); // Supabase names its containers after this folder
const supabase = (...args) => execFileSync("npx", ["--yes", "supabase@3.8.0", ...args], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

let code = 1;
try {
  fs.mkdirSync(dir);
  supabase("init");
  // Match the live project, where people must confirm their email (the first match is the email section)
  const config = path.join(dir, "supabase/config.jsonc");
  fs.writeFileSync(config, fs.readFileSync(config, "utf8").replace('"enable_confirmations": false', '"enable_confirmations": true'));
  fs.mkdirSync(path.join(dir, "supabase/migrations"), { recursive: true });
  fs.copyFileSync(path.join(root, "supabase/schema.sql"), path.join(dir, "supabase/migrations/20260101000000_schema.sql"));
  console.log("Starting a local Supabase...");
  supabase("start", "-x", "realtime,storage-api,imgproxy,studio,edge-runtime,logflare,vector,supavisor,postgres-meta,mailpit");
  const env = Object.fromEntries([...supabase("status", "-o", "env").matchAll(/^(\w+)="?(.*?)"?$/gm)].map((m) => [m[1], m[2]]));
  code = spawnSync(process.execPath, ["--test", "--test-concurrency=1", "test/api/*.test.js"], {
    cwd: root, stdio: "inherit",
    env: { ...process.env, SUPABASE_URL: env.API_URL, SUPABASE_SECRET_KEY: env.SECRET_KEY, SUPABASE_PUBLISHABLE_KEY: env.PUBLISHABLE_KEY },
  }).status ?? 1;
} catch (error) {
  console.error(`Couldn't run the API tests. Is Docker running?\n${error.stderr || error.message}`);
} finally {
  try { supabase("stop", "--no-backup"); } catch {}
  fs.rmSync(parent, { recursive: true, force: true });
}
process.exit(code);
