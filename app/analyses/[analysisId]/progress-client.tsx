"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuthenticatedSupabaseClient } from "@/lib/supabase/browser";
import type { RealtimeChannel } from "@supabase/supabase-js";

export interface ProgressSnapshot {
  id: string;
  status: "queued" | "running" | "complete" | "failed";
  stage: string;
  stage_message: string;
  failure_stage: string | null;
  failure_reason: string | null;
  started_at: string | null;
  created_at: string;
  repositoryName: string;
  repositoryUrl: string;
}

const stages = ["fetching", "selecting", "parsing", "storing", "complete"] as const;

function parseStagePayload(value: unknown): { stage: string; message: string } | null {
  if (typeof value !== "object" || value === null || !("stage" in value) || !("message" in value)) return null;
  return typeof value.stage === "string" && typeof value.message === "string" ? { stage: value.stage, message: value.message } : null;
}

export function ProgressClient({ initial }: { initial: ProgressSnapshot }) {
  const router = useRouter();
  const client = useAuthenticatedSupabaseClient();
  const [analysis, setAnalysis] = useState(initial);
  const [now, setNow] = useState(() => Date.now());
  const [connection, setConnection] = useState("Connecting to live progress");
  const eventVersion = useRef(0);

  useEffect(() => {
    let cancelled = false;
    let channel: RealtimeChannel | null = null;
    const connect = async (): Promise<void> => {
      try {
        await client.realtime.setAuth();
        if (cancelled) return;
        channel = client.channel(`analysis:${initial.id}`, { config: { private: true } });
        channel.on("broadcast", { event: "stage" }, (event) => {
          const update = parseStagePayload(event.payload);
          if (!update) return;
          eventVersion.current += 1;
          setAnalysis((current) => ({
            ...current,
            stage: update.stage,
            stage_message: update.message,
            status: update.stage === "complete" ? "complete" : update.stage === "failed" ? "failed" : "running",
            failure_stage: update.stage === "failed" ? update.message.match(/^Failed during (fetching|selecting|parsing|storing):/)?.[1] ?? null : null,
            failure_reason: update.stage === "failed" ? update.message.replace(/^Failed during (fetching|selecting|parsing|storing):\s?/, "") : null,
          }));
        }).subscribe((status, error) => {
          if (status === "SUBSCRIBED") {
            setConnection("Live progress connected");
            const snapshotVersion = eventVersion.current;
            void client.from("analyses").select("status, stage, stage_message, failure_stage, failure_reason").eq("id", initial.id).maybeSingle().then(({ data }) => {
              if (!cancelled && data && eventVersion.current === snapshotVersion) setAnalysis((current) => ({ ...current, ...data }));
            });
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            const reason = error instanceof Error ? `: ${error.message}` : "";
            setConnection(`Live progress unavailable (${status}${reason})`);
            console.error(`Realtime progress channel ${initial.id}: ${status}`, error);
          }
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        setConnection(`Live progress unavailable: ${reason}`);
        console.error("Could not authorize the analysis progress channel:", error);
      }
    };
    void connect();
    return () => { cancelled = true; if (channel) void client.removeChannel(channel); };
  }, [client, initial.id]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (analysis.status === "complete") router.replace(`/analyses/${analysis.id}/map`);
  }, [analysis.id, analysis.status, router]);

  const stale = (analysis.status === "queued" || analysis.status === "running") && now - new Date(analysis.started_at ?? analysis.created_at).getTime() > 5 * 60 * 1000;
  const currentIndex = analysis.status === "failed" && analysis.failure_stage
    ? stages.indexOf(analysis.failure_stage as (typeof stages)[number]) - 1
    : stages.indexOf(analysis.stage as (typeof stages)[number]);

  return (
    <section className="progress-panel" aria-live="polite">
      <header className="progress-heading">
        <div><h1>{analysis.repositoryName}</h1><p className="repo-url">{analysis.repositoryUrl}</p></div>
        <span className={`analysis-status status-${analysis.status}`}>{stale ? "stale" : analysis.status}</span>
      </header>
      <p className="realtime-status" aria-live="polite">{connection}</p>
      <p className="progress-message">{analysis.stage_message}</p>
      {analysis.status === "failed" && analysis.failure_reason && <p className="progress-error">Failed during {analysis.failure_stage}: {analysis.failure_reason}</p>}
      {analysis.status === "complete" && <p className="progress-complete">Analysis stored. Its parsed files and dependencies are ready.</p>}
      {stale && <p className="progress-error">This run has not updated for more than five minutes. It may have stopped before recording a failure.</p>}
      <ol className="progress-stages">
        {stages.map((stage, index) => {
          const reached = analysis.status === "complete" || (analysis.status !== "failed" && currentIndex >= index);
          const failed = analysis.status === "failed" && analysis.failure_stage === stage;
          return <li key={stage} className={failed ? "progress-stage-failed" : reached ? "progress-stage-reached" : ""}><span className="progress-stage-mark" aria-hidden="true">{failed ? "×" : reached ? "✓" : "·"}</span><span>{stage}</span></li>;
        })}
      </ol>
      <Link className="progress-back" href="/">Back to analyses</Link>
    </section>
  );
}
