import Link from "next/link";
import { UserButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { ThemeControl } from "@/app/theme-control";
import { EvalsDashboard } from "./panel";

export const instant = false;

export default async function EvalsPage() {
  const session = await auth.protect();
  if (!session.orgId) redirect("/workspace");
  return (
    <div className="app-shell">
      <header className="topbar">
        <Link className="wordmark" href="/" aria-label="Cartograph home"><span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>Cartograph</Link>
        <div className="topbar-actions"><span className="active-organization">{session.orgSlug}</span><ThemeControl /><UserButton /></div>
      </header>
      <main className="eval-workspace">
        <div className="canvas-toolbar"><span className="crumb"><Link href="/">workspace</Link><span>/</span>evals</span></div>
        <EvalsDashboard />
      </main>
    </div>
  );
}
