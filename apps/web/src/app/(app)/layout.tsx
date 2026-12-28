import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { CommandPalette } from "@/components/shell/command-palette";
import { RecentTracker } from "@/components/shell/recent-tracker";
import { Sidebar } from "@/components/shell/sidebar";
import { parseSidebarCookie, SIDEBAR_COOKIE } from "@/components/shell/sidebar-size";
import { SupportDialog } from "@/components/shell/support-dialog";
import { PlanBanner } from "@/components/shell/plan-banner";
import { parseClosedCookie, WORKSPACES_CLOSED_COOKIE } from "@/components/shell/workspace-open";
import { FileViewer } from "@/files/file-viewer";
import { auth, call } from "@/lib/core";
import { bannerText } from "@/lib/plan-text";
import { currentPlan, currentSession, requireCaller } from "@/lib/session";
import { loadSupportInfo } from "@/lib/support";
import { loadSidebar } from "@/server/sidebar-data";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const caller = await requireCaller();
  const [workspaces, prefs, session, teams, jar, plan, support] = await Promise.all([
    loadSidebar(caller),
    call(caller, "prefs.get", {}),
    currentSession(),
    auth.api.listOrganizations({ headers: await headers() }),
    cookies(),
    currentPlan(),
    loadSupportInfo(),
  ]);
  // Tuesday Cloud only (currentPlan is null with plans off). Read once per request, with requireCaller's check.
  const banner = plan ? bannerText(plan, new Date(), caller.actor.role === "admin") : null;
  const team = {
    teams: teams.map((t) => ({ id: t.id, name: t.name })),
    currentId: caller.accountId,
    name: teams.find((t) => t.id === caller.accountId)?.name ?? "Tuesday",
    role: caller.actor.role,
  };
  return (
    <AppShell banner={banner ? <PlanBanner {...banner} /> : undefined} sidebar={<Sidebar workspaces={workspaces} hiddenBoardIds={prefs.hiddenBoardIds} team={team} userName={session?.user.name ?? ""} userEmail={session?.user.email ?? ""} initialSize={parseSidebarCookie(jar.get(SIDEBAR_COOKIE)?.value)}
      closedWorkspaceIds={[...parseClosedCookie(jar.get(WORKSPACES_CLOSED_COOKIE)?.value)]} support={support} />}
      overlays={<>
        <CommandPalette workspaces={workspaces} teamId={caller.accountId} />
        <RecentTracker workspaces={workspaces} teamId={caller.accountId} />
        <FileViewer />
        <SupportDialog info={support} teamId={caller.accountId} />
      </>}>
      {children}
    </AppShell>
  );
}
