"use server";

import { createHash } from "node:crypto";
import { auth } from "@clerk/nextjs/server";
import { cachedEvalCompletion } from "@/lib/ai/eval-calls";
import { currentExplanationPrompt, previousExplanationPrompt } from "@/lib/ai/explanation-prompts";
import { checkInventedPaths } from "@/lib/ai/eval-scoring";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface PromptComparison {
  datasetSize: number;
  currentScore: number;
  previousScore: number;
  difference: number;
  note: string;
}

export interface RoleAccuracy {
  sampleSize: number;
  accuracy: number | null;
  message: string;
}

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export async function comparePrompts(): Promise<PromptComparison> {
  const session = await auth();
  if (!session.orgId) throw new Error("Select a workspace before running evals.");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("explanations").select("id, scope, scope_path, shown_paths, shown_evidence").order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error(`Could not load explanation dataset: ${error.message}`);
  const dataset = data.filter((row) => Array.isArray(row.shown_paths) && row.shown_paths.every((path) => typeof path === "string") && typeof row.shown_evidence === "string").slice(0, 8).map((row) => ({ id: row.id, scope: row.scope, path: row.scope_path, shownPaths: row.shown_paths as string[], evidence: row.shown_evidence as string }));
  if (dataset.length < 2) throw new Error("Prompt comparison needs at least two recent explanations with saved evidence. Generate explanations after applying this phase, then try again.");
  const serialized = JSON.stringify(dataset.map(({ id, scope, path, evidence }) => ({ id, scope, path, evidence })));
  const current = await cachedEvalCompletion(supabase, session.orgId, `eval:${digest(JSON.stringify(["current", serialized]))}`, `You are running a prompt experiment. ${currentExplanationPrompt} Return a JSON object with an "explanations" array in the same order as the input examples.`, serialized);
  const previous = await cachedEvalCompletion(supabase, session.orgId, `eval:${digest(JSON.stringify(["previous", serialized]))}`, `You are running a prompt experiment. ${previousExplanationPrompt} Return a JSON object with an "explanations" array in the same order as the input examples.`, serialized);
  const currentAnswers = parseExplanations(current);
  const previousAnswers = parseExplanations(previous);
  const judgeInput = JSON.stringify({ examples: dataset.map((item, index) => ({ selectedPath: item.path, current: currentAnswers[index] ?? "", previous: previousAnswers[index] ?? "" })) });
  const judged = await cachedEvalCompletion(supabase, session.orgId, `eval:${digest(JSON.stringify(["judge", judgeInput]))}`, "Compare each pair for usefulness and specificity to the selected repository evidence. Score each answer from 1 to 5. Return JSON only: {\"scores\":[{\"current\":number,\"previous\":number}]}.", judgeInput);
  const parsed = JSON.parse(judged) as { scores?: Array<{ current?: number; previous?: number }> };
  if (!Array.isArray(parsed.scores) || parsed.scores.length !== dataset.length) throw new Error("The evaluator judge returned an invalid score set.");
  const currentScore = parsed.scores.reduce((sum, item) => sum + validJudgeScore(item.current), 0) / dataset.length;
  const previousScore = parsed.scores.reduce((sum, item) => sum + validJudgeScore(item.previous), 0) / dataset.length;
  return { datasetSize: dataset.length, currentScore: Math.round(currentScore * 100) / 100, previousScore: Math.round(previousScore * 100) / 100, difference: Math.round((currentScore - previousScore) * 100) / 100, note: "Prompt usefulness is scored by the model as judge; this score is subjective." };
}

function parseExplanations(text: string): string[] {
  const value = JSON.parse(text) as { explanations?: unknown };
  if (!Array.isArray(value.explanations) || !value.explanations.every((item) => typeof item === "string")) throw new Error("A prompt version returned an invalid explanation set.");
  return value.explanations;
}

function validJudgeScore(value: number | undefined): number {
  if (typeof value !== "number" || value < 1 || value > 5) throw new Error("The evaluator judge returned a score outside 1 to 5.");
  return value;
}

