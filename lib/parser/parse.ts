import { createHash } from "node:crypto";
import { builtinModules } from "node:module";
import { existsSync } from "node:fs";
import { readdir, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import { fallbackAdapter, type FileClassificationAdapter, type ImportCoverage, type ImportKind, type ParseResult, type ParsedFile, type SkippedFile } from "./types.ts";
import { detectFramework } from "./adapters.ts";

const sourceExtensions = new Set([".ts", ".tsx", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs"]);
const excludedDirectories = new Set([".git", "node_modules", ".next", "dist", "build", "coverage", ".turbo"]);
const nodeBuiltins = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]));

async function walk(directory: string, root: string, files: string[], skipped: SkippedFile[]): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const absolute = path.join(directory, entry.name);
    const relative = path.relative(root, absolute).split(path.sep).join("/");
    if (entry.isDirectory()) {
      if (excludedDirectories.has(entry.name)) continue;
      await walk(absolute, root, files, skipped);
    } else if (entry.isFile() && sourceExtensions.has(path.extname(entry.name))) {
      if (entry.name.endsWith(".d.ts")) skipped.push({ path: relative, reason: "declaration file; it describes types but has no implementation to map" });
      else files.push(absolute);
    }
  }
}

function moduleKind(source: ts.SourceFile): ParsedFile["moduleKind"] {
  if (ts.isExternalModule(source)) return "esm";
  let usesCommonJs = false;
  const detectCommonJs = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require") usesCommonJs = true;
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && (node.expression.text === "module" || node.expression.text === "exports")) usesCommonJs = true;
    ts.forEachChild(node, detectCommonJs);
  };
  detectCommonJs(source);
  if (usesCommonJs) return "commonjs";
  return "script";
}

function getImports(source: ts.SourceFile): Array<{ specifier: string; kind: ImportKind }> {
  const found: Array<{ specifier: string; kind: ImportKind }> = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      found.push({ specifier: node.moduleSpecifier.text, kind: "import" });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      found.push({ specifier: node.moduleSpecifier.text, kind: "re-export" });
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments.length > 0 && ts.isStringLiteral(node.arguments[0])) {
      found.push({ specifier: node.arguments[0].text, kind: "dynamic-import" });
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require" && node.arguments.length > 0 && ts.isStringLiteral(node.arguments[0])) {
      found.push({ specifier: node.arguments[0].text, kind: "require" });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function resolveOptions(root: string): ts.CompilerOptions {
  const configPath = ts.findConfigFile(root, ts.sys.fileExists, "tsconfig.json");
  if (!configPath) return { allowJs: true, moduleResolution: ts.ModuleResolutionKind.Bundler, target: ts.ScriptTarget.Latest };
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error) return { allowJs: true, moduleResolution: ts.ModuleResolutionKind.Bundler, target: ts.ScriptTarget.Latest };
  return ts.parseJsonConfigFileContent(config.config, ts.sys, path.dirname(configPath)).options;
}

