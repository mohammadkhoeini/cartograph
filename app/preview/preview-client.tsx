"use client";

import { useMemo, useState } from "react";
import type { ParseResult } from "@/lib/parser/types";
import { GraphCanvas } from "./graph-canvas";
import { DetailPane, type Selection } from "./detail-pane";

export function PreviewClient({ data, categories }: { data: ParseResult; categories: Array<{ extension: string; name: string; count: number }> }) {
  const [selection, setSelection] = useState<Selection>(null);
  const [hoveredPath, setHoveredPath] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const categoryPaths = useMemo(() => activeCategory === null ? null : new Set(data.files.filter((file) => file.path.endsWith(`.${activeCategory}`)).map((file) => file.path)), [activeCategory, data.files]);
  return <>
    <aside className="sidebar preview-sidebar" aria-label="File categories">
      <h1 className="side-heading">FILE CATEGORIES</h1>
      <ul className="category-list">
        {categories.map((category, index) => <li className="category-item" key={category.extension}>
          <span className={`category-swatch category-swatch-${index % 4}`} aria-hidden="true" />
          <button type="button" className={`category-filter${activeCategory === category.extension ? " active" : ""}`} aria-pressed={activeCategory === category.extension} onClick={() => setActiveCategory(activeCategory === category.extension ? null : category.extension)}>{category.name}</button>
          <span className="category-count">{category.count}</span>
        </li>)}
        {activeCategory !== null && <li><button type="button" className="category-clear" onClick={() => setActiveCategory(null)}>Clear filter</button></li>}
      </ul>
    </aside>
    <section className="canvas preview-canvas" aria-label="Repository map canvas">
      <div className="canvas-toolbar"><span className="crumb">repository map <span>/</span> {data.files.length} files{activeCategory ? ` / ${categories.find((category) => category.extension === activeCategory)?.name}` : ""}</span><span className="crumb">{activeCategory ? `${categoryPaths?.size ?? 0} matched` : ""}</span></div>
      <GraphCanvas files={data.files} edges={data.edges} selection={selection} hoveredPath={hoveredPath} activePaths={categoryPaths} onSelect={setSelection} onHoverPath={setHoveredPath} />
    </section>
    <DetailPane data={data} selection={selection} hoveredPath={hoveredPath} onSelect={setSelection} onHoverPath={setHoveredPath} />
  </>;
}
