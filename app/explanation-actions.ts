"use server";

import { createHash } from "node:crypto";
import { auth } from "@clerk/nextjs/server";
import { classifyWithCache, explainWithCache } from "@/lib/ai/cached-calls";
import { createSupabaseServerClient } from "@/lib/supabase/server";

interface GitHubRepository {
  default_branch: string;
}

interface GitHubCommit {
  sha: string;
}

export interface ExplainSelection {
  type: "file" | "folder";
  path: string;
  files: string[];
}

export interface ExplainResult {
  content: string | null;
  stale: boolean;
  staleReason: string | null;
  role: string | null;
  error: string | null;
  cached: boolean;
}

async function githubJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: { Accept: "application/vnd.github+json", "User-Agent": "Cartograph" }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`GitHub returned ${response.status} while checking repository freshness.`);
  return await response.json() as T;
}

async function repositoryText(owner: string, repository: string, commit: string, filePath: string): Promise<string | null> {
  const encodedPath = filePath.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(`https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/${encodeURIComponent(commit)}/${encodedPath}`, { signal: AbortSignal.timeout(20_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub could not read ${filePath} at the current commit (HTTP ${response.status}).`);
  return await response.text();
}

function hashContent(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

function parseRepositoryUrl(repositoryUrl: string): { owner: string; repository: string } {
  const url = new URL(repositoryUrl);
  const [owner, repository] = url.pathname.split("/").filter(Boolean);
  if (url.hostname !== "github.com" || !owner || !repository) throw new Error("This analysis does not point to a supported GitHub repository.");
  return { owner, repository };
}

export async function explainSelection(analysisId: string, selection: ExplainSelection): Promise<ExplainResult> {
  try {
    const session = await auth();
    if (!session.userId || !session.orgId) throw new Error("Sign in and select a workspace before asking for an explanation.");
    if (!analysisId || (selection.type !== "file" && selection.type !== "folder") || !selection.path || selection.files.length === 0) {
      throw new Error("Select a file or folded folder to explain.");
    }

    const supabase = await createSupabaseServerClient();
    const { data: analysis, error: analysisError } = await supabase.from("analyses").select("id, commit_sha, projects!inner(repository_url)").eq("id", analysisId).maybeSingle();
    if (analysisError) throw new Error(`Could not load repository analysis: ${analysisError.message}`);
    if (!analysis) throw new Error("This analysis is not available in the active workspace.");
    const project = Array.isArray(analysis.projects) ? analysis.projects[0] : analysis.projects;
    if (!project) throw new Error("Could not find the repository for this analysis.");
    const { owner, repository } = parseRepositoryUrl(project.repository_url);
    const { data: files, error: filesError } = await supabase.from("files").select("id, path, content_hash, role").eq("analysis_id", analysis.id).order("path");
    if (filesError) throw new Error(`Could not read repository files: ${filesError.message}`);
    const pathToFile = new Map(files.map((file) => [file.path, file]));
    const selectedFiles = selection.files.map((filePath) => pathToFile.get(filePath)).filter((file): file is (typeof files)[number] => file !== undefined);
    if (selectedFiles.length !== selection.files.length || selectedFiles.length === 0) throw new Error("The selection contains a file outside this analysis.");
    if (selection.type === "file" && (selectedFiles.length !== 1 || selectedFiles[0]?.path !== selection.path)) throw new Error("The selected file is not part of this analysis.");

    const { data: edges, error: edgesError } = await supabase.from("edges").select("source_file_id, target_file_id").eq("analysis_id", analysis.id);
    if (edgesError) throw new Error(`Could not read repository dependencies: ${edgesError.message}`);
    const selectedIds = new Set(selectedFiles.map((file) => file.id));
    const neighborIds = new Set<string>();
    for (const edge of edges) {
      if (selectedIds.has(edge.source_file_id) && !selectedIds.has(edge.target_file_id)) neighborIds.add(edge.target_file_id);
      if (selectedIds.has(edge.target_file_id) && !selectedIds.has(edge.source_file_id)) neighborIds.add(edge.source_file_id);
    }
    const contextFiles = [...selectedFiles, ...[...neighborIds].map((id) => files.find((file) => file.id === id)).filter((file): file is (typeof files)[number] => file !== undefined)];
    const metadata = await githubJson<GitHubRepository>(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`);
    const currentCommit = await githubJson<GitHubCommit>(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/commits/${encodeURIComponent(metadata.default_branch)}`);
    const staleReason = !analysis.commit_sha
      ? "This analysis has no stored commit SHA. Re-analyse the repository to record one."
      : currentCommit.sha !== analysis.commit_sha
        ? `The repository advanced from ${analysis.commit_sha.slice(0, 7)} to ${currentCommit.sha.slice(0, 7)} after this analysis.`
        : null;
    const isStale = staleReason !== null;
    const contentByPath = new Map<string, string | null>();
    const loadPayload = async (): Promise<{ payload: string; stale: boolean; staleReason: string | null }> => {
      const contents = await Promise.all(contextFiles.map(async (file) => ({ file, content: await repositoryText(owner, repository, currentCommit.sha, file.path) })));
      for (const { file, content } of contents) contentByPath.set(file.path, content);
      const changedFile = contents.find(({ file, content }) => content === null || file.content_hash !== hashContent(content));
      const stale = changedFile !== undefined;
      return {
        stale,
        staleReason: changedFile ? `The source for ${changedFile.file.path} is missing or differs from the analysed content.` : null,
        payload: JSON.stringify({
          selected: selectedFiles.map((file) => ({ path: file.path, source: contentByPath.get(file.path) })),
          directNeighbours: contextFiles.filter((file) => !selectedIds.has(file.id)).map((file) => ({ path: file.path, source: contentByPath.get(file.path) })),
          dependencyEdges: edges.flatMap((edge) => {
            const from = files.find((file) => file.id === edge.source_file_id)?.path;
            const to = files.find((file) => file.id === edge.target_file_id)?.path;
            return from && to && (selectedIds.has(edge.source_file_id) || selectedIds.has(edge.target_file_id)) ? [{ from, to }] : [];
          }),
        }),
      };
    };
    const context = {
      organizationId: session.orgId,
      scope: selection.type,
      path: selection.path,
      cacheBasis: JSON.stringify({ files: contextFiles.map((file) => ({ path: file.path, contentHash: file.content_hash })), selection: selection.files, edges: edges.filter((edge) => selectedIds.has(edge.source_file_id) || selectedIds.has(edge.target_file_id)).map((edge) => [edge.source_file_id, edge.target_file_id]) }),
      stale: isStale,
      staleReason,
      fileId: selection.type === "file" ? selectedFiles[0]?.id ?? null : null,
      shownPaths: contextFiles.map((file) => file.path),
    };
    const explanation = await explainWithCache(supabase, context, loadPayload);
    let role: string | null = null;
    if (!explanation.stale && selection.type === "file" && selectedFiles[0]?.role === null) {
      const selectedFile = selectedFiles[0];
      role = await classifyWithCache(supabase, { organizationId: session.orgId, fileId: selectedFile.id, path: selectedFile.path, contentHash: selectedFile.content_hash ?? "" }, async () => {
        const existing = contentByPath.get(selectedFile.path);
        if (existing !== undefined && existing !== null) return existing;
        const source = await repositoryText(owner, repository, currentCommit.sha, selectedFile.path);
        if (source === null) throw new Error(`GitHub no longer contains ${selectedFile.path}. Re-analyse the repository.`);
        contentByPath.set(selectedFile.path, source);
        return source;
      });
    }
    return { content: explanation.content, stale: explanation.stale, staleReason: explanation.staleReason, role, error: null, cached: explanation.cached };
  } catch (error) {
    return { content: null, stale: false, staleReason: null, role: null, error: error instanceof Error ? error.message : "Could not explain this selection.", cached: false };
  }
}
