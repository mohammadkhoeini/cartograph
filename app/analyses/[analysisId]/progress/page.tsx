import { UserButton, OrganizationSwitcher } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ThemeControl } from "@/app/theme-control";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ProgressClient, type ProgressSnapshot } from "../progress-client";

export const instant = false;

export default async function AnalysisProgressPage({ params }: PageProps<"/analyses/[analysisId]/progress">) {
  const session = await auth.protect();
  if (!session.orgId) redirect("/workspace");
  const { analysisId } = await params;
  const client = await createSupabaseServerClient();
  const { data, error } = await client.from("analyses").select("id, status, stage, stage_message, failure_stage, failure_reason, started_at, created_at, projects!inner(name, repository_url)").eq("id", analysisId).maybeSingle();
  if (error) throw new Error(`Could not load analysis progress: ${error.message}`);
  if (!data) notFound();
  if (data.status === "complete") redirect(`/analyses/${analysisId}/map`);
  const project = Array.isArray(data.projects) ? data.projects[0] : data.projects;
  if (!project) notFound();
  const initial: ProgressSnapshot = { id: data.id, status: data.status, stage: data.stage, stage_message: data.stage_message, failure_stage: data.failure_stage, failure_reason: data.failure_reason, started_at: data.started_at, created_at: data.created_at, repositoryName: project.name, repositoryUrl: project.repository_url };

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link className="wordmark" href="/" aria-label="Cartograph home"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>Cartograph</Link>
        <div className="topbar-actions"><span className="active-organization">{session.orgSlug}</span><OrganizationSwitcher hidePersonal={true} afterSelectOrganizationUrl="/" afterCreateOrganizationUrl="/" /><ThemeControl /><UserButton /></div>
      </header>
      <main className="progress-workspace"><div className="canvas-toolbar"><span className="crumb"><Link href="/">workspace</Link><span>/</span>analysis progress</span></div><ProgressClient initial={initial} /></main>
    </div>
  );
}
