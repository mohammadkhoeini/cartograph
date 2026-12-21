import type { DependencyEdge, ParsedFile } from "@/lib/parser/types";

export interface FoldedModule {
  id: string;
  label: string;
  files: ParsedFile[];
  fanIn: number;
  fanOut: number;
}

export interface FoldedGraph {
  threshold: number;
  modules: FoldedModule[];
  edges: DependencyEdge[];
}

function parentOf(folder: string): string | null {
  if (folder === ".") return null;
  if (!folder.includes("/")) return ".";
  const parent = folder.slice(0, folder.lastIndexOf("/"));
  return parent || ".";
}

function ancestors(folder: string): string[] {
  const result = [folder];
  let current = folder;
  while (current !== ".") {
    current = parentOf(current) ?? ".";
    result.push(current);
  }
  return result;
}

function labelsFor(folders: string[]): Map<string, string> {
  const labels = new Map<string, string>();
  for (const folder of folders) {
    const segments = folder === "." ? ["." ] : folder.split("/");
    let label = segments.at(-1) ?? folder;
    for (let length = 2; new Set([...labels.values(), label]).size < labels.size + 1 && length <= segments.length; length += 1) {
      label = segments.slice(-length).join("/");
    }
    labels.set(folder, label);
  }
  // Resolve any remaining collisions in a stable way with the full folder path.
  for (const [folder, label] of labels) {
    if ([...labels.values()].filter((candidate) => candidate === label).length > 1) labels.set(folder, folder);
  }
  return labels;
}

export function foldModules(files: ParsedFile[], sourceEdges: DependencyEdge[]): FoldedGraph {
  const folders = new Set<string>(["."]);
  const filesByFolder = new Map<string, ParsedFile[]>();
  for (const file of files) {
    const direct = filesByFolder.get(file.folder) ?? [];
    direct.push(file);
    filesByFolder.set(file.folder, direct);
    for (const folder of ancestors(file.folder)) folders.add(folder);
  }
  const orderedFolders = [...folders].sort((a, b) => b.split("/").length - a.split("/").length || a.localeCompare(b));
  const folderFiles = new Map([...folders].map((folder) => [folder, files.filter((file) => file.folder === folder)]));
  const totalFiles = files.length;
  const targetNodeCount = Math.min(23, Math.max(1, Math.ceil(totalFiles / 10)));
  let chosenThreshold = 2;
  let owners = new Map<string, string>();

  for (let threshold = 2; threshold <= Math.max(2, totalFiles); threshold += 1) {
    const parent = new Map([...folders].map((folder) => [folder, folder]));
    const groupCounts = new Map([...folders].map((folder) => [folder, folderFiles.get(folder)?.length ?? 0]));
    const find = (folder: string): string => {
      const current = parent.get(folder) ?? folder;
      if (current === folder) return folder;
      const root = find(current);
      parent.set(folder, root);
      return root;
    };
    for (const folder of orderedFolders) {
      if (folder === ".") continue;
      const group = find(folder);
      const parentFolder = parentOf(folder);
      if (!parentFolder) continue;
      const parentGroup = find(parentFolder);
      if (group !== parentGroup && (groupCounts.get(group) ?? 0) < threshold) {
        parent.set(group, parentGroup);
        groupCounts.set(parentGroup, (groupCounts.get(parentGroup) ?? 0) + (groupCounts.get(group) ?? 0));
      }
    }
    const nextOwners = new Map(files.map((file) => [file.path, find(file.folder)]));
    const count = new Set(nextOwners.values()).size;
    chosenThreshold = threshold;
    owners = nextOwners;
    if (count <= targetNodeCount) break;
  }

  const grouped = new Map<string, ParsedFile[]>();
  for (const file of files) {
    const owner = owners.get(file.path) ?? file.folder;
    grouped.set(owner, [...(grouped.get(owner) ?? []), file]);
  }
  const ids = [...grouped.keys()].sort((a, b) => a.localeCompare(b));
  const labels = labelsFor(ids);
  const modules = ids.map((id) => {
    const moduleFiles = grouped.get(id) ?? [];
    return {
      id,
      label: labels.get(id) ?? id,
      files: moduleFiles,
      fanIn: moduleFiles.reduce((sum, file) => sum + file.fanIn, 0),
      fanOut: moduleFiles.reduce((sum, file) => sum + file.fanOut, 0),
    };
  });
  const moduleForFile = new Map<string, string>();
  for (const foldedModule of modules) for (const file of foldedModule.files) moduleForFile.set(file.path, foldedModule.id);
  const edgeMap = new Map<string, DependencyEdge>();
  for (const edge of sourceEdges) {
    const from = moduleForFile.get(edge.from);
    const to = moduleForFile.get(edge.to);
    if (from && to && from !== to) edgeMap.set(`${from}\0${to}`, { from, to });
  }
  return { threshold: chosenThreshold, modules, edges: [...edgeMap.values()] };
}
