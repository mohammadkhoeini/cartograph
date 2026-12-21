import "server-only";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "../supabase/database.types";
import { parseRepository } from "../parser/parse";
import type { ParseResult } from "../parser/types";

const execFileAsync = promisify(execFile);
const batchSize = 500;

type PipelineStage = "fetching" | "selecting" | "parsing" | "storing" | "complete" | "failed";
type PipelineClient = SupabaseClient<Database>;

interface GitHubRepository {
  default_branch: string;
  name: string;
}

interface GitHubCommit {
  sha: string;
}

interface PipelineResult {
  analysisId: string;
  existing: boolean;
}

interface PreparedAnalysis extends PipelineResult {
  organizationId: string;
  projectId: string;
  owner: string;
  repository: string;
}

function parseGitHubUrl(input: string): { owner: string; repository: string; canonicalUrl: string } {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error("Enter a valid public GitHub repository URL.");
  }
  if (url.protocol !== "https:" || url.hostname !== "github.com" || url.username || url.password) {
    throw new Error("Only public repositories on https://github.com are supported.");
  }
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length !== 2) throw new Error("Use a repository URL in the form https://github.com/owner/repository.");
  const owner = parts[0];
  const repository = parts[1].replace(/\.git$/i, "");
  if (!owner || !repository || !/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repository)) {
    throw new Error("The GitHub repository URL has an invalid owner or repository name.");
  }
  return { owner, repository, canonicalUrl: `https://github.com/${owner.toLowerCase()}/${repository.toLowerCase()}` };
}

async function githubJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: { Accept: "application/vnd.github+json", "User-Agent": "Cartograph" }, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) {
    if (response.status === 404) throw new Error("GitHub could not find this public repository or its default branch.");
    throw new Error(`GitHub returned ${response.status} while reading repository metadata.`);
  }
  return await response.json() as T;
}

async function setStage(client: PipelineClient, analysisId: string, stage: PipelineStage, message: string): Promise<void> {
  const { error } = await client.from("analyses").update({ stage, stage_message: message, status: stage === "complete" ? "complete" : stage === "failed" ? "failed" : "running", ...(stage === "complete" || stage === "failed" ? { completed_at: new Date().toISOString() } : {}) }).eq("id", analysisId);
  if (error) throw new Error(`Could not record ${stage} stage: ${error.message}`);
}

async function insertBatches<T extends Record<string, unknown>>(
  values: T[],
  insert: (batch: T[]) => Promise<{ error: { message: string } | null }>,
  label: string,
): Promise<void> {
  for (let index = 0; index < values.length; index += batchSize) {
    const { error } = await insert(values.slice(index, index + batchSize));
    if (error) throw new Error(`Could not store ${label}: ${error.message}`);
  }
}

