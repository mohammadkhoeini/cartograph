import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ThemeControl } from "../theme-control";
import previewDataJson from "./analysis.json";
import type { ParseResult } from "@/lib/parser/types";
import { PreviewClient } from "./preview-client";

// The parser produced this checked-in snapshot; keep its schema tied to parser output.
const parsedPreviewData = previewDataJson as ParseResult;
const previewData: ParseResult = {
  ...parsedPreviewData,
  root: parsedPreviewData.root.split(/[\\/]/).filter(Boolean).at(-1) ?? "Repository",
};
const categoryNames: Record<string, string> = { ts: "TypeScript", tsx: "React TypeScript", js: "JavaScript", jsx: "React JavaScript" };
const categories = [...new Set(previewData.files.map((file) => file.path.split(".").at(-1) ?? ""))]
  .sort()
  .map((extension) => ({
    extension,
    name: categoryNames[extension] ?? extension,
    count: previewData.files.filter((file) => file.path.endsWith(`.${extension}`)).length,
  }));

export const instant = false;

export default async function PreviewPage() {
  const session = await auth.protect();
  if (!session.orgId) redirect("/workspace");

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link className="wordmark" href="/" aria-label="Cartograph home">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
          Cartograph
        </Link>
        <div className="topbar-actions">
          <span className="active-organization">{session.orgSlug}</span>
          <OrganizationSwitcher hidePersonal={true} afterSelectOrganizationUrl="/preview" afterCreateOrganizationUrl="/preview" />
          <ThemeControl />
          <UserButton />
        </div>
      </header>
      <main className="workspace preview-workspace">
        <aside className="sidebar preview-sidebar" aria-label="File categories">
          <h1 className="side-heading">FILE CATEGORIES</h1>
          <ul className="category-list">
            {categories.map((category, index) => <li className="category-item" key={category.extension}>
              <span className={`category-swatch category-swatch-${index % 4}`} aria-hidden="true" />
              <span className="category-name">{category.name}</span>
              <span className="category-count">{category.count}</span>
            </li>)}
          </ul>
        </aside>
        <PreviewClient data={previewData} />
      </main>
    </div>
  );
}
