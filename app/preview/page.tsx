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
        <PreviewClient data={previewData} categories={categories} />
      </main>
    </div>
  );
}
