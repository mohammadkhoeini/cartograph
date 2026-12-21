export type ModuleKind = "esm" | "commonjs" | "script";
export type ImportKind = "import" | "re-export" | "dynamic-import" | "require";
export type ResolutionStatus = "resolved" | "outside" | "excluded" | "unresolved";

export interface ParsedFile {
  path: string;
  folder: string;
  lines: number;
  hash: string;
  moduleKind: ModuleKind;
  role: string | null;
  fanIn: number;
  fanOut: number;
}

export interface DependencyEdge {
  from: string;
  to: string;
}

export interface ImportCoverage {
  importer: string;
  specifier: string;
  kind: ImportKind;
  status: ResolutionStatus;
  target: string | null;
  reason: string | null;
}

export interface SkippedFile {
  path: string;
  reason: string;
}

export interface ParseResult {
  root: string;
  filesFound: number;
  filesParsed: number;
  filesSkipped: number;
  files: ParsedFile[];
  edges: DependencyEdge[];
  imports: ImportCoverage[];
  skipped: SkippedFile[];
  framework: "nextjs" | "nestjs" | "express" | "react" | null;
  routes: ParsedRoute[];
}

export interface ParsedRoute { file: string; method: string; path: string }

export interface FileClassificationAdapter {
  classify(path: string, source?: import("typescript").SourceFile): string | null;
  routes?(path: string, source: import("typescript").SourceFile): ParsedRoute[];
}

export const fallbackAdapter: FileClassificationAdapter = {
  classify: () => null,
};
