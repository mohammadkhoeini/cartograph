import ts from "typescript";
import type { FileClassificationAdapter, ParsedRoute } from "./types.ts";

function decoratorName(node: ts.Decorator): string | null {
  const expression = ts.isCallExpression(node.expression) ? node.expression.expression : node.expression;
  return ts.isIdentifier(expression) ? expression.text : null;
}

function decoratorArgument(node: ts.Decorator): string | null {
  if (!ts.isCallExpression(node.expression)) return node.expression.getText();
  const argument = node.expression.arguments[0];
  return argument && ts.isStringLiteral(argument) ? argument.text : argument ? null : "";
}

function decorators(node: ts.Node): readonly ts.Decorator[] {
  return ts.canHaveDecorators(node) ? ts.getDecorators(node) ?? [] : [];
}

const nest: FileClassificationAdapter = {
  classify(file) {
    const name = file.split("/").at(-1) ?? "";
    if (name.endsWith(".controller.ts") || name.endsWith(".controller.js")) return "Controllers";
    if (name.endsWith(".service.ts") || name.endsWith(".service.js")) return "Services";
    if (name.endsWith(".module.ts") || name.endsWith(".module.js")) return "Modules";
    if (name.endsWith(".entity.ts") || name.endsWith(".entity.js")) return "Entities";
    return "Other";
  },
  routes(file, source) {
    const found: ParsedRoute[] = [];
    for (const statement of source.statements) {
      if (!ts.isClassDeclaration(statement)) continue;
      const controller = decorators(statement).find((item) => decoratorName(item) === "Controller");
      if (!controller) continue;
      const prefix = decoratorArgument(controller);
      if (prefix === null) continue;
      for (const member of statement.members) {
        if (!ts.isMethodDeclaration(member)) continue;
        const routeDecorator = decorators(member).find((item) => {
          const name = decoratorName(item);
          return name !== null && ["Get", "Post", "Put", "Patch", "Delete", "Options", "Head", "All"].includes(name);
        });
        if (!routeDecorator) continue;
        const method = decoratorName(routeDecorator);
        const suffix = decoratorArgument(routeDecorator);
        if (!method || suffix === null) continue;
        const fullPath = `/${[prefix, suffix].filter(Boolean).join("/")}`.replace(/\/+/g, "/");
        found.push({ file, method: method === "All" ? "ALL" : method.toUpperCase(), path: fullPath });
      }
    }
    return found;
  },
};

const next: FileClassificationAdapter = {
  classify(file, source) {
    const parts = file.split("/");
    const leaf = parts.at(-1) ?? "";
    if (parts.includes("app") && /^page\.(tsx?|jsx?)$/.test(leaf)) return "Page routes";
    if (parts.includes("app") && /^route\.(tsx?|jsx?)$/.test(leaf)) return "API endpoints";
    if (parts.includes("app") && source?.statements.some((statement) => ts.isExpressionStatement(statement) && ts.isStringLiteral(statement.expression) && statement.expression.text === "use server")) return "Server actions";
    if (parts.includes("pages") && /\.(tsx?|jsx?)$/.test(leaf)) return parts.slice(parts.lastIndexOf("pages") + 1).includes("api") ? "API endpoints" : "Page routes";
    return "Other";
  },
  routes(file, source) {
    const parts = file.split("/");
    const leaf = parts.at(-1) ?? "";
    const pagesIndex = parts.lastIndexOf("pages");
    if (pagesIndex >= 0 && !parts.slice(pagesIndex + 1, -1).includes("api") && /\.(tsx?|jsx?)$/.test(leaf)) {
      const pageSegments = parts.slice(pagesIndex + 1, -1);
      const pageName = leaf.replace(/\.(tsx?|jsx?)$/, "");
      const segments = [...pageSegments, ...(pageName === "index" ? [] : [pageName])];
      const routePath = `/${segments.join("/")}`.replace(/\/$/, "") || "/";
      return [{ file, method: "GET", path: routePath }];
    }
    const segments = parts.slice(parts.lastIndexOf("app") + 1, -1).filter((part) => !/^\(.+\)$/.test(part) && !part.startsWith("@") && part !== "_" );
    const routePath = `/${segments.join("/")}`.replace(/\/$/, "") || "/";
    if (leaf === "page.ts" || leaf === "page.tsx" || leaf === "page.js" || leaf === "page.jsx") return [{ file, method: "GET", path: routePath }];
    if (!/^route\.(ts|tsx|js|jsx)$/.test(leaf)) return [];
    const methods = source.statements.flatMap((statement) => {
      const exported = ts.canHaveModifiers(statement) && (ts.getModifiers(statement) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
      const functionName = ts.isFunctionDeclaration(statement) ? statement.name?.text : null;
      const variableNames = ts.isVariableStatement(statement) && exported ? statement.declarationList.declarations.filter((declaration) => ts.isIdentifier(declaration.name)).map((declaration) => (declaration.name as ts.Identifier).text) : [];
      if (!exported && !functionName) return [];
      const names = [functionName, ...variableNames].filter((name): name is string => name !== null);
      return names.flatMap((method) => ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"].includes(method) ? [{ file, method, path: routePath }] : []);
    });
    return methods;
  },
};

const react: FileClassificationAdapter = {
  classify(file) { return /\.(tsx|jsx)$/.test(file) ? "Components" : "Other"; },
};

const expressRoleByDirectory = new Map([
  ["controller", "Controllers"], ["controllers", "Controllers"],
  ["route", "Routes"], ["routes", "Routes"], ["router", "Routes"], ["routers", "Routes"],
  ["middleware", "Middleware"], ["middlewares", "Middleware"],
  ["model", "Models"], ["models", "Models"],
  ["service", "Services"], ["services", "Services"],
]);

const express: FileClassificationAdapter = {
  classify(file) {
    const directories = file.split("/").slice(0, -1).map((part) => part.toLowerCase());
    return directories.map((directory) => expressRoleByDirectory.get(directory)).find((role) => role !== undefined) ?? "Other";
  },
};

export function detectFramework(paths: string[]): { framework: "nextjs" | "nestjs" | "express" | "react" | null; adapter: FileClassificationAdapter } {
  if (paths.some((file) => /(?:^|\/)app\/(?:.*\/)?(?:page|route)\.(?:tsx?|jsx?)$/.test(file) || /(?:^|\/)pages\/(?:.*\/)?(?:index|[^/]+)\.(?:tsx?|jsx?)$/.test(file))) return { framework: "nextjs", adapter: next };
  if (paths.some((file) => /\.(controller|service|module|entity)\.(ts|js)$/.test(file))) return { framework: "nestjs", adapter: nest };
  if (paths.some((file) => file.split("/").slice(0, -1).some((part) => expressRoleByDirectory.has(part.toLowerCase())))) return { framework: "express", adapter: express };
  if (paths.some((file) => /\.(tsx|jsx)$/.test(file))) return { framework: "react", adapter: react };
  return { framework: null, adapter: { classify: () => "Files" } };
}
