export interface InventedPathResult {
  explanationCount: number;
  checkedPathCount: number;
  inventedPaths: Array<{ explanation: string; path: string }>;
  score: number;
}

const pathToken = /(?:^|[\s("'`])([\w.@-]+(?:\/[\w.@-]+)*\.[A-Za-z0-9]+)(?=$|[\s"'`,;:)\]])/gm;

export function checkInventedPaths(explanations: Array<{ explanation: string; content: string; shownPaths: string[] }>): InventedPathResult {
  const inventedPaths: InventedPathResult["inventedPaths"] = [];
  let checkedPathCount = 0;
  for (const item of explanations) {
    const allowed = new Set(item.shownPaths);
    for (const match of item.content.matchAll(pathToken)) {
      const path = match[1];
      if (!path) continue;
      checkedPathCount += 1;
      if (!allowed.has(path)) inventedPaths.push({ explanation: item.explanation, path });
    }
  }
  return {
    explanationCount: explanations.length,
    checkedPathCount,
    inventedPaths,
    score: checkedPathCount === 0 ? 100 : Math.round((checkedPathCount - inventedPaths.length) / checkedPathCount * 100),
  };
}
