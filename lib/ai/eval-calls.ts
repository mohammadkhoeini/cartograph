import type { SupabaseClient } from "@supabase/supabase-js";
import { traceable } from "langsmith/traceable";
import type { Database } from "@/lib/supabase/database.types";
import { createAiClient, explanationModel } from "./client-core.ts";

type Client = SupabaseClient<Database>;

export async function cachedEvalCompletion(client: Client, organizationId: string, key: string, system: string, user: string): Promise<string> {
  const operation = traceable(async (input: { organizationId: string; key: string; system: string; user: string }) => {
    const { data, error } = await client.from("evaluation_cache").select("result").eq("cache_key", input.key).maybeSingle();
    if (error) throw new Error(`Could not read evaluation cache: ${error.message}`);
    if (data && typeof data.result === "object" && data.result !== null && "text" in data.result && typeof data.result.text === "string") return data.result.text;
    const completion = await createAiClient().chat.completions.create({
      model: explanationModel,
      temperature: 0,
      messages: [{ role: "system", content: input.system }, { role: "user", content: input.user }],
    });
    const text = completion.choices[0]?.message.content?.trim() ?? "";
    if (!text) throw new Error("The evaluation model returned an empty response.");
    const { error: saveError } = await client.from("evaluation_cache").upsert({ organization_id: input.organizationId, cache_key: input.key, result: { text } }, { onConflict: "organization_id,cache_key" });
    if (saveError) throw new Error(`Could not store evaluation result: ${saveError.message}`);
    return text;
  }, { name: "cached_eval_model_call", metadata: { model: explanationModel, cache_key: key } });
  return operation({ organizationId, key, system, user });
}
