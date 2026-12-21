"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useActionState } from "react";
import { rerunAnalysis } from "./actions";
import { useAuthenticatedSupabaseClient } from "@/lib/supabase/browser";

export interface AnalysisListItem {
  id: string;
  status: "queued" | "running" | "complete" | "failed";
  stage: string;
  stage_message: string;
  created_at: string;
  started_at: string | null;
  projectName: string;
  repositoryUrl: string;
}

function isStagePayload(value: unknown): value is { stage: string; message: string } {
  if (typeof value !== "object" || value === null || !("stage" in value) || !("message" in value)) return false;
  return typeof value.stage === "string" && typeof value.message === "string";
}

function isStale(item: AnalysisListItem, now: number): boolean {
  return (item.status === "queued" || item.status === "running") && now - new Date(item.started_at ?? item.created_at).getTime() > 5 * 60 * 1000;
}

function RerunButton({ analysisId }: { analysisId: string }) {
  const [state, action, pending] = useActionState(rerunAnalysis, { error: null });
  return <form className="rerun-form" action={action}><input type="hidden" name="analysisId" value={analysisId} /><button type="submit" disabled={pending}>{pending ? "Starting…" : "Analyse again"}</button>{state.error && <span className="rerun-error" role="alert">{state.error}</span>}</form>;
}

export function LiveAnalysisTable({ analyses }: { analyses: AnalysisListItem[] }) {
  const client = useAuthenticatedSupabaseClient();
  const [rows, setRows] = useState(analyses);
  const [now, setNow] = useState(() => Date.now());
  const activeIds = rows.filter((row) => row.status === "queued" || row.status === "running").map((row) => row.id).join(",");

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const channels: ReturnType<typeof client.channel>[] = [];
    const connect = async (): Promise<void> => {
      try {
        await client.realtime.setAuth();
        if (cancelled) return;
        for (const analysisId of activeIds ? activeIds.split(",") : []) {
          const channel = client.channel(`analysis:${analysisId}`, { config: { private: true } });
          channel.on("broadcast", { event: "stage" }, (event) => {
            if (!isStagePayload(event.payload)) return;
            setRows((current) => current.map((item) => item.id === analysisId ? {
              ...item,
              stage: event.payload.stage,
              stage_message: event.payload.message,
              status: event.payload.stage === "complete" ? "complete" : event.payload.stage === "failed" ? "failed" : "running",
            } : item));
          }).subscribe((status, error) => {
            if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") console.error(`Realtime progress channel ${analysisId}: ${status}`, error);
          });
          channels.push(channel);
        }
      } catch (error) {
        console.error("Could not authorize dashboard progress channels:", error);
      }
    };
    void connect();
    return () => { cancelled = true; for (const channel of channels) void client.removeChannel(channel); };
  }, [activeIds, client]);

  return (
    <div className="analysis-table-wrap"><table className="analysis-table"><thead><tr><th>REPOSITORY</th><th>STAGE</th><th>STATE</th><th>STARTED</th><th>ACTION</th></tr></thead><tbody>
      {rows.map((analysis) => (
        <tr key={analysis.id}>
          <td><Link className="analysis-repository-link" href={`/analyses/${analysis.id}/progress`}><span className="project-name">{analysis.projectName}</span><span className="repo-url">{analysis.repositoryUrl}</span></Link></td>
          <td className="analysis-stage"><span>{analysis.stage}</span><small>{analysis.stage_message}</small></td>
          <td><span className={`analysis-status status-${analysis.status}`}>{isStale(analysis, now) ? "stale" : analysis.status}</span></td>
          <td className="analysis-time">{new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(analysis.started_at ?? analysis.created_at))}</td>
          <td>{analysis.status === "complete" || analysis.status === "failed" ? <RerunButton analysisId={analysis.id} /> : null}</td>
        </tr>
      ))}
    </tbody></table></div>
  );
}
