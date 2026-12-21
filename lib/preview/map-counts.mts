import { readFile } from "node:fs/promises";
import path from "node:path";
import type { ParseResult } from "../parser/types.ts";
import { foldModules } from "../../app/map/folding.ts";

const input = process.argv[2];
if (!input) {
  console.error("Usage: pnpm map-counts <parser-output.json>");
  process.exitCode = 1;
} else {
  const snapshotPath = path.resolve(process.cwd(), input);
  const snapshot = JSON.parse(await readFile(snapshotPath, "utf8")) as ParseResult;
  const graph = foldModules(snapshot.files, snapshot.edges);
  const moduleIds = new Set(graph.modules.map((moduleNode) => moduleNode.id));
  const invalidEdges = graph.edges.filter((edge) => !moduleIds.has(edge.from) || !moduleIds.has(edge.to));

  console.log(`Parsed files: ${snapshot.filesParsed}`);
  console.log(`Parser output: ${path.relative(process.cwd(), snapshotPath)}`);
  console.log(`Folding threshold: ${graph.threshold}`);
  console.log(`Map nodes: ${graph.modules.length}`);
  console.log(`Files per node: ${graph.modules.map((moduleNode) => moduleNode.files.length).join(", ")}`);
  console.log(`Map edges: ${graph.edges.length}`);
  console.log(`Edges with missing endpoints: ${invalidEdges.length}`);
}
