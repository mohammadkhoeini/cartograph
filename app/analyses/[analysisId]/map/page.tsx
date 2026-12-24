import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ThemeControl } from "@/app/theme-control";
import type { DependencyEdge, ImportCoverage, ImportKind, ModuleKind, ParseResult, ParsedRoute, ResolutionStatus, SkippedFile } from "@/lib/parser/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/database.types";
import { MapClient } from "@/app/map/map-client";
import { isTracingConfigured } from "@/lib/ai/client";

export const instant = false;

interface StoredCoverage {
  filesFound: number;
  filesParsed: number;
  filesSkipped: number;
  imports: ImportCoverage[];
  skipped: SkippedFile[];
  framework: "nextjs" | "nestjs" | "express" | "react" | null;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function nonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function parseImport(value: unknown): ImportCoverage | null {
  const item = record(value);
  if (!item || typeof item.importer !== "string" || typeof item.specifier !== "string") return null;
  const kinds: ImportKind[] = ["import", "re-export", "dynamic-import", "require"];
  const statuses: ResolutionStatus[] = ["resolved", "outside", "excluded", "unresolved"];
  if (typeof item.kind !== "string" || !kinds.includes(item.kind as ImportKind)) return null;
  if (typeof item.status !== "string" || !statuses.includes(item.status as ResolutionStatus)) return null;
  if (item.target !== null && typeof item.target !== "string") return null;
  if (item.reason !== null && typeof item.reason !== "string") return null;
  return { importer: item.importer, specifier: item.specifier, kind: item.kind as ImportKind, status: item.status as ResolutionStatus, target: item.target, reason: item.reason };
}

function parseSkipped(value: unknown): SkippedFile | null {
  const item = record(value);
  return item && typeof item.path === "string" && typeof item.reason === "string" ? { path: item.path, reason: item.reason } : null;
}

function parseCoverage(value: Json | null): StoredCoverage {
  const coverage = record(value);
  if (!coverage || !nonNegativeInteger(coverage.files_found) || !nonNegativeInteger(coverage.files_parsed) || !nonNegativeInteger(coverage.files_skipped) || !Array.isArray(coverage.imports) || !Array.isArray(coverage.skipped)) {
    throw new Error("This analysis has no readable parser coverage report.");
  }
  const imports = coverage.imports.map(parseImport);
  const skipped = coverage.skipped.map(parseSkipped);
  if (imports.some((item) => item === null) || skipped.some((item) => item === null)) throw new Error("This analysis contains an invalid parser coverage record.");
  const framework = coverage.framework === "nextjs" || coverage.framework === "nestjs" || coverage.framework === "express" || coverage.framework === "react" ? coverage.framework : null;
  return { filesFound: coverage.files_found, filesParsed: coverage.files_parsed, filesSkipped: coverage.files_skipped, imports: imports.filter((item): item is ImportCoverage => item !== null), skipped: skipped.filter((item): item is SkippedFile => item !== null), framework };
}

function moduleKind(value: string): ModuleKind {
  if (value === "esm" || value === "commonjs" || value === "script") return value;
  throw new Error(`Unknown module kind in stored file: ${value}`);
}

export default async function AnalysisMapPage({ params }: PageProps<"/analyses/[analysisId]/map">) {
  const session = await auth.protect();
  if (!session.orgId) redirect("/workspace");
  const { analysisId } = await params;
  const supabase = await createSupabaseServerClient();
  const { data: analysis, error: analysisError } = await supabase.from("analyses").select("id, status, coverage, projects!inner(name, repository_url)").eq("id", analysisId).maybeSingle();
  if (analysisError) throw new Error(`Could not load stored analysis: ${analysisError.message}`);
  if (!analysis) notFound();
  if (analysis.status !== "complete") redirect(`/analyses/${analysis.id}/progress`);
  const project = Array.isArray(analysis.projects) ? analysis.projects[0] : analysis.projects;
  if (!project) notFound();
  if (analysis.coverage === null) return <div className="app-shell">
    <header className="topbar">
      <Link className="wordmark" href="/" aria-label="Cartograph home"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>Cartograph</Link>
      <div className="topbar-actions"><span className="active-organization">{session.orgSlug}</span><OrganizationSwitcher hidePersonal={true} afterSelectOrganizationUrl="/" afterCreateOrganizationUrl="/" /><ThemeControl /><UserButton /></div>
    </header>
    <main className="map-unavailable"><h1>No stored map for this analysis</h1><p>This run predates stored parser results. Start a new analysis from the repository list to build its map.</p><Link href="/">Back to analyses</Link></main>
  </div>;
  const coverage = parseCoverage(analysis.coverage);

  const { data: storedFiles, error: filesError } = await supabase.from("files").select("id, path, folder, lines, content_hash, module_kind, role, fan_in, fan_out").eq("analysis_id", analysis.id).order("path");
  if (filesError) throw new Error(`Could not load parsed files: ${filesError.message}`);
  if (storedFiles.length !== coverage.filesParsed) throw new Error(`The map read ${storedFiles.length} of ${coverage.filesParsed} stored files; the API row limit prevents a complete map.`);
  const pathById = new Map(storedFiles.map((file) => [file.id, file.path]));
  const files = storedFiles.map((file) => {
    if (file.content_hash === null) throw new Error(`Stored file ${file.path} has no parser hash.`);
    return { path: file.path, folder: file.folder, lines: file.lines, hash: file.content_hash, moduleKind: moduleKind(file.module_kind), role: file.role, fanIn: file.fan_in, fanOut: file.fan_out };
  });

  const { data: storedEdges, error: edgesError } = await supabase.from("edges").select("source_file_id, target_file_id").eq("analysis_id", analysis.id);
  if (edgesError) throw new Error(`Could not load dependency edges: ${edgesError.message}`);
  const expectedEdgeKeys = new Set(coverage.imports.flatMap((item) => item.status === "resolved" && item.target ? [`${item.importer}\0${item.target}`] : []));
  if (storedEdges.length !== expectedEdgeKeys.size) throw new Error(`The map read ${storedEdges.length} of ${expectedEdgeKeys.size} stored dependency edges; the API row limit prevents a complete map.`);
  const edges: DependencyEdge[] = storedEdges.map((edge) => {
    const from = pathById.get(edge.source_file_id);
    const to = pathById.get(edge.target_file_id);
    if (!from || !to) throw new Error("A stored dependency points to a file outside this analysis.");
    return { from, to };
  });
  const { data: storedRoutes, error: routesError } = storedFiles.length === 0
    ? { data: [], error: null }
    : await supabase.from("routes").select("method, path, file_id").in("file_id", storedFiles.map((file) => file.id));
  if (routesError) throw new Error(`Could not load extracted routes: ${routesError.message}`);
  const routeFilePaths = new Map(storedFiles.map((file) => [file.id, file.path]));
  const routes: ParsedRoute[] = storedRoutes.flatMap((route) => {
    const file = routeFilePaths.get(route.file_id);
    return file ? [{ file, method: route.method, path: route.path }] : [];
  });
  const data: ParseResult = { root: project.name, filesFound: coverage.filesFound, filesParsed: coverage.filesParsed, filesSkipped: coverage.filesSkipped, files, edges, imports: coverage.imports, skipped: coverage.skipped, framework: coverage.framework, routes };

  return <div className="app-shell">
    <header className="topbar">
      <Link className="wordmark" href="/" aria-label="Cartograph home"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>Cartograph</Link>
      <div className="topbar-actions"><span className="active-organization">{session.orgSlug}</span><OrganizationSwitcher hidePersonal={true} afterSelectOrganizationUrl="/" afterCreateOrganizationUrl="/" /><ThemeControl /><UserButton /></div>
    </header>
    <main className="workspace preview-workspace"><MapClient analysisId={analysis.id} tracingConfigured={isTracingConfigured()} data={data} coverage={{ filesFound: coverage.filesFound, filesParsed: coverage.filesParsed, filesSkipped: coverage.filesSkipped, importsFound: coverage.imports.length, importsResolved: coverage.imports.filter((item) => item.status === "resolved").length }} /></main>
  </div>;
}
