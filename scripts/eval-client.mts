import { createClient } from "@supabase/supabase-js";
import type { Database } from "../lib/supabase/database.types.ts";
import { loadProjectEnvironment } from "./load-env.mts";

export function createEvaluationContext(): { client: ReturnType<typeof createClient<Database>>; organizationId: string } {
  loadProjectEnvironment();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  const flagIndex = process.argv.indexOf("--org");
  const organizationId = flagIndex >= 0 ? process.argv[flagIndex + 1] : process.env.EVAL_ORGANIZATION_ID;
  if (!url || !secretKey) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set in .env.local.");
  if (!organizationId) throw new Error("Set EVAL_ORGANIZATION_ID in .env.local or pass --org <organization-id>.");
  return { client: createClient<Database>(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } }), organizationId };
}