export async function prepareRepositoryAnalysis(client: PipelineClient, organizationId: string, repositoryInput: string, reanalyse = false): Promise<PreparedAnalysis> {
  const repository = parseGitHubUrl(repositoryInput);
  const { data: project, error: projectError } = await client.from("projects").upsert({ organization_id: organizationId, name: repository.repository, repository_url: repository.canonicalUrl }, { onConflict: "organization_id,repository_url" }).select("id").single();
  if (projectError) throw new Error(`Could not register repository: ${projectError.message}`);

  const { data: prior, error: priorError } = await client.from("analyses").select("id, status").eq("project_id", project.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (priorError) throw new Error(`Could not check existing analyses: ${priorError.message}`);
  if (prior && (!reanalyse || prior.status === "queued" || prior.status === "running")) return { analysisId: prior.id, existing: true, organizationId, projectId: project.id, owner: repository.owner, repository: repository.repository };

  const { data: analysis, error: analysisError } = await client.from("analyses").insert({ organization_id: organizationId, project_id: project.id, status: "queued", stage: "queued", stage_message: "Waiting to start", started_at: new Date().toISOString() }).select("id").single();
  if (analysisError) throw new Error(`Could not start analysis: ${analysisError.message}`);
  const { error: channelError } = await client.from("analysis_channels").insert({ analysis_id: analysis.id, topic: `analysis:${analysis.id}` });
  if (channelError) {
    await client.from("analyses").update({ status: "failed", stage: "failed", stage_message: `Could not register analysis progress channel: ${channelError.message}`, failure_stage: "fetching", failure_reason: channelError.message, completed_at: new Date().toISOString() }).eq("id", analysis.id);
    throw new Error(`Could not register analysis progress channel: ${channelError.message}`);
  }
  return { analysisId: analysis.id, existing: false, organizationId, projectId: project.id, owner: repository.owner, repository: repository.repository };
}

export async function processPreparedRepositoryAnalysis(client: PipelineClient, prepared: PreparedAnalysis): Promise<void> {
  if (prepared.existing) return;
  const analysisId = prepared.analysisId;
  const organizationId = prepared.organizationId;
  let failedStage: PipelineStage = "fetching";
  let workDirectory: string | null = null;

  try {
    workDirectory = await mkdtemp(path.join(os.tmpdir(), "cartograph-"));
    await setStage(client, analysisId, "fetching", "Reading public repository metadata");
    const metadata = await githubJson<GitHubRepository>(`https://api.github.com/repos/${encodeURIComponent(prepared.owner)}/${encodeURIComponent(prepared.repository)}`);
    const commit = await githubJson<GitHubCommit>(`https://api.github.com/repos/${encodeURIComponent(prepared.owner)}/${encodeURIComponent(prepared.repository)}/commits/${encodeURIComponent(metadata.default_branch)}`);
    const archiveResponse = await fetch(`https://codeload.github.com/${encodeURIComponent(prepared.owner)}/${encodeURIComponent(prepared.repository)}/tar.gz/${encodeURIComponent(commit.sha)}`, { signal: AbortSignal.timeout(120_000) });
    if (!archiveResponse.ok || !archiveResponse.body) throw new Error(`GitHub archive download failed with HTTP ${archiveResponse.status}.`);
    const archivePath = path.join(workDirectory, "repository.tar.gz");
    const { createWriteStream } = await import("node:fs");
    const { Readable } = await import("node:stream");
    await new Promise<void>((resolve, reject) => {
      const output = createWriteStream(archivePath, { flags: "wx" });
      output.once("finish", resolve);
      output.once("error", reject);
      Readable.fromWeb(archiveResponse.body as import("node:stream/web").ReadableStream).pipe(output);
    });

    failedStage = "selecting";
    await setStage(client, analysisId, "selecting", "Selecting repository source files");
    await execFileAsync("tar", ["-xzf", archivePath, "-C", workDirectory, "--strip-components=1"], { windowsHide: true });

    failedStage = "parsing";
    await setStage(client, analysisId, "parsing", "Parsing imports and measuring coverage");
    const parsed: ParseResult = await parseRepository(workDirectory);

    failedStage = "storing";
    await setStage(client, analysisId, "storing", `Storing ${parsed.filesParsed} parsed files and ${parsed.edges.length} dependency edges`);
    const fileRows = parsed.files.map((file) => ({
      organization_id: organizationId,
      project_id: prepared.projectId,
      analysis_id: analysisId,
      path: file.path,
      language: path.posix.extname(file.path).slice(1) || null,
      folder: file.folder,
      lines: file.lines,
      content_hash: file.hash,
      module_kind: file.moduleKind,
      role: file.role,
      fan_in: file.fanIn,
      fan_out: file.fanOut,
    }));
    const fileIds = new Map<string, string>();
    for (let index = 0; index < fileRows.length; index += batchSize) {
      const batch = fileRows.slice(index, index + batchSize);
      const { data, error } = await client.from("files").insert(batch).select("id, path");
      if (error) throw new Error(`Could not store parsed files: ${error.message}`);
      for (const row of data) fileIds.set(row.path, row.id);
    }
    const edgeRows = parsed.edges.flatMap((edge) => {
      const sourceFileId = fileIds.get(edge.from);
      const targetFileId = fileIds.get(edge.to);
      return sourceFileId && targetFileId ? [{ organization_id: organizationId, project_id: prepared.projectId, analysis_id: analysisId, source_file_id: sourceFileId, target_file_id: targetFileId, kind: "dependency" }] : [];
    });
    await insertBatches(edgeRows, async (batch) => await client.from("edges").insert(batch), "dependency edges");

    const routeRows = parsed.routes.flatMap((route) => {
      const fileId = fileIds.get(route.file);
      return fileId ? [{ organization_id: organizationId, project_id: prepared.projectId, file_id: fileId, method: route.method, path: route.path }] : [];
    });
    await insertBatches(routeRows, async (batch) => await client.from("routes").insert(batch), "routes");

    const coverage: Json = {
      files_found: parsed.filesFound,
      files_parsed: parsed.filesParsed,
      files_skipped: parsed.filesSkipped,
      framework: parsed.framework,
      imports: parsed.imports.map((item) => ({ ...item })),
      skipped: parsed.skipped.map((item) => ({ ...item })),
    };
    const { error: commitError } = await client.from("analyses").update({ commit_sha: commit.sha, coverage }).eq("id", analysisId);
    if (commitError) throw new Error(`Could not store analysis metadata: ${commitError.message}`);
    await setStage(client, analysisId, "complete", `Parsed ${parsed.filesParsed} files with ${parsed.edges.length} dependency edges`);
    return;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const { error: failureError } = await client.from("analyses").update({ status: "failed", stage: "failed", stage_message: `Failed during ${failedStage}: ${reason}`, failure_stage: failedStage, failure_reason: reason, completed_at: new Date().toISOString() }).eq("id", analysisId);
    if (failureError) throw new Error(`Analysis failed during ${failedStage}: ${reason}. Could not record failed state: ${failureError.message}`);
    throw new Error(`Analysis failed during ${failedStage}: ${reason}`);
  } finally {
    if (workDirectory) await rm(workDirectory, { recursive: true, force: true });
  }
}

export async function runRepositoryAnalysis(client: PipelineClient, organizationId: string, repositoryInput: string): Promise<PipelineResult> {
  const prepared = await prepareRepositoryAnalysis(client, organizationId, repositoryInput);
  if (!prepared.existing) await processPreparedRepositoryAnalysis(client, prepared);
  return { analysisId: prepared.analysisId, existing: prepared.existing };
}
