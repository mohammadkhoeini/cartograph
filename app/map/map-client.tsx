"use client";

import { useMemo, useState } from "react";
import type { ParseResult, ParsedFile } from "@/lib/parser/types";
import { frameworkCategories } from "@/lib/parser/taxonomy";
import { GraphCanvas } from "./graph-canvas";
import { DetailPane, type Selection } from "./detail-pane";

interface CoverageSummary {
  filesFound: number;
  filesParsed: number;
  filesSkipped: number;
  importsFound: number;
  importsResolved: number;
}

export function MapClient({ analysisId, tracingConfigured, data, coverage }: { analysisId: string; tracingConfigured: boolean; data: ParseResult; coverage: CoverageSummary }) {
  const [mapData, setMapData] = useState(data);
  const [selection, setSelection] = useState<Selection>(null);
  const [hoveredPath, setHoveredPath] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const categories = useMemo(() => (frameworkCategories[mapData.framework ?? "generic"] as readonly string[]).map((name) => ({ extension: name, name, count: mapData.files.filter((file) => file.role === name).length })), [mapData.files, mapData.framework]);
  const categoryPaths = useMemo(() => activeCategory === null ? null : new Set(mapData.files.filter((file) => file.role === activeCategory).map((file) => file.path)), [activeCategory, mapData.files]);
  const importPercent = coverage.importsFound > 0 ? Math.round(coverage.importsResolved / coverage.importsFound * 100) : null;
  const filePercent = coverage.filesFound > 0 ? Math.round(coverage.filesParsed / coverage.filesFound * 100) : null;
  const partial = coverage.filesFound === 0 || coverage.filesSkipped > 0 || (importPercent !== null && importPercent < 100);

  return <>
    <aside className="sidebar preview-sidebar" aria-label="File categories">
        <h1 className="side-heading">{mapData.framework ? mapData.framework.toUpperCase() : "FILE CATEGORIES"}</h1>
      <ul className="category-list">
        {categories.map((category, index) => <li className="category-item" key={category.extension}>
          <span className={`category-swatch category-swatch-${index % 4}`} aria-hidden="true" />
          <button type="button" className={`category-filter${activeCategory === category.extension ? " active" : ""}`} aria-pressed={activeCategory === category.extension} onClick={() => setActiveCategory(activeCategory === category.extension ? null : category.extension)}>{category.name}</button>
          <span className="category-count">{category.count}</span>
        </li>)}
        {activeCategory !== null && <li><button type="button" className="category-clear" onClick={() => setActiveCategory(null)}>Clear filter</button></li>}
      </ul>
      <h2 className="side-heading route-heading">ROUTES</h2>
      {mapData.routes.length === 0 ? <p className="route-empty">No exact routes found</p> : <table className="route-table"><thead><tr><th>Method</th><th>Path</th></tr></thead><tbody>{mapData.routes.map((route) => <tr key={`${route.file}:${route.method}:${route.path}`}><td>{route.method}</td><td title={route.file}>{route.path}</td></tr>)}</tbody></table>}
    </aside>
    <section className="canvas preview-canvas" aria-label="Repository map canvas">
      <div className="canvas-toolbar"><span className="crumb">repository map <span>/</span> {mapData.files.length} files{activeCategory ? ` / ${categories.find((category) => category.extension === activeCategory)?.name}` : ""}</span><span className="crumb">{activeCategory ? `${categoryPaths?.size ?? 0} matched` : ""}</span></div>
      <div className={`coverage-banner${partial ? " coverage-partial" : ""}`} role="status">
        {importPercent === null
          ? `${partial ? "Partial graph" : "Complete graph"} · ${filePercent === null ? "No supported source files found" : `${coverage.filesParsed}/${coverage.filesFound} files parsed (${filePercent}%)`} · no dependencies found${coverage.filesSkipped > 0 ? ` · ${coverage.filesSkipped} skipped` : ""}`
          : `${partial ? "Partial graph" : "Complete graph"} · ${coverage.importsResolved}/${coverage.importsFound} dependencies resolved (${importPercent}%) · ${coverage.filesSkipped} files skipped`}
      </div>
      <GraphCanvas files={mapData.files} edges={mapData.edges} selection={selection} hoveredPath={hoveredPath} activePaths={categoryPaths} onSelect={setSelection} onHoverPath={setHoveredPath} />
    </section>
    <DetailPane analysisId={analysisId} tracingConfigured={tracingConfigured} data={mapData} selection={selection} hoveredPath={hoveredPath} onSelect={setSelection} onHoverPath={setHoveredPath} onRole={(filePath, role) => setMapData((current) => ({ ...current, files: current.files.map((file): ParsedFile => file.path === filePath ? { ...file, role } : file) }))} />
  </>;
}
