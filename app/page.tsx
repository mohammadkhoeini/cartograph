import { OrganizationSwitcher, UserButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ThemeControl } from "./theme-control";

export const instant = false;

export default async function Home() {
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
          <OrganizationSwitcher hidePersonal={true} afterSelectOrganizationUrl="/" afterCreateOrganizationUrl="/" />
          <ThemeControl />
          <UserButton />
        </div>
      </header>
      <main className="workspace">
        <aside className="sidebar">
          <div className="side-heading">WORKSPACE</div>
          <div className="nav-item nav-active"><span className="nav-glyph">⌘</span> Repository map</div>
          <div className="side-foot"><span className="status-dot" /> Ready for a repository</div>
        </aside>
        <section className="canvas" aria-label="Repository map workspace">
          <div className="canvas-toolbar"><span className="crumb">workspace <span>/</span> overview</span><span className="key-hint">⌘ K</span></div>
          <div className="empty-state">
            <div className="map-mark" aria-hidden="true"><span /><span /><span /><span /><b /><b /><b /></div>
            <h1>Your codebase, in view.</h1>
            <p>Paste a public GitHub repository to see how its files connect.</p>
            <div className="repo-entry"><span className="github-mark">⌘</span><span className="repo-placeholder">https://github.com/owner/repository</span><button type="button" disabled>Map repository</button></div>
            <div className="support-line"><span className="status-dot" /> Public TypeScript and JavaScript repositories</div>
          </div>
          <div className="canvas-coordinate">NO REPOSITORY OPEN</div>
        </section>
        <aside className="detail-rail"><div className="rail-heading">DETAILS</div><div className="rail-empty"><span className="rail-icon">⌁</span><p>Select a file to inspect its connections.</p></div></aside>
      </main>
    </div>
  );
}
