import { createClient } from "@supabase/supabase-js";
import type { Database } from "../lib/supabase/database.types.ts";
import { checkInventedPaths } from "../lib/ai/eval-scoring.ts";
import { loadProjectEnvironment } from "./load-env.mts";

loadProjectEnvironment();

function organizationIdFromArguments(): string | undefined {
  const flagIndex = process.argv.indexOf("--org");
  return flagIndex >= 0 ? process.argv[flagIndex + 1] : process.env.EVAL_ORGANIZATION_ID;
}

async function main(): Promise<void> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  const organizationId = organizationIdFromArguments();
  if (!url || !secretKey) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local before running the live path eval.");
  if (!organizationId) throw new Error("Set EVAL_ORGANIZATION_ID in .env.local or pass --org <organization-id> so the check stays inside one workspace.");

  const client = createClient<Database>(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.from("explanations").select("scope_path, content, shown_paths").eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(100);
  if (error) throw new Error(`Could not load live explanation traffic: ${error.message}`);
  const explanations = data.filter((row) => Array.isArray(row.shown_paths) && row.shown_paths.every((path) => typeof path === "string")).map((row) => ({ explanation: row.scope_path, content: row.content, shownPaths: row.shown_paths as string[] }));
  if (explanations.length === 0) throw new Error("No recent explanations have saved evidence. Apply the phase 11 migration and explain a file in this workspace first.");

  const result = checkInventedPaths(explanations);
  console.log(`Invented-path score: ${result.score}%`);
  console.log(`Explanations checked: ${result.explanationCount}`);
  console.log(`Path mentions checked: ${result.checkedPathCount}`);
  console.log(`Invented paths: ${result.inventedPaths.length}`);
  for (const item of result.inventedPaths) console.log(`- ${item.path} in ${item.explanation}`);
  if (result.inventedPaths.length > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "The path evaluation failed.");
  process.exitCode = 1;
});
