"use client";

import { useMemo, useState } from "react";
import type { ParseResult, ParsedFile } from "@/lib/parser/types";
import { foldModules } from "./folding";
import { buildInsights, walkDependencies } from "@/lib/graph/analysis";

type Selection = { type: "file" | "folder"; id: string } | null;

interface DetailPaneProps {
  data: ParseResult;
  selection: Selection;
  hoveredPath: string | null;
  onSelect: (selection: Selection) => void;
  onHoverPath: (path: string | null) => void;
}

function fileName(path: string): string {
  return path.split("/").at(-1) ?? path;
}

function FileLink({ file, active, onSelect, onHoverPath }: { file: ParsedFile; active: boolean; onSelect: (path: string) => void; onHoverPath: (path: string | null) => void }) {
  return <button className={`detail-file-link${active ? " detail-file-active" : ""}`} type="button" title={file.path} onClick={() => onSelect(file.path)} onPointerEnter={() => onHoverPath(file.path)} onPointerLeave={() => onHoverPath(null)}><code>{file.path}</code><span>{file.fanIn}</span></button>;
}

export function DetailPane({ data, selection, hoveredPath, onSelect, onHoverPath }: DetailPaneProps) {
  const [tab, setTab] = useState<"structure" | "explanation">("structure");
  const [openWalk, setOpenWalk] = useState<"blast" | "chain" | null>(null);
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

  return <aside className="detail-rail preview-detail-rail" aria-label="Repository and file details">
    <div className="detail-tabs" role="tablist" aria-label="Detail view">
      <button type="button" role="tab" aria-selected={tab === "structure"} className={tab === "structure" ? "detail-tab active" : "detail-tab"} onClick={() => setTab("structure")}>Structure</button>
      <button type="button" role="tab" aria-selected={tab === "explanation"} className={tab === "explanation" ? "detail-tab active" : "detail-tab"} onClick={() => setTab("explanation")}>Explanation</button>
    </div>
    {tab === "explanation" ? <div className="detail-explanation"><p>Explanations will appear here when available.</p></div> : <div className="detail-scroll">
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
