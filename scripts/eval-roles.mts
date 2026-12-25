import { createHash } from "node:crypto";
import { cachedEvalCompletion } from "../lib/ai/eval-calls.ts";
import { createEvaluationContext } from "./eval-client.mts";

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

async function main(): Promise<void> {
  const { client, organizationId } = createEvaluationContext();
  const { data: files, error } = await client.from("files").select("id, path, content_hash, role, analysis_id").eq("organization_id", organizationId).in("role", ["Services", "Components"]).limit(100);
  if (error) throw new Error(`Could not load conventional role dataset: ${error.message}`);
  const labelled = files.flatMap((file) => file.role === "Services" ? [{ ...file, expected: "service" }] : file.role === "Components" ? [{ ...file, expected: "component" }] : []);
  if (labelled.length < 30) throw new Error(`Only ${labelled.length} eligible conventional service/component files are available; at least 30 are required.`);
  const sample = labelled.slice(0, 30);
  const analysisIds = [...new Set(sample.map((file) => file.analysis_id).filter((id): id is string => id !== null))];
  const { data: analyses, error: analysisError } = await client.from("analyses").select("id, commit_sha, projects!inner(repository_url)").eq("organization_id", organizationId).in("id", analysisIds);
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
  const response = await cachedEvalCompletion(client, organizationId, `eval:roles:${digest(JSON.stringify(evidence))}`, "Classify every source file using exactly one role: service, repository, model, util, config, component, hook. Do not copy labels from context; infer from source. Return JSON only as {\"roles\":[{\"path\":string,\"role\":string}]} in input order.", JSON.stringify(evidence.map(({ path, source }) => ({ path, source }))));
  const parsed = JSON.parse(response) as { roles?: Array<{ path?: string; role?: string }> };
  if (!Array.isArray(parsed.roles) || parsed.roles.length !== evidence.length) throw new Error("Role evaluator returned an invalid result set.");
  const correct = parsed.roles.reduce((sum, predicted, index) => sum + (predicted.path === evidence[index]?.path && predicted.role === evidence[index]?.expected ? 1 : 0), 0);
  console.log(`Role accuracy: ${Math.round(correct / evidence.length * 100)}%`);
  console.log(`Files scored: ${evidence.length}`);
  console.log("Ground truth is conventionally assigned Services or Components. Those labels were omitted from model input.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Role evaluation failed.");
  process.exitCode = 1;
});