export async function parseRepository(directory: string, adapter: FileClassificationAdapter = fallbackAdapter): Promise<ParseResult> {
  const root = await realpath(directory);
  const absoluteFiles: string[] = [];
  const skipped: SkippedFile[] = [];
  await walk(root, root, absoluteFiles, skipped);
  const paths = absoluteFiles.map((file) => path.relative(root, file).split(path.sep).join("/"));
  const detected = adapter === fallbackAdapter ? detectFramework(paths) : { framework: null, adapter };
  adapter = detected.adapter;
  const options = { ...resolveOptions(root), allowJs: true };
  const host = ts.createCompilerHost(options);
  const program = ts.createProgram(absoluteFiles, options, host);
  const parsedFiles: ParsedFile[] = [];
  const imports: ImportCoverage[] = [];
  const knownFiles = new Set(absoluteFiles.map((file) => path.resolve(file)));

  for (const absolute of absoluteFiles) {
    const relative = path.relative(root, absolute).split(path.sep).join("/");
    let content: string;
    try {
      content = await readFile(absolute, "utf8");
    } catch (error) {
      skipped.push({ path: relative, reason: `could not read file: ${error instanceof Error ? error.message : String(error)}` });
      continue;
    }
    const source = program.getSourceFile(absolute);
    if (!source) {
      skipped.push({ path: relative, reason: "TypeScript could not create a syntax tree for this file" });
      continue;
    }
    const folder = path.posix.dirname(relative) === "." ? "." : path.posix.dirname(relative);
    parsedFiles.push({ path: relative, folder, lines: content.length === 0 ? 0 : content.split(/\r?\n/).length, hash: createHash("sha256").update(content).digest("hex"), moduleKind: moduleKind(source), role: adapter.classify(relative, source), fanIn: 0, fanOut: 0 });

    for (const request of getImports(source)) {
      if (nodeBuiltins.has(request.specifier)) {
        imports.push({ importer: relative, specifier: request.specifier, kind: request.kind, status: "outside", target: null, reason: "Node built-in module is outside the repository" });
        continue;
      }
      const resolution = ts.resolveModuleName(request.specifier, absolute, options, host).resolvedModule;
      if (!resolution) {
        const explicitAsset = path.resolve(path.dirname(absolute), request.specifier);
        if ((request.specifier.startsWith("./") || request.specifier.startsWith("../")) && existsSync(explicitAsset) && !sourceExtensions.has(path.extname(explicitAsset))) {
          imports.push({ importer: relative, specifier: request.specifier, kind: request.kind, status: "excluded", target: path.relative(root, explicitAsset).split(path.sep).join("/"), reason: "target exists but is not a supported source file" });
        } else {
          imports.push({ importer: relative, specifier: request.specifier, kind: request.kind, status: "unresolved", target: null, reason: "TypeScript module resolution found no target" });
        }
        continue;
      }
      const targetAbsolute = path.resolve(resolution.resolvedFileName);
      const targetRelative = path.relative(root, targetAbsolute).split(path.sep).join("/");
      if (targetRelative.startsWith("../") || path.isAbsolute(targetRelative)) {
        imports.push({ importer: relative, specifier: request.specifier, kind: request.kind, status: "outside", target: null, reason: "resolved target is outside the repository" });
      } else if (!knownFiles.has(targetAbsolute)) {
        imports.push({ importer: relative, specifier: request.specifier, kind: request.kind, status: "excluded", target: targetRelative, reason: "resolved target is excluded or is not a supported source file" });
      } else {
        imports.push({ importer: relative, specifier: request.specifier, kind: request.kind, status: "resolved", target: targetRelative, reason: null });
      }
    }
  }

  const edgeMap = new Map<string, { from: string; to: string }>();
  const parsedPaths = new Set(parsedFiles.map((file) => file.path));
  for (const item of imports) {
    if (item.status !== "resolved" || !item.target) continue;
    if (!parsedPaths.has(item.target)) continue;
    edgeMap.set(`${item.importer}\0${item.target}`, { from: item.importer, to: item.target });
  }
  const edges = [...edgeMap.values()];
  const byPath = new Map(parsedFiles.map((file) => [file.path, file]));
  for (const edge of edges) {
    const from = byPath.get(edge.from);
    const to = byPath.get(edge.to);
    if (from && to) { from.fanOut += 1; to.fanIn += 1; }
  }
  parsedFiles.sort((a, b) => a.path.localeCompare(b.path));
  imports.sort((a, b) => a.importer.localeCompare(b.importer) || a.specifier.localeCompare(b.specifier));
  const routes = parsedFiles.flatMap((file) => {
    const source = program.getSourceFile(path.resolve(root, file.path));
    return source ? adapter.routes?.(file.path, source) ?? [] : [];
  }).sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
  return { root, filesFound: parsedFiles.length + skipped.length, filesParsed: parsedFiles.length, filesSkipped: skipped.length, files: parsedFiles, edges, imports, skipped, framework: detected.framework, routes };
}
