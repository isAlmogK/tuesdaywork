/** `cloudOnly`: Tuesday Cloud's (TUESDAY_PLANS=cloud); self-hosting never shows it. */
export interface SettingsTab { href: string; label: string; adminOnly?: boolean; cloudOnly?: boolean }

// Each tab is a route under /settings. To add one, append it here and create settings/<slug>/page.tsx.
export const SETTINGS_TABS: SettingsTab[] = [
  { href: "/settings/members", label: "Members" },
  { href: "/settings/team", label: "Team", adminOnly: true },
  { href: "/settings/plan", label: "Plan", adminOnly: true, cloudOnly: true },
  { href: "/settings/invites", label: "Invites", adminOnly: true },
  { href: "/settings/connect", label: "Connected apps" },
  { href: "/settings/preferences", label: "Preferences" },
  { href: "/settings/calendar", label: "Calendar" },
  { href: "/settings/email", label: "Email", adminOnly: true },
  { href: "/settings/ai", label: "AI keys", adminOnly: true },
  { href: "/settings/import", label: "Import", adminOnly: true },
];

export function visibleTabs(tabs: SettingsTab[], isAdmin: boolean, plansOn: boolean): SettingsTab[] {
  return tabs.filter((t) => (isAdmin || !t.adminOnly) && (plansOn || !t.cloudOnly));
}

export function activeTab(pathname: string, tabs: SettingsTab[]): SettingsTab | undefined {
  return tabs.find((t) => pathname === t.href || pathname.startsWith(`${t.href}/`));
}
