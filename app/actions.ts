"use server";

import { auth } from "@clerk/nextjs/server";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { prepareRepositoryAnalysis, processPreparedRepositoryAnalysis } from "@/lib/pipeline/run-analysis";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export interface StartAnalysisState {
  error: string | null;
}

export async function startAnalysis(_previous: StartAnalysisState, formData: FormData): Promise<StartAnalysisState> {
  const session = await auth();
  if (!session.userId || !session.orgId) return { error: "Sign in and select a workspace before starting an analysis." };
  const repositoryUrl = formData.get("repositoryUrl");
  if (typeof repositoryUrl !== "string" || repositoryUrl.trim().length === 0) return { error: "Enter a public GitHub repository URL." };

  let destination: string;
  try {
    const client = await createSupabaseServerClient();
    const prepared = await prepareRepositoryAnalysis(client, session.orgId, repositoryUrl.trim());
    if (!prepared.existing) {
      after(async () => {
        try {
          await processPreparedRepositoryAnalysis(client, prepared);
        } catch (error) {
          console.error("Repository analysis failed after the progress page opened:", error);
        }
      });
    }
    destination = `/analyses/${prepared.analysisId}/progress`;
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not start this analysis." };
  }
  redirect(destination);
}

export async function rerunAnalysis(_previous: StartAnalysisState, formData: FormData): Promise<StartAnalysisState> {
  const session = await auth();
  if (!session.userId || !session.orgId) return { error: "Sign in and select a workspace before starting an analysis." };
  const analysisId = formData.get("analysisId");
  if (typeof analysisId !== "string" || !analysisId) return { error: "Could not find this analysis." };

  let destination: string;
  try {
    const client = await createSupabaseServerClient();
    const { data, error } = await client.from("analyses").select("id, status, projects!inner(repository_url)").eq("id", analysisId).maybeSingle();
    if (error) throw new Error(`Could not load repository: ${error.message}`);
    if (!data) throw new Error("This analysis is not available in the active workspace.");
    const project = Array.isArray(data.projects) ? data.projects[0] : data.projects;
    if (!project) throw new Error("Could not find the repository for this analysis.");
    if (data.status === "running" || data.status === "queued") {
      destination = `/analyses/${data.id}/progress`;
    } else {
      const prepared = await prepareRepositoryAnalysis(client, session.orgId, project.repository_url, true);
      if (!prepared.existing) {
        after(async () => {
          try {
            await processPreparedRepositoryAnalysis(client, prepared);
          } catch (error) {
            console.error("Repository analysis failed after the progress page opened:", error);
          }
        });
      }
      destination = `/analyses/${prepared.analysisId}/progress`;
    }
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not start this analysis." };
  }
  redirect(destination);
}
