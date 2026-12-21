import type { DependencyEdge, ParsedFile } from "@/lib/parser/types";

export type InsightKind = "unimported" | "cycles" | "high-fan-in" | "long-files";

export interface Insight {
  kind: InsightKind;
  files: string[];
  sentence: string;
}

export function walkDependencies(filePath: string, files: ParsedFile[], edges: DependencyEdge[], direction: "outgoing" | "incoming", depth = 2): string[] {
  const known = new Set(files.map((file) => file.path));
  if (!known.has(filePath) || depth < 1) return [];
  const reached = new Set<string>();
  let frontier = new Set([filePath]);
  for (let level = 0; level < depth; level += 1) {
    const next = new Set<string>();
    for (const edge of edges) {
      const from = direction === "outgoing" ? edge.from : edge.to;
      const to = direction === "outgoing" ? edge.to : edge.from;
      if (frontier.has(from) && known.has(to) && to !== filePath && !reached.has(to)) next.add(to);
    }
    for (const path of next) reached.add(path);
    frontier = next;
    if (frontier.size === 0) break;
  }
  return [...reached].sort();
}

function isFrameworkEntry(path: string): boolean {
  const normalized = path.replaceAll("\\", "/");
  const name = normalized.split("/").at(-1)?.replace(/\.[^.]+$/, "") ?? "";
  const isPagesFile = /(^|\/)pages\//.test(normalized);
  const isAppEntry = /(^|\/)app\//.test(normalized) && /^(page|layout|route|default|loading|error|not-found|template)$/.test(name);
  return isPagesFile || isAppEntry
    || /(^|\/)(middleware|instrumentation)(\.[^.]+)?$/.test(normalized)
    || /(^|\/)[^/]*config(?:\.[^/]+)?$/.test(normalized);
}

function findCycles(files: ParsedFile[], edges: DependencyEdge[]): string[][] {
  const adjacency = new Map(files.map((file) => [file.path, [] as string[]]));
  for (const edge of edges) if (adjacency.has(edge.from) && adjacency.has(edge.to)) adjacency.get(edge.from)?.push(edge.to);
  const visited = new Set<string>();
  const order: string[] = [];
  for (const file of files) {
    if (visited.has(file.path)) continue;
    const stack: Array<{ path: string; index: number }> = [{ path: file.path, index: 0 }];
    visited.add(file.path);
    while (stack.length) {
      const frame = stack.at(-1);
      if (!frame) break;
      const neighbours = adjacency.get(frame.path) ?? [];
      if (frame.index < neighbours.length) {
        const next = neighbours[frame.index++];
        if (next && !visited.has(next)) { visited.add(next); stack.push({ path: next, index: 0 }); }
      } else { order.push(frame.path); stack.pop(); }
    }
  }
  const reverse = new Map(files.map((file) => [file.path, [] as string[]]));
  for (const [from, targets] of adjacency) for (const to of targets) reverse.get(to)?.push(from);
  const assigned = new Set<string>();
  const cycles: string[][] = [];
  for (const start of order.reverse()) {
    if (assigned.has(start)) continue;
    const component: string[] = [];
    const stack = [start]; assigned.add(start);
    while (stack.length) {
      const path = stack.pop();
      if (!path) continue;
      component.push(path);
      for (const next of reverse.get(path) ?? []) if (!assigned.has(next)) { assigned.add(next); stack.push(next); }
    }
    const selfLoop = (adjacency.get(start) ?? []).includes(start);
    if (component.length > 1 || selfLoop) cycles.push(component.sort());
  }
  return cycles.sort((a, b) => a[0]?.localeCompare(b[0] ?? "") ?? 0);
}

export function buildInsights(files: ParsedFile[], edges: DependencyEdge[]): Insight[] {
  const unimported = files.filter((file) => file.fanIn === 0 && !isFrameworkEntry(file.path)).map((file) => file.path).sort();
  const cycles = findCycles(files, edges).flat();
  const fanInValues = files.map((file) => file.fanIn).sort((a, b) => a - b);
  const median = fanInValues[Math.floor(fanInValues.length / 2)] ?? 0;
  const highFanIn = files.filter((file) => file.fanIn >= Math.max(5, median * 3) && file.fanIn > 0).map((file) => file.path).sort();
  const longFiles = files.filter((file) => file.lines > 500).map((file) => file.path).sort();
  return [
    { kind: "unimported", files: unimported, sentence: "These files have no incoming imports and are not recognized framework entry points." },
    { kind: "cycles", files: cycles, sentence: "These files belong to an import cycle." },
    { kind: "high-fan-in", files: highFanIn, sentence: "These files are imported by an unusually large number of files." },
    { kind: "long-files", files: longFiles, sentence: "These files are over 500 lines long." },
  ];
}
