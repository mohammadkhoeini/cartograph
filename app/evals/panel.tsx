"use client";

import { useState, useTransition } from "react";
import { checkInjectedPath, comparePrompts, runLivePathCheck, runRoleAccuracy, type PromptComparison, type RoleAccuracy } from "./actions";

export function EvalsDashboard() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [pathResult, setPathResult] = useState<Awaited<ReturnType<typeof runLivePathCheck>> | null>(null);
  const [injectedPathCaught, setInjectedPathCaught] = useState<boolean | null>(null);
  const [roleResult, setRoleResult] = useState<RoleAccuracy | null>(null);
  const [comparison, setComparison] = useState<PromptComparison | null>(null);
  function run<T>(operation: () => Promise<T>, save: (value: T) => void) {
    setError(null);
    startTransition(() => { void operation().then(save).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "The evaluation failed.")); });
  }
  return (
    <section className="eval-panel">
      <header className="eval-heading"><div><h1>Evals</h1><p>Measure explanations and role labels against repository evidence.</p></div><span className="eval-model">MODEL · qwen2.5-coder-7b-instruct</span></header>
      {error && <p className="eval-error" role="alert">{error}</p>}
      <section className="eval-card">
        <header><h2>Invented paths</h2><p>Exact membership in the paths shown to the model.</p></header>
        <button className="eval-button" disabled={pending} onClick={() => run(runLivePathCheck, setPathResult)}>Check recent explanations</button>
        <button className="eval-button eval-secondary" disabled={pending} onClick={() => run(checkInjectedPath, setInjectedPathCaught)}>Check made-up path fixture</button>
        {pathResult && <div className="eval-result"><strong>{pathResult.score}%</strong><span>{pathResult.explanationCount} explanations · {pathResult.checkedPathCount} path mentions checked</span>{pathResult.inventedPaths.length > 0 && <ul>{pathResult.inventedPaths.map((item, index) => <li key={`${item.explanation}-${item.path}-${index}`}><code>{item.path}</code> in <code>{item.explanation}</code></li>)}</ul>}</div>}
        {injectedPathCaught !== null && <p className="eval-meta">Made-up filename caught: {injectedPathCaught ? "yes" : "no"}</p>}
      </section>
      <section className="eval-card">
        <header><h2>Role accuracy</h2><p>Convention-labelled service and component files form the held-out set. Their role is hidden from the model.</p></header>
        <button className="eval-button" disabled={pending} onClick={() => run(runRoleAccuracy, setRoleResult)}>Run role accuracy</button>
        {roleResult && <div className="eval-result"><strong>{roleResult.accuracy === null ? "—" : `${roleResult.accuracy}%`}</strong><span>{roleResult.sampleSize} files · {roleResult.message}</span></div>}
      </section>
      <section className="eval-card">
        <header><h2>Prompt versions</h2><p>Both prompts use the same recent explanation evidence. Scores come from a model judge.</p></header>
        <button className="eval-button" disabled={pending} onClick={() => run(comparePrompts, setComparison)}>Run comparison</button>
        {comparison && <div className="eval-comparison"><div><span>Current prompt</span><strong>{comparison.currentScore} / 5</strong></div><div><span>Previous prompt</span><strong>{comparison.previousScore} / 5</strong></div><p>Difference: {comparison.difference > 0 ? "+" : ""}{comparison.difference} · {comparison.datasetSize} shared examples. {comparison.note}</p></div>}
      </section>
      {pending && <p className="eval-meta">Evaluation running…</p>}
    </section>
  );
}
