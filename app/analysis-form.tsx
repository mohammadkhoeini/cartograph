"use client";

import { useActionState } from "react";
import { startAnalysis, type StartAnalysisState } from "./actions";

const initialState: StartAnalysisState = { error: null };

export function AnalysisForm() {
  const [state, action, pending] = useActionState(startAnalysis, initialState);
  return (
    <form className="analysis-form" action={action}>
      <label htmlFor="repository-url">Public GitHub repository</label>
      <div className="analysis-form-row">
        <input id="repository-url" name="repositoryUrl" type="url" autoComplete="url" placeholder="https://github.com/owner/repository" required disabled={pending} />
        <button type="submit" disabled={pending}>{pending ? "Starting…" : "Analyse repository"}</button>
      </div>
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
    </form>
  );
}
