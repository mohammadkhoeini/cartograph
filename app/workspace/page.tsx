import { auth, clerkClient } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { ActivateOrganization } from "./activate-organization";

export const instant = false;

export default async function WorkspacePage() {
  const session = await auth.protect();
  if (session.orgId) redirect("/");
  if (!session.userId) redirect("/sign-in");

  const clerk = await clerkClient();
  const memberships = await clerk.users.getOrganizationMembershipList({ userId: session.userId, limit: 1 });
  let organizationId = memberships.data[0]?.organization.id;

  if (!organizationId) {
    const user = await clerk.users.getUser(session.userId);
    const accountName = user.fullName ?? user.username ?? user.emailAddresses[0]?.emailAddress.split("@")[0] ?? "My";
    const organization = await clerk.organizations.createOrganization({ name: `${accountName} workspace`, createdBy: session.userId });
    organizationId = organization.id;
  }

  return <ActivateOrganization organizationId={organizationId} />;
}