export async function runLivePathCheck(): Promise<ReturnType<typeof checkInventedPaths>> {
  const session = await auth();
  if (!session.orgId) throw new Error("Select a workspace before running evals.");
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("explanations").select("scope_path, content, shown_paths").order("created_at", { ascending: false }).limit(100);
  if (error) throw new Error(`Could not load recent explanations: ${error.message}`);
  const checked = data.filter((row) => Array.isArray(row.shown_paths) && row.shown_paths.every((path) => typeof path === "string")).map((row) => ({ explanation: row.scope_path, content: row.content, shownPaths: row.shown_paths as string[] }));
  if (checked.length === 0) throw new Error("There are no recent explanations with saved evidence yet.");
  return checkInventedPaths(checked);
}

export async function checkInjectedPath(): Promise<boolean> {
  const result = checkInventedPaths([{ explanation: "fixture", shownPaths: ["src/real.ts"], content: "The helper is in src/made-up.ts." }]);
  return result.inventedPaths.some((item) => item.path === "src/made-up.ts");
}

export async function runRoleAccuracy(): Promise<RoleAccuracy> {
  const session = await auth();
  if (!session.orgId) throw new Error("Select a workspace before running evals.");
  const supabase = await createSupabaseServerClient();
  const { data: files, error } = await supabase.from("files").select("id, path, content_hash, role, analysis_id").in("role", ["Services", "Components"]).limit(100);
  if (error) throw new Error(`Could not load conventional role dataset: ${error.message}`);
  const labelled = files.flatMap((file) => file.role === "Services" ? [{ ...file, expected: "service" }] : file.role === "Components" ? [{ ...file, expected: "component" }] : []);
  if (labelled.length < 30) return { sampleSize: labelled.length, accuracy: null, message: `Only ${labelled.length} eligible conventional service/component files are available; at least 30 are required.` };
  const sample = labelled.slice(0, 30);
  const analysisIds = [...new Set(sample.map((file) => file.analysis_id).filter((id): id is string => id !== null))];
  const { data: analyses, error: analysisError } = await supabase.from("analyses").select("id, commit_sha, projects!inner(repository_url)").in("id", analysisIds);
  if (analysisError) throw new Error(`Could not load role dataset repositories: ${analysisError.message}`);
  const analysisById = new Map(analyses.map((analysis) => [analysis.id, { commit: analysis.commit_sha, project: Array.isArray(analysis.projects) ? analysis.projects[0] : analysis.projects }]));
  const evidence = await Promise.all(sample.map(async (file) => {
    const analysis = file.analysis_id ? analysisById.get(file.analysis_id) : undefined;
    if (!analysis?.commit || !analysis.project) throw new Error(`No analysed commit is available for ${file.path}.`);
    const repository = new URL(analysis.project.repository_url);
    const [owner, name] = repository.pathname.split("/").filter(Boolean);
    const response = await fetch(`https://raw.githubusercontent.com/${encodeURIComponent(owner ?? "")}/${encodeURIComponent(name ?? "")}/${encodeURIComponent(analysis.commit)}/${file.path.split("/").map(encodeURIComponent).join("/")}`, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`Could not read ${file.path} from its analysed commit (HTTP ${response.status}).`);
    const source = await response.text();
    if (digest(source) !== file.content_hash) throw new Error(`${file.path} differs from its stored content hash; re-analyse before scoring roles.`);
    return { path: file.path, expected: file.expected, source: source.slice(0, 8000) };
  }));
  const response = await cachedEvalCompletion(supabase, session.orgId, `eval:roles:${digest(JSON.stringify(evidence))}`, "Classify every source file using exactly one role: service, repository, model, util, config, component, hook. Do not copy labels from context; infer from source. Return JSON only as {\"roles\":[{\"path\":string,\"role\":string}]} in input order.", JSON.stringify(evidence.map(({ path, source }) => ({ path, source }))));
  const parsed = JSON.parse(response) as { roles?: Array<{ path?: string; role?: string }> };
  if (!Array.isArray(parsed.roles) || parsed.roles.length !== evidence.length) throw new Error("Role evaluator returned an invalid result set.");
  const correct = parsed.roles.reduce((sum, predicted, index) => sum + (predicted.path === evidence[index]?.path && predicted.role === evidence[index]?.expected ? 1 : 0), 0);
  return { sampleSize: evidence.length, accuracy: Math.round(correct / evidence.length * 100), message: "Ground truth comes from files conventionally labelled Services or Components. The role was omitted from each model input." };
}
