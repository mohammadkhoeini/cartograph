import { readFile, writeFile } from "node:fs/promises";
import { parseRepository } from "./parse.ts";
import type { ParseResult } from "./types.ts";

const args = process.argv.slice(2);
const directory = args.find((arg) => !arg.startsWith("--"));
if (!directory) {
  console.error("Usage: pnpm parse <directory> [--out result.json]");
  process.exitCode = 1;
} else {
  const result = await parseRepository(directory);
  const outputIndex = args.indexOf("--out");
  if (outputIndex >= 0) {
    const outputPath = args[outputIndex + 1];
    if (!outputPath) throw new Error("--out needs a file path");
    await writeFile(outputPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
    const roundTrip: ParseResult = JSON.parse(await readFile(outputPath, "utf8")) as ParseResult;
    console.log(`Wrote and read ${roundTrip.files.length} files from ${outputPath}`);
  }
  console.log(`Files: ${result.filesFound} found, ${result.filesParsed} parsed, ${result.filesSkipped} skipped`);
  console.log(`Folders: ${new Set(result.files.map((file) => file.folder)).size}`);
  console.log(`Edges: ${result.edges.length}`);
  for (const kind of ["import", "re-export", "dynamic-import", "require"] as const) {
    const matches = result.imports.filter((item) => item.kind === kind);
    console.log(`${kind}: ${matches.length} found, ${matches.filter((item) => item.status === "resolved").length} resolved`);
  }
  console.log(`Coverage: ${result.imports.filter((item) => item.status === "outside").length} outside, ${result.imports.filter((item) => item.status === "excluded").length} excluded, ${result.imports.filter((item) => item.status === "unresolved").length} unresolved`);
  for (const skipped of result.skipped) console.log(`Skipped ${skipped.path}: ${skipped.reason}`);
  for (const item of result.imports.filter((entry) => entry.status !== "resolved")) console.log(`${item.status} ${item.importer} -> ${item.specifier}: ${item.reason}`);
}
