import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ThemeControl } from "./theme-control";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AnalysisForm } from "./analysis-form";
import { LiveAnalysisTable, type AnalysisListItem } from "./live-analysis-table";

export const instant = false;

export default async function Home() {
  const session = await auth.protect();
  if (!session.orgId) redirect("/workspace");

  const supabase = await createSupabaseServerClient();
  const { error: organizationError } = await supabase.from("organizations").upsert({
    id: session.orgId,
    name: session.orgSlug ?? session.orgId,
  }, { onConflict: "id" });
  if (organizationError) throw new Error(`Could not register the active organization: ${organizationError.message}`);

  const { data: analyses, error: analysesError } = await supabase
    .from("analyses")
    .select("id, status, stage, stage_message, created_at, started_at, projects!inner(name, repository_url)")
    .order("created_at", { ascending: false })
    .limit(50);
  if (analysesError) throw new Error(`Could not load analyses: ${analysesError.message}`);
  const rows: AnalysisListItem[] = analyses.map((analysis) => {
    const project = Array.isArray(analysis.projects) ? analysis.projects[0] : analysis.projects;
    return { id: analysis.id, status: analysis.status, stage: analysis.stage, stage_message: analysis.stage_message, created_at: analysis.created_at, started_at: analysis.started_at, projectName: project?.name ?? "Unknown project", repositoryUrl: project?.repository_url ?? "" };
  });

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link className="wordmark" href="/" aria-label="Cartograph home">
          <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
          Cartograph
        </Link>
        <div className="topbar-actions">
          <span className="active-organization">{session.orgSlug}</span>
          <OrganizationSwitcher hidePersonal={true} afterSelectOrganizationUrl="/" afterCreateOrganizationUrl="/" />
          <ThemeControl />
          <UserButton />
        </div>
      </header>
      <main className="workspace">
        <aside className="sidebar">
          <div className="side-heading">WORKSPACE</div>
          <div className="nav-item nav-active"><span className="nav-glyph">⌘</span> Analyses</div>
          <Link className="nav-item" href="/evals"><span className="nav-glyph">∑</span> Evals</Link>
          <div className="side-foot"><span className="status-dot" /> {analyses.length} analyses</div>
        </aside>
        <section className="canvas" aria-label="Repository map workspace">
          <div className="canvas-toolbar"><span className="crumb">workspace <span>/</span> analyses</span></div>
          <section className="analysis-list" aria-label="Organization analyses">
            <header className="analysis-heading"><h1>Analyses</h1><span>{analyses.length} recent</span></header>
            <AnalysisForm />
            {analyses.length === 0 ? (
              <div className="analysis-empty"><span className="empty-glyph" aria-hidden="true">⌘</span><h2>No analyses yet</h2><p>Analyses started by your team will appear here.</p></div>
            ) : (
              <LiveAnalysisTable analyses={rows} />
            )}
          </section>
          <div className="canvas-coordinate">TEAM ANALYSES</div>
        </section>
        <aside className="detail-rail"><div className="rail-heading">DETAILS</div><div className="rail-empty"><span className="rail-icon">⌁</span><p>Select a file to inspect its connections.</p></div></aside>
      </main>
    </div>
  );
}
