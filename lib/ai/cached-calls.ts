import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { traceable } from "langsmith/traceable";
import type { Database } from "@/lib/supabase/database.types";
import { createAiClient, explanationModel } from "./client";
import { currentExplanationPrompt, currentPromptVersion } from "./explanation-prompts";

type Client = SupabaseClient<Database>;
type Scope = "file" | "folder";

export interface ExplanationContext {
  organizationId: string;
  scope: Scope;
  path: string;
  cacheBasis: string;
  stale: boolean;
  staleReason: string | null;
  fileId: string | null;
  shownPaths: string[];
}

export interface ExplanationPayload {
  payload: string;
  stale: boolean;
  staleReason: string | null;
}

export interface ExplanationResult {
  content: string | null;
  stale: boolean;
  staleReason: string | null;
  role: string | null;
  cached: boolean;
}

const allowedRoles = new Set(["service", "repository", "model", "util", "config", "component", "hook"]);

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function cleanExplanation(value: string): string {
  return value.replace(/^\s{0,3}#{1,6}\s*/gm, "").trim();
}

export async function explainWithCache(client: Client, context: ExplanationContext, loadPayload: () => Promise<ExplanationPayload>): Promise<ExplanationResult> {
  const cacheKey = `explain:${explanationModel}:${digest(JSON.stringify({ scope: context.scope, path: context.path, basis: context.cacheBasis }))}`;
  const operation = traceable(async (input: ExplanationContext & { cacheKey: string }): Promise<ExplanationResult> => {
    const { data: cached, error: cacheError } = await client.from("explanations").select("content, shown_paths, shown_evidence").eq("cache_key", input.cacheKey).maybeSingle();
    if (cacheError) throw new Error(`Could not read explanation cache: ${cacheError.message}`);
    if (input.stale) return { content: null, stale: true, staleReason: input.staleReason, role: null, cached: Boolean(cached) };
    if (cached) {
      if (!Array.isArray(cached.shown_paths) || cached.shown_evidence === null) {
        const loaded = await loadPayload();
        if (loaded.stale) return { content: null, stale: true, staleReason: loaded.staleReason, role: null, cached: true };
        const { error: evidenceError } = await client.from("explanations").update({ shown_paths: input.shownPaths, shown_evidence: loaded.payload, prompt_version: currentPromptVersion }).eq("cache_key", input.cacheKey);
        if (evidenceError) throw new Error(`Could not record explanation evidence: ${evidenceError.message}`);
      }
      return { content: cached.content, stale: false, staleReason: null, role: null, cached: true };
    }
    const loaded = await loadPayload();
    if (loaded.stale) return { content: null, stale: true, staleReason: loaded.staleReason, role: null, cached: false };

    const ai = createAiClient();
    const completion = await ai.chat.completions.create({
      model: explanationModel,
      temperature: 0.2,
      messages: [
        { role: "system", content: currentExplanationPrompt },
        { role: "user", content: loaded.payload },
      ],
    });
    const content = cleanExplanation(completion.choices[0]?.message.content ?? "");
    if (!content) throw new Error("The model returned an empty explanation.");
    const { error: saveError } = await client.from("explanations").upsert({
      organization_id: input.organizationId,
      file_id: input.fileId,
      content,
      cache_key: input.cacheKey,
      scope: input.scope,
      scope_path: input.path,
      shown_paths: input.shownPaths,
      shown_evidence: loaded.payload,
      prompt_version: currentPromptVersion,
    }, { onConflict: "organization_id,cache_key" });
    if (saveError) throw new Error(`Could not store explanation: ${saveError.message}`);
    return { content, stale: false, staleReason: null, role: null, cached: false };
  }, {
    name: "cached_repository_explanation",
    metadata: { model: explanationModel, cache_key: cacheKey },
    processInputs: (input) => ({ scope: input.scope, path: input.path, cache_basis: input.cacheBasis, stale: input.stale, stale_reason: input.staleReason, cache_key: input.cacheKey }),
  });
  return operation({ ...context, cacheKey });
}

export async function classifyWithCache(client: Client, input: { organizationId: string; fileId: string; path: string; contentHash: string }, loadContent: () => Promise<string>): Promise<string> {
  const cacheKey = `classify:${explanationModel}:${digest(JSON.stringify({ path: input.path, contentHash: input.contentHash }))}`;
  const operation = traceable(async (): Promise<string> => {
    const { data: cached, error: cacheError } = await client.from("file_roles").select("role").eq("cache_key", cacheKey).maybeSingle();
    if (cacheError) throw new Error(`Could not read role cache: ${cacheError.message}`);
    if (cached) {
      const { error: fileError } = await client.from("files").update({ role: cached.role }).eq("id", input.fileId);
      if (fileError) throw new Error(`Could not update file role: ${fileError.message}`);
      return cached.role;
    }
    const content = await loadContent();
    if (digest(content) !== input.contentHash) throw new Error("This file changed after it was analysed. Re-analyse the repository to assign its role.");

    const ai = createAiClient();
    const completion = await ai.chat.completions.create({
      model: explanationModel,
      temperature: 0,
      messages: [
        { role: "system", content: "Classify this source file with exactly one role from this list: service, repository, model, util, config, component, hook. These labels are non-structural. Never use page, route, or controller. Reply with only the role." },
        { role: "user", content: `File: ${input.path}\n\n${content}` },
      ],
    });
    const role = (completion.choices[0]?.message.content ?? "").trim().toLowerCase();
    if (!allowedRoles.has(role)) throw new Error("The model returned a role outside the allowed non-structural labels.");
    const { error: saveError } = await client.from("file_roles").upsert({
      organization_id: input.organizationId,
      file_id: input.fileId,
      role,
      content_hash: input.contentHash,
      model: explanationModel,
      cache_key: cacheKey,
    }, { onConflict: "organization_id,cache_key" });
    if (saveError) throw new Error(`Could not store file role: ${saveError.message}`);
    const { error: fileError } = await client.from("files").update({ role }).eq("id", input.fileId);
    if (fileError) throw new Error(`Could not update file role: ${fileError.message}`);
    return role;
  }, {
    name: "cached_file_role_classification",
    metadata: { model: explanationModel, cache_key: cacheKey },
    processInputs: () => ({ path: input.path, content_hash: input.contentHash, cache_key: cacheKey }),
  });
  return operation();
}
