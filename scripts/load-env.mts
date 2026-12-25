import { existsSync } from "node:fs";
import path from "node:path";

// Node scripts can load .env, .env.local and the same mode-specific files as Next.js.
export function loadProjectEnvironment(projectDirectory = process.cwd()): void {
  const mode = process.env.NODE_ENV ?? "development";
  const files = [`.env.${mode}.local`, ".env.local", `.env.${mode}`, ".env"];
  for (const file of files) {
    const fullPath = path.join(projectDirectory, file);
    if (existsSync(fullPath)) process.loadEnvFile(fullPath);
  }
}
