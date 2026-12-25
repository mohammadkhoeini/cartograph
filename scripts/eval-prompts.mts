import { createHash } from "node:crypto";
import { cachedEvalCompletion } from "../lib/ai/eval-calls.ts";
import { currentExplanationPrompt, previousExplanationPrompt } from "../lib/ai/explanation-prompts.ts";
import { createEvaluationContext } from "./eval-client.mts";

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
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

async function main(): Promise<void> {
  const { client, organizationId } = createEvaluationContext();
  const { data, error } = await client.from("explanations").select("id, scope, scope_path, shown_evidence").eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error(`Could not load explanation dataset: ${error.message}`);
  const dataset = data.filter((row) => typeof row.shown_evidence === "string").slice(0, 8).map((row) => ({ id: row.id, scope: row.scope, path: row.scope_path, evidence: row.shown_evidence as string }));
  if (dataset.length < 2) throw new Error("Prompt comparison needs at least two recent explanations with saved evidence.");
  const serialized = JSON.stringify(dataset);
  const current = await cachedEvalCompletion(client, organizationId, `eval:${digest(JSON.stringify(["current", serialized]))}`, `You are running a prompt experiment. ${currentExplanationPrompt} Return a JSON object with an "explanations" array in the same order as the input examples.`, serialized);
  const previous = await cachedEvalCompletion(client, organizationId, `eval:${digest(JSON.stringify(["previous", serialized]))}`, `You are running a prompt experiment. ${previousExplanationPrompt} Return a JSON object with an "explanations" array in the same order as the input examples.`, serialized);
  const currentAnswers = parseExplanations(current);
  const previousAnswers = parseExplanations(previous);
  const judgeInput = JSON.stringify({ examples: dataset.map((item, index) => ({ selectedPath: item.path, current: currentAnswers[index] ?? "", previous: previousAnswers[index] ?? "" })) });
  const judged = await cachedEvalCompletion(client, organizationId, `eval:${digest(JSON.stringify(["judge", judgeInput]))}`, "Compare each pair for usefulness and specificity to the selected repository evidence. Score each answer from 1 to 5. Return JSON only: {\"scores\":[{\"current\":number,\"previous\":number}]}.", judgeInput);
  const parsed = JSON.parse(judged) as { scores?: Array<{ current?: number; previous?: number }> };
  if (!Array.isArray(parsed.scores) || parsed.scores.length !== dataset.length) throw new Error("The evaluator judge returned an invalid score set.");
  const currentScore = parsed.scores.reduce((sum, item) => sum + validJudgeScore(item.current), 0) / dataset.length;
  const previousScore = parsed.scores.reduce((sum, item) => sum + validJudgeScore(item.previous), 0) / dataset.length;
  const difference = currentScore - previousScore;
  console.log(`Current prompt: ${currentScore.toFixed(2)} / 5`);
  console.log(`Previous prompt: ${previousScore.toFixed(2)} / 5`);
  console.log(`Difference: ${difference > 0 ? "+" : ""}${difference.toFixed(2)} points`);
  console.log(`Shared examples: ${dataset.length}`);
  console.log("Scores are subjective and supplied by a model judge.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Prompt comparison failed.");
  process.exitCode = 1;
});
