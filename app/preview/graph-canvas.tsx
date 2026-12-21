"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { DependencyEdge, ParsedFile } from "@/lib/parser/types";
import { foldModules, type FoldedModule } from "./folding";

interface GraphCanvasProps {
  files: ParsedFile[];
  edges: DependencyEdge[];
  selection: { type: "file" | "folder"; id: string } | null;
  hoveredPath: string | null;
  activePaths: Set<string> | null;
  onSelect: (selection: { type: "file" | "folder"; id: string } | null) => void;
  onHoverPath: (path: string | null) => void;
}

interface PositionedModule {
  module: FoldedModule;
  x: number;
  y: number;
  width: number;
  height: number;
  expanded: boolean;
}

interface DisplayEdge extends DependencyEdge {
  fileLevel: boolean;
}

const visibleFileLimit = 5;
const headerHeight = 48;
const rowHeight = 29;

function nodeWidth(label: string): number {
  return Math.min(290, Math.max(190, label.length * 8 + 42));
}

function nodeHeight(module: FoldedModule, expanded: boolean): number {
  if (!expanded) return 68 + Math.min(100, module.fanIn * 2.2);
  return headerHeight + Math.min(module.files.length, visibleFileLimit) * rowHeight + (module.files.length > visibleFileLimit ? 38 : 8);
}

function folderDepth(path: string): number {
  return path === "." ? 0 : path.split("/").length;
}

function parentFolder(path: string): string {
  if (path === "." || !path.includes("/")) return ".";
  return path.slice(0, path.lastIndexOf("/"));
}

function layoutModules(modules: FoldedModule[], expandedId: string | null): PositionedModule[] {
  const columns = new Map<number, FoldedModule[]>();
  for (const foldedModule of modules) {
    const depth = folderDepth(foldedModule.id);
    columns.set(depth, [...(columns.get(depth) ?? []), foldedModule]);
  }
  const positioned: PositionedModule[] = [];
  for (const [depth, column] of [...columns].sort(([a], [b]) => a - b)) {
    const ordered = column.slice().sort((a, b) => parentFolder(a.id).localeCompare(parentFolder(b.id)) || a.label.localeCompare(b.label));
    const heights = ordered.map((foldedModule) => nodeHeight(foldedModule, foldedModule.id === expandedId));
    const gaps = ordered.map((foldedModule, index) => index === 0 ? 0 : parentFolder(foldedModule.id) === parentFolder(ordered[index - 1].id) ? 18 : 38);
    const columnHeight = heights.reduce((total, height, index) => total + height + gaps[index], 0);
    let y = 52 + Math.max(0, (920 - 104 - columnHeight) / 2);
    for (const [index, foldedModule] of ordered.entries()) {
      y += gaps[index];
      const height = heights[index];
      positioned.push({ module: foldedModule, x: 56 + depth * 350, y, width: nodeWidth(foldedModule.label), height, expanded: foldedModule.id === expandedId });
      y += height;
    }
  }
  return positioned;
}

function fileY(node: PositionedModule, filePath: string, offset: number): number | null {
  if (!node.expanded) return null;
  const index = node.module.files.slice(offset, offset + visibleFileLimit).findIndex((file) => file.path === filePath);
  return index < 0 ? null : node.y + headerHeight + index * rowHeight + rowHeight / 2;
}

function fileLabel(file: ParsedFile, module: FoldedModule): string {
  const name = file.path.split("/").at(-1) ?? file.path;
  return module.files.filter((candidate) => candidate.path.split("/").at(-1) === name).length === 1 ? name : file.path;
}

function shortLabel(label: string, maxCharacters: number): string {
  if (label.length <= maxCharacters) return label;
  return `${label.slice(0, Math.max(1, maxCharacters - 1))}…`;
}

