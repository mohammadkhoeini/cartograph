"use client";

import { useClerk } from "@clerk/nextjs";
import { useEffect } from "react";

export function ActivateOrganization({ organizationId }: { organizationId: string }) {
  const { setActive } = useClerk();
  useEffect(() => {
    void setActive({ organization: organizationId }).then(() => window.location.replace("/"));
  }, [organizationId, setActive]);
  return <main className="boot-screen">Opening your workspace…</main>;
}
