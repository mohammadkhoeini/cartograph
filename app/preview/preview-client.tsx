"use client";

import { useState } from "react";
import type { ParseResult } from "@/lib/parser/types";
import { GraphCanvas } from "./graph-canvas";
import { DetailPane, type Selection } from "./detail-pane";

export function PreviewClient({ data }: { data: ParseResult }) {
  const [selection, setSelection] = useState<Selection>(null);
  const [hoveredPath, setHoveredPath] = useState<string | null>(null);
  return <>
    <section className="canvas preview-canvas" aria-label="Repository map canvas">
      <div className="canvas-toolbar"><span className="crumb">repository map <span>/</span> {data.files.length} files</span></div>
      <GraphCanvas files={data.files} edges={data.edges} selection={selection} hoveredPath={hoveredPath} onSelect={setSelection} onHoverPath={setHoveredPath} />
    </section>
    <DetailPane data={data} selection={selection} hoveredPath={hoveredPath} onSelect={setSelection} onHoverPath={setHoveredPath} />
  </>;
}