export function GraphCanvas({ files, edges, selection, hoveredPath, activePaths, onSelect, onHoverPath }: GraphCanvasProps) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const panStart = useRef<{ pointerX: number; pointerY: number; x: number; y: number } | null>(null);
  const panPreview = useRef<{ x: number; y: number } | null>(null);
  const pendingViewBox = useRef<string | null>(null);
  const panFrame = useRef<number | null>(null);
  const graph = useMemo(() => foldModules(files, edges), [files, edges]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedOffset, setExpandedOffset] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const handleFullscreenChange = (): void => setIsFullscreen(document.fullscreenElement === canvasRef.current);
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  useEffect(() => {
    const handleZoomKey = (event: KeyboardEvent): void => {
      if (!event.ctrlKey && !event.metaKey) return;
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setZoom((current) => Math.min(8, Number((current * 1.25).toFixed(2))));
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        setZoom((current) => Math.max(0.25, Number((current / 1.25).toFixed(2))));
      } else if (event.key === "0") {
        event.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
    };
    window.addEventListener("keydown", handleZoomKey);
    return () => window.removeEventListener("keydown", handleZoomKey);
  }, []);

  const nodes = useMemo(() => layoutModules(graph.modules, expandedId), [expandedId, graph.modules]);
  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.module.id, node])), [nodes]);
  const moduleForFile = useMemo(() => {
    const result = new Map<string, FoldedModule>();
    for (const foldedModule of graph.modules) for (const file of foldedModule.files) result.set(file.path, foldedModule);
    return result;
  }, [graph.modules]);
  const moduleById = useMemo(() => new Map(graph.modules.map((foldedModule) => [foldedModule.id, foldedModule])), [graph.modules]);
  const expandedModule = expandedId ? moduleById.get(expandedId) : undefined;
  const effectiveExpandedOffset = Math.min(expandedOffset, Math.max(0, (expandedModule?.files.length ?? 0) - visibleFileLimit));

  useEffect(() => {
    if (selection?.type !== "file") return;
    const owner = moduleForFile.get(selection.id);
    if (!owner) return;
    const frame = window.requestAnimationFrame(() => {
      setExpandedId(owner.id);
      setExpandedOffset(Math.min(Math.max(0, owner.files.findIndex((file) => file.path === selection.id) - 2), Math.max(0, owner.files.length - visibleFileLimit)));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [moduleForFile, selection]);
  const displayEdges = useMemo<DisplayEdge[]>(() => {
    if (!expandedId) return graph.edges.map((edge) => ({ ...edge, fileLevel: false }));
    const collapsed = graph.edges
      .filter((edge) => edge.from !== expandedId && edge.to !== expandedId)
      .map((edge) => ({ ...edge, fileLevel: false }));
    const openedPanelEdges = edges
      .filter((edge) => moduleForFile.get(edge.from)?.id === expandedId || moduleForFile.get(edge.to)?.id === expandedId)
      .map((edge) => ({ ...edge, fileLevel: true }));
    return [...collapsed, ...openedPanelEdges];
  }, [edges, expandedId, graph.edges, moduleForFile]);

  const selectedPaths = useMemo(() => {
    if (selection?.type === "folder") return graph.modules.find((module) => module.id === selection.id)?.files.map((file) => file.path) ?? [];
    return selection?.type === "file" ? [selection.id] : [];
  }, [graph.modules, selection]);
  const relatedPaths = useMemo(() => {
    const paths = new Set(selectedPaths);
    for (const edge of edges) {
      if (selectedPaths.includes(edge.from)) paths.add(edge.to);
      if (selectedPaths.includes(edge.to)) paths.add(edge.from);
    }
    return paths;
  }, [edges, selectedPaths]);

  const canvasWidth = Math.max(1100, ...nodes.map((node) => node.x + node.width + 56));
  const canvasHeight = Math.max(920, ...nodes.map((node) => node.y + node.height + 52));
  const viewWidth = canvasWidth / zoom;
  const viewHeight = canvasHeight / zoom;
  const viewX = (canvasWidth - viewWidth) / 2 + pan.x;
  const viewY = (canvasHeight - viewHeight) / 2 + pan.y;

  useEffect(() => {
    if (!expandedId) return;
    const openedNode = nodes.find((node) => node.module.id === expandedId);
    if (!openedNode) return;
    const margin = 28;
    const fitZoom = Math.min(canvasWidth / (openedNode.width + margin * 2), canvasHeight / (openedNode.height + margin * 2));
    const frame = window.requestAnimationFrame(() => {
      setZoom((current) => Math.min(current, fitZoom));
      setPan({ x: openedNode.x + openedNode.width / 2 - canvasWidth / 2, y: openedNode.y + openedNode.height / 2 - canvasHeight / 2 });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [canvasHeight, canvasWidth, expandedId, nodes]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const svg = svgRef.current;
    if (!canvas || !svg) return;
    const handleWheel = (event: WheelEvent): void => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const rect = svg.getBoundingClientRect();
        const horizontalAnchor = (event.clientX - rect.left) / rect.width;
        const verticalAnchor = (event.clientY - rect.top) / rect.height;
        const anchorX = viewX + horizontalAnchor * viewWidth;
        const anchorY = viewY + verticalAnchor * viewHeight;
        const nextZoom = Math.max(0.25, Math.min(8, zoom * (event.deltaY < 0 ? 1.12 : 1 / 1.12)));
        const nextWidth = canvasWidth / nextZoom;
        const nextHeight = canvasHeight / nextZoom;
        setZoom(nextZoom);
        setPan({
          x: anchorX - horizontalAnchor * nextWidth - (canvasWidth - nextWidth) / 2,
          y: anchorY - verticalAnchor * nextHeight - (canvasHeight - nextHeight) / 2,
        });
        return;
      }
      const scrollGroup = event.target instanceof Element ? event.target.closest<SVGGElement>("[data-module-scroll]") : null;
      const moduleId = scrollGroup?.dataset.moduleScroll;
      const openModule = moduleId ? moduleById.get(moduleId) : undefined;
      if (!openModule || openModule.files.length <= visibleFileLimit) return;
      event.preventDefault();
      const maxOffset = openModule.files.length - visibleFileLimit;
      const amount = Math.abs(event.deltaY) > 100 ? 3 : 1;
      setExpandedOffset((current) => Math.max(0, Math.min(maxOffset, current + Math.sign(event.deltaY) * amount)));
    };
    canvas.addEventListener("wheel", handleWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", handleWheel);
  }, [canvasHeight, canvasWidth, moduleById, viewHeight, viewWidth, viewX, viewY, zoom]);
  const toggleModule = (id: string): void => {
    setExpandedId((current) => current === id ? null : id);
    setExpandedOffset(0);
  };
  const selectModule = (id: string): void => {
    onSelect({ type: "folder", id });
  };
  const selectFile = (path: string): void => {
    onSelect(selection?.type === "file" && selection.id === path ? null : { type: "file", id: path });
  };
  const toggleFullscreen = (): void => {
    if (document.fullscreenElement === canvasRef.current) void document.exitFullscreen();
    else void canvasRef.current?.requestFullscreen();
  };
  const handlePanStart = (event: React.PointerEvent<SVGSVGElement>): void => {
    if (event.target !== event.currentTarget || event.button !== 0) return;
    panStart.current = { pointerX: event.clientX, pointerY: event.clientY, x: pan.x, y: pan.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const handlePanMove = (event: React.PointerEvent<SVGSVGElement>): void => {
    if (!panStart.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const start = panStart.current;
    const nextPan = {
      x: start.x - (event.clientX - start.pointerX) * viewWidth / rect.width,
      y: start.y - (event.clientY - start.pointerY) * viewHeight / rect.height,
    };
    panPreview.current = nextPan;
    pendingViewBox.current = `${(canvasWidth - viewWidth) / 2 + nextPan.x} ${(canvasHeight - viewHeight) / 2 + nextPan.y} ${viewWidth} ${viewHeight}`;
    if (panFrame.current === null) {
      panFrame.current = window.requestAnimationFrame(() => {
        if (pendingViewBox.current) svgRef.current?.setAttribute("viewBox", pendingViewBox.current);
        panFrame.current = null;
      });
    }
  };
  const stopPan = (): void => {
    panStart.current = null;
    if (panPreview.current) setPan(panPreview.current);
    panPreview.current = null;
    pendingViewBox.current = null;
    if (panFrame.current !== null) window.cancelAnimationFrame(panFrame.current);
    panFrame.current = null;
  };

  return (
    <div className="map-canvas" aria-label="Dependency map" ref={canvasRef}>
      <div className="map-zoom-controls" role="group" aria-label="Map zoom controls">
        <button type="button" aria-label="Zoom out" title="Zoom out (Ctrl/⌘−)" disabled={zoom <= 0.25} onClick={() => setZoom((current) => Math.max(0.25, Number((current / 1.25).toFixed(2))))}>−</button>
        <button className="map-zoom-level" type="button" aria-label="Reset zoom" title="Reset zoom (Ctrl/⌘0)" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}>{Math.round(zoom * 100)}%</button>
        <button type="button" aria-label="Zoom in" title="Zoom in (Ctrl/⌘+)" disabled={zoom >= 8} onClick={() => setZoom((current) => Math.min(8, Number((current * 1.25).toFixed(2))))}>+</button>
        <button className="map-fullscreen-button" type="button" aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"} title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"} onClick={toggleFullscreen}>{isFullscreen ? "↙" : "↗"}</button>
      </div>
      <div className="map-direction-legend" aria-label="Selected connection colors">
        <span><i className="map-direction-swatch map-direction-in" />IN</span>
        <span><i className="map-direction-swatch map-direction-out" />OUT</span>
      </div>
      <svg ref={svgRef} className="map-svg" viewBox={`${viewX} ${viewY} ${viewWidth} ${viewHeight}`} role="img" aria-label="Repository dependency map" onPointerDown={handlePanStart} onPointerMove={handlePanMove} onPointerUp={stopPan} onPointerCancel={stopPan}>
        <defs>
          <marker id="map-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto" markerUnits="strokeWidth">
            <path d="M0,0 L7,3.5 L0,7 z" fill="#8792a2" />
          </marker>
          <marker id="map-arrow-outgoing" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto" markerUnits="strokeWidth">
            <path d="M0,0 L7,3.5 L0,7 z" fill="#c28a37" />
          </marker>
          <marker id="map-arrow-incoming" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto" markerUnits="strokeWidth">
            <path d="M0,0 L7,3.5 L0,7 z" fill="#4a9b79" />
          </marker>
        </defs>
        <g className="map-edges">
          {displayEdges.map((edge) => {
            const sourceModule = edge.fileLevel ? moduleForFile.get(edge.from) : moduleById.get(edge.from);
            const targetModule = edge.fileLevel ? moduleForFile.get(edge.to) : moduleById.get(edge.to);
            const source = sourceModule ? nodeById.get(sourceModule.id) : undefined;
            const target = targetModule ? nodeById.get(targetModule.id) : undefined;
            if (!sourceModule || !targetModule || !source || !target) return null;
            const sy = edge.fileLevel ? fileY(source, edge.from, effectiveExpandedOffset) ?? source.y + source.height / 2 : source.y + source.height / 2;
            const ty = edge.fileLevel ? fileY(target, edge.to, effectiveExpandedOffset) ?? target.y + target.height / 2 : target.y + target.height / 2;
            const sx = source.x + source.width;
            const tx = target.x;
            const bend = Math.max(36, Math.abs(tx - sx) * 0.42);
            const selectedModuleOwner = selection?.type === "file" ? moduleForFile.get(selection.id)?.id : selection?.type === "folder" ? selection.id : null;
            const fromSelected = edge.fileLevel ? selectedPaths.includes(edge.from) : sourceModule.id === selectedModuleOwner;
            const toSelected = edge.fileLevel ? selectedPaths.includes(edge.to) : targetModule.id === selectedModuleOwner;
            const related = selectedPaths.length === 0 || fromSelected || toSelected;
            const sourceMatches = edge.fileLevel ? activePaths?.has(edge.from) : sourceModule?.files.some((file) => activePaths?.has(file.path));
            const targetMatches = edge.fileLevel ? activePaths?.has(edge.to) : targetModule?.files.some((file) => activePaths?.has(file.path));
            const inCategory = activePaths === null || Boolean(sourceMatches && targetMatches);
            const direction = selectedPaths.length === 0 || fromSelected === toSelected ? "" : fromSelected ? " map-edge-outgoing" : " map-edge-incoming";
            const arrow = fromSelected && !toSelected ? "map-arrow-outgoing" : toSelected && !fromSelected ? "map-arrow-incoming" : "map-arrow";
            return <path key={`${edge.fileLevel ? "file" : "module"}\0${edge.from}\0${edge.to}`} className={`${related && inCategory ? "map-edge" : "map-edge map-edge-dim"}${direction}`} d={`M ${sx} ${sy} C ${sx + bend} ${sy}, ${tx - bend} ${ty}, ${tx} ${ty}`} markerEnd={`url(#${arrow})`} />;
          })}
        </g>
        <g className="map-nodes">
          {nodes.map(({ module, x, y, width, height, expanded }) => {
            const focused = (selectedPaths.length === 0 || module.files.some((file) => relatedPaths.has(file.path))) && (activePaths === null || module.files.some((file) => activePaths.has(file.path)));
            const offset = expanded ? effectiveExpandedOffset : 0;
            const visibleFiles = module.files.slice(offset, offset + visibleFileLimit);
            const hovered = hoveredPath ? module.files.some((file) => file.path === hoveredPath) : false;
            return <g key={module.id} className={`map-node${focused ? "" : " map-node-dim"}${expanded ? " map-node-expanded" : ""}${hovered ? " map-node-hovered" : ""}`}>
              <rect className="map-node-shell" x={x} y={y} width={width} height={height} rx="4" />
              <g className="map-node-header" role="button" tabIndex={0} aria-label={`${expanded ? "Close" : "Open"} ${module.label}, ${module.files.length} files`} onPointerEnter={() => onHoverPath(module.files[0]?.path ?? null)} onPointerLeave={() => onHoverPath(null)} onClick={() => { toggleModule(module.id); selectModule(module.id); }} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggleModule(module.id); selectModule(module.id); } }}>
                <rect className="map-header-hit" x={x + 1} y={y + 1} width={width - 2} height={expanded ? headerHeight - 1 : height - 2} rx="3" />
                <text className="map-title" x={x + 12} y={y + 20}><title>{module.label}</title>{shortLabel(module.label, Math.floor((width - 115) / 7.2))}</text>
                <text className="map-count" x={x + 12} y={y + 37}>{activePaths === null ? `${module.files.length} files` : `${module.files.filter((file) => activePaths.has(file.path)).length} / ${module.files.length} matched`}</text>
                <text className="map-degree" x={x + width - 12} y={y + 20} textAnchor="end">in {module.fanIn} / out {module.fanOut}</text>
                {!expanded && <text className="map-dependent-count" x={x + width - 12} y={y + height - 10} textAnchor="end">{module.fanIn} dependents</text>}
              </g>
              {expanded && <>
                <line className="map-node-rule" x1={x} y1={y + headerHeight} x2={x + width} y2={y + headerHeight} />
                <g data-module-scroll={module.id} aria-label={`Scrollable files in ${module.label}`}>
                {visibleFiles.map((file, index) => {
                  const rowY = y + headerHeight + index * rowHeight;
                  return <g key={file.path} className={`map-file-row${selection?.type === "file" && selection.id === file.path ? " map-file-selected" : ""}${hoveredPath === file.path ? " map-file-hovered" : ""}`} role="button" tabIndex={0} aria-label={`Select ${file.path}`} onPointerEnter={() => onHoverPath(file.path)} onPointerLeave={() => onHoverPath(null)} onClick={() => selectFile(file.path)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectFile(file.path); } }}>
                    <rect className="map-file-hit" x={x + 1} y={rowY} width={width - 2} height={rowHeight} />
                    <text className="map-file-label" x={x + 11} y={rowY + 19}><title>{file.path}</title>{shortLabel(fileLabel(file, module), Math.floor((width - 70) / 6))}</text>
                    <text className="map-file-degree" x={x + width - 10} y={rowY + 18} textAnchor="end">{file.fanIn} ↓</text>
                  </g>;
                })}
                {module.files.length > visibleFileLimit && <>
                  <text className="map-overflow" x={x + 11} y={y + height - 13}>{offset + 1}–{Math.min(offset + visibleFileLimit, module.files.length)} of {module.files.length} · scroll</text>
                  <rect className="map-scroll-track" x={x + width - 6} y={y + headerHeight + 3} width="3" height={visibleFileLimit * rowHeight - 6} rx="1.5" />
                  <rect className="map-scroll-thumb" x={x + width - 6} y={y + headerHeight + 3 + (offset / (module.files.length - visibleFileLimit)) * Math.max(0, visibleFileLimit * rowHeight - 18)} width="3" height={12} rx="1.5" />
                </>}
                </g>
              </>}
            </g>;
          })}
        </g>
      </svg>
    </div>
  );
}
