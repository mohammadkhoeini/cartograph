"use client";

import { useMemo, useState, useActionState, type ReactNode } from "react";
import type { ParseResult, ParsedFile } from "@/lib/parser/types";
import { foldModules } from "./folding";
import { buildInsights, walkDependencies } from "@/lib/graph/analysis";
import { explainSelection, type ExplainResult } from "@/app/explanation-actions";
import { rerunAnalysis } from "@/app/actions";

type Selection = { type: "file" | "folder"; id: string } | null;

interface DetailPaneProps {
  analysisId: string;
  tracingConfigured: boolean;
  data: ParseResult;
  selection: Selection;
  hoveredPath: string | null;
  onSelect: (selection: Selection) => void;
  onHoverPath: (path: string | null) => void;
  onRole: (path: string, role: string) => void;
}

function renderPaths(text: string, files: ParsedFile[], onSelect: (path: string) => void, onHoverPath: (path: string | null) => void): ReactNode[] {
  const paths = files.map((file) => file.path).sort((a, b) => b.length - a.length);
  if (paths.length === 0) return [text];
  const escaped = paths.map((path) => path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const expression = new RegExp(`(^|[^A-Za-z0-9_./-])(${escaped.join("|")})(?=$|[^A-Za-z0-9_./-])`, "g");
  const result: ReactNode[] = [];
  let cursor = 0;
  for (const match of text.matchAll(expression)) {
    const index = match.index ?? 0;
    const prefix = match[1] ?? "";
    const path = match[2] ?? "";
    if (index > cursor) result.push(text.slice(cursor, index));
    if (prefix) result.push(prefix);
    const file = files.find((candidate) => candidate.path === path);
    if (file) result.push(<button key={`${index}:${path}`} type="button" className="detail-explanation-link" title={file.path} onClick={() => onSelect(file.path)} onPointerEnter={() => onHoverPath(file.path)} onPointerLeave={() => onHoverPath(null)}><code>{file.path}</code></button>);
    cursor = index + prefix.length + path.length;
  }
  if (cursor < text.length) result.push(text.slice(cursor));
  return result;
}

function renderInline(text: string, files: ParsedFile[], onSelect: (path: string) => void, onHoverPath: (path: string | null) => void): ReactNode[] {
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).filter(Boolean);
  return tokens.map((token, index) => {
    if (token.startsWith("**") && token.endsWith("**")) return <strong key={index}>{renderInline(token.slice(2, -2), files, onSelect, onHoverPath)}</strong>;
    const inlineCode = token.startsWith("`") && token.endsWith("`");
    const value = inlineCode ? token.slice(1, -1) : token;
    if (inlineCode) {
      const file = files.find((candidate) => candidate.path === value);
      if (file) return <button key={index} type="button" className="detail-explanation-link" title={file.path} onClick={() => onSelect(file.path)} onPointerEnter={() => onHoverPath(file.path)} onPointerLeave={() => onHoverPath(null)}><code>{file.path}</code></button>;
      return <code key={index}>{renderPaths(value, files, onSelect, onHoverPath)}</code>;
    }
    return <span key={index}>{renderPaths(value.replace(/[`*#]/g, ""), files, onSelect, onHoverPath)}</span>;
  });
}

function ExplanationText({ content, files, onSelect, onHoverPath }: { content: string; files: ParsedFile[]; onSelect: (path: string) => void; onHoverPath: (path: string | null) => void }) {
  const blocks = content.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  return <div className="detail-explanation-copy">{blocks.map((line, index) => {
    const bullet = line.match(/^[-*]\s+(.*)$/);
    return bullet
      ? <ul key={index}><li>{renderInline(bullet[1] ?? "", files, onSelect, onHoverPath)}</li></ul>
      : <p key={index}>{renderInline(line, files, onSelect, onHoverPath)}</p>;
  })}</div>;
}

function ReanalyseForm({ analysisId }: { analysisId: string }) {
  const [state, action, pending] = useActionState(rerunAnalysis, { error: null });
  return <form className="detail-reanalyse-form" action={action}><input type="hidden" name="analysisId" value={analysisId} /><button type="submit" disabled={pending}>{pending ? "Starting analysis…" : "Re-analyse repository"}</button>{state.error && <span role="alert">{state.error}</span>}</form>;
}

function fileName(path: string): string {
  return path.split("/").at(-1) ?? path;
}

function FileLink({ file, active, onSelect, onHoverPath }: { file: ParsedFile; active: boolean; onSelect: (path: string) => void; onHoverPath: (path: string | null) => void }) {
  return <button className={`detail-file-link${active ? " detail-file-active" : ""}`} type="button" title={file.path} onClick={() => onSelect(file.path)} onPointerEnter={() => onHoverPath(file.path)} onPointerLeave={() => onHoverPath(null)}><code>{file.path}</code><span>{file.fanIn}</span></button>;
}

export function DetailPane({ analysisId, tracingConfigured, data, selection, hoveredPath, onSelect, onHoverPath, onRole }: DetailPaneProps) {
  const [tab, setTab] = useState<"structure" | "explanation">("structure");
  const [openWalk, setOpenWalk] = useState<"blast" | "chain" | null>(null);
  const [explanations, setExplanations] = useState<Record<string, ExplainResult>>({});
  const [explainPending, setExplainPending] = useState(false);
  const modules = useMemo(() => foldModules(data.files, data.edges).modules, [data.edges, data.files]);
  const selectedFile = selection?.type === "file" ? data.files.find((file) => file.path === selection.id) : undefined;
  const selectedModule = selection?.type === "folder" ? modules.find((module) => module.id === selection.id) : undefined;
  const incoming = selectedFile ? data.edges.filter((edge) => edge.to === selectedFile.path).map((edge) => data.files.find((file) => file.path === edge.from)).filter((file): file is ParsedFile => file !== undefined) : [];
  const outgoing = selectedFile ? data.edges.filter((edge) => edge.from === selectedFile.path).map((edge) => data.files.find((file) => file.path === edge.to)).filter((file): file is ParsedFile => file !== undefined) : [];
  const importedMost = useMemo(() => [...data.files].filter((file) => file.fanIn > 0).sort((a, b) => b.fanIn - a.fanIn || a.path.localeCompare(b.path)).slice(0, 8), [data.files]);
  const startingFiles = useMemo(() => data.files.filter((file) => file.fanIn === 0).slice(0, 8), [data.files]);
  const blastRadius = useMemo(() => selectedFile ? walkDependencies(selectedFile.path, data.files, data.edges, "incoming") : [], [data.edges, data.files, selectedFile]);
  const dependencyChain = useMemo(() => selectedFile ? walkDependencies(selectedFile.path, data.files, data.edges, "outgoing") : [], [data.edges, data.files, selectedFile]);
  const insights = useMemo(() => buildInsights(data.files, data.edges), [data.edges, data.files]);
  const selectPath = (path: string): void => onSelect({ type: "file", id: path });
  const renderFiles = (files: ParsedFile[]) => files.length ? files.map((file) => <FileLink key={file.path} file={file} active={hoveredPath === file.path} onSelect={selectPath} onHoverPath={onHoverPath} />) : <p className="detail-muted">None</p>;
  const renderWalk = (paths: string[]) => renderFiles(paths.map((path) => data.files.find((file) => file.path === path)).filter((file): file is ParsedFile => file !== undefined));
  const roleCounts = selectedModule?.files.reduce((counts, file) => {
    const extension = file.path.split(".").at(-1) ?? "unknown";
    counts.set(extension, (counts.get(extension) ?? 0) + 1);
    return counts;
  }, new Map<string, number>());
  const explanationKey = selection ? `${selection.type}:${selection.id}` : null;
  const activeExplanation = explanationKey ? explanations[explanationKey] : undefined;
  const explain = async (): Promise<void> => {
    if (!selection || !explanationKey || explainPending) return;
    const files = selection.type === "file" ? selectedFile ? [selectedFile] : [] : selectedModule?.files ?? [];
    setExplainPending(true);
    const result = await explainSelection(analysisId, { type: selection.type, path: selection.id, files: files.map((file) => file.path) });
    setExplanations((current) => ({ ...current, [explanationKey]: result }));
    if (result.role && selectedFile) onRole(selectedFile.path, result.role);
    setExplainPending(false);
  };

  return <aside className="detail-rail preview-detail-rail" aria-label="Repository and file details">
    <div className="detail-tabs" role="tablist" aria-label="Detail view">
      <button type="button" role="tab" aria-selected={tab === "structure"} className={tab === "structure" ? "detail-tab active" : "detail-tab"} onClick={() => setTab("structure")}>Structure</button>
      <button type="button" role="tab" aria-selected={tab === "explanation"} className={tab === "explanation" ? "detail-tab active" : "detail-tab"} onClick={() => setTab("explanation")}>Explanation</button>
    </div>
    {tab === "explanation" ? <div className="detail-explanation">
      {!tracingConfigured && <p className="detail-tracing-status" role="status">Tracing is not configured. Add LANGSMITH_TRACING=true and LANGSMITH_API_KEY to .env.local.</p>}
      {!selection ? <p className="detail-muted">Select a file or folded folder to explain it.</p> : activeExplanation?.stale ? <><p className="detail-stale-message">{activeExplanation.staleReason ?? "This explanation is stale. Re-analyse the repository."}</p><ReanalyseForm analysisId={analysisId} /></> : activeExplanation?.error ? <><p className="detail-explanation-error" role="alert">{activeExplanation.error}</p><button type="button" className="detail-action" onClick={() => void explain()} disabled={explainPending}>{explainPending ? "Explaining…" : "Try again"}</button></> : activeExplanation?.content ? <><ExplanationText content={activeExplanation.content} files={data.files} onSelect={selectPath} onHoverPath={onHoverPath} /><p className="detail-explanation-meta">{activeExplanation.cached ? "Cached explanation" : "Explanation saved"}</p><button type="button" className="detail-action detail-explain-button" onClick={() => void explain()} disabled={explainPending}>{explainPending ? "Checking cache…" : "Explain again"}</button></> : <><p className="detail-muted">Explain {selection.type === "file" ? "this file" : "this folded folder"} from its stored source and direct dependencies.</p><button type="button" className="detail-action detail-explain-button" onClick={() => void explain()} disabled={explainPending}>{explainPending ? "Explaining…" : "Explain"}</button></>}
    </div> : <div className="detail-scroll">
      {selectedFile ? <>
        <h2 className="detail-title">{fileName(selectedFile.path)}</h2><p className="detail-path"><code>{selectedFile.path}</code></p>
        <dl className="detail-stats"><div><dt>Kind</dt><dd>{selectedFile.role ?? selectedFile.path.split(".").at(-1)?.toUpperCase() ?? "File"}</dd></div><div><dt>Lines</dt><dd>{selectedFile.lines}</dd></div><div><dt>Depends on</dt><dd>{outgoing.length}</dd></div><div><dt>Depended on by</dt><dd>{incoming.length}</dd></div></dl>
        <section className="detail-section"><h3>Depends on <span>{outgoing.length}</span></h3>{renderFiles(outgoing)}</section>
        <section className="detail-section"><h3>Depended on by <span>{incoming.length}</span></h3>{renderFiles(incoming)}</section>
        <section className="detail-section detail-graph-actions"><h3>Graph walks</h3>
          <button type="button" className="detail-action" onClick={() => setOpenWalk(openWalk === "blast" ? null : "blast")}>Blast radius <span>{blastRadius.length}</span></button>
          {openWalk === "blast" && renderWalk(blastRadius)}
          <button type="button" className="detail-action" onClick={() => setOpenWalk(openWalk === "chain" ? null : "chain")}>Dependency chain <span>{dependencyChain.length}</span></button>
          {openWalk === "chain" && renderWalk(dependencyChain)}
        </section>
      </> : selectedModule ? <>
        <h2 className="detail-title">{selectedModule.label}</h2><p className="detail-path"><code>{selectedModule.id}</code></p>
        <section className="detail-section"><h3>Files inside</h3>{[...(roleCounts ?? new Map())].sort(([a], [b]) => a.localeCompare(b)).map(([kind, count]) => <div className="detail-kind-count" key={kind}><span>{kind.toUpperCase()}</span><strong>{count}</strong></div>)}</section>
        <section className="detail-section"><h3>Files <span>{selectedModule.files.length}</span></h3>{renderFiles(selectedModule.files)}</section>
      </> : <>
        <h2 className="detail-title">{data.root.split(/[\\/]/).filter(Boolean).at(-1) ?? data.root}</h2>
        <p className="detail-path"><code>{data.root}</code></p>
        <dl className="detail-stats"><div><dt>Framework</dt><dd>Not detected</dd></div><div><dt>Files</dt><dd>{data.filesParsed}</dd></div><div><dt>Imports</dt><dd>{data.edges.length}</dd></div><div><dt>Routes</dt><dd>{data.files.filter((file) => file.role?.toLowerCase().includes("route")).length}</dd></div><div><dt>Unclassified</dt><dd>{data.files.filter((file) => file.role === null).length}</dd></div></dl>
        <section className="detail-section"><h3>Most imported</h3>{renderFiles(importedMost)}</section>
        <section className="detail-section"><h3>Start reading here</h3>{renderFiles(startingFiles)}</section>
        <details className="detail-section insights-panel"><summary>Insights <span>{insights.reduce((sum, insight) => sum + insight.files.length, 0)}</span></summary>
          {insights.map((insight) => <section className="insight-group" key={insight.kind}><h3>{insight.kind === "unimported" ? "Nothing imports" : insight.kind === "cycles" ? "Import cycles" : insight.kind === "high-fan-in" ? "Unusually imported" : "Over 500 lines"}<span>{insight.files.length}</span></h3><p>{insight.sentence}</p>{renderFiles(insight.files.map((path) => data.files.find((file) => file.path === path)).filter((file): file is ParsedFile => file !== undefined))}</section>)}
        </details>
      </>}
    </div>}
  </aside>;
}

export type { Selection };
