import { spawnSync } from "node:child_process";
import { loadProjectEnvironment } from "./load-env.mts";

loadProjectEnvironment();

const projectRef = process.env.SUPABASE_PROJECT_REF;
const databasePassword = process.env.SUPABASE_DB_PASSWORD;
if (!projectRef || !databasePassword || !process.env.SUPABASE_ACCESS_TOKEN) {
  throw new Error("SUPABASE_PROJECT_REF, SUPABASE_DB_PASSWORD, and SUPABASE_ACCESS_TOKEN must be set in .env.local.");
}

const command = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const args = ["exec", "supabase", "db", "push", `--remote=${projectRef}`, "--skip-vault", "--yes", ...(process.argv.includes("--dry-run") ? ["--dry-run"] : [])];
const spawnCommand = process.platform === "win32" ? (process.env.ComSpec ?? "cmd.exe") : command;
const spawnArgs = process.platform === "win32" ? ["/d", "/s", "/c", [command, ...args].join(" ")] : args;
const result = spawnSync(spawnCommand, spawnArgs, {
  stdio: "inherit",
  env: { ...process.env, SUPABASE_TELEMETRY_DISABLED: "1", SUPABASE_NO_UPDATE_NOTIFIER: "1" },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
