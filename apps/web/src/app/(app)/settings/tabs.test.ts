import { expect, test } from "vitest";
import { SETTINGS_TABS, activeTab, visibleTabs } from "./tabs";

test("settings has Members, Team, Plan, Invites, Connected apps, Preferences, Calendar, Email, AI keys and Import", () => {
  expect(SETTINGS_TABS.map((t) => t.label)).toEqual(["Members", "Team", "Plan", "Invites", "Connected apps", "Preferences", "Calendar", "Email", "AI keys", "Import"]);
});

test("Preferences and Calendar show for everyone; Team, Email, AI keys and Import only for admins", () => {
  expect(visibleTabs(SETTINGS_TABS, false, false).map((t) => t.label)).toEqual(["Members", "Connected apps", "Preferences", "Calendar"]);
  expect(visibleTabs(SETTINGS_TABS, true, false).map((t) => t.label)).toEqual(["Members", "Team", "Invites", "Connected apps", "Preferences", "Calendar", "Email", "AI keys", "Import"]);
});

test("Plan shows only on Tuesday Cloud, and only for admins", () => {
  expect(visibleTabs(SETTINGS_TABS, true, true).map((t) => t.label)).toEqual(["Members", "Team", "Plan", "Invites", "Connected apps", "Preferences", "Calendar", "Email", "AI keys", "Import"]);
  expect(visibleTabs(SETTINGS_TABS, false, true).map((t) => t.label)).not.toContain("Plan");
});

test("the active tab matches the path or a page below it", () => {
  expect(activeTab("/settings/invites", SETTINGS_TABS)?.label).toBe("Invites");
  expect(activeTab("/settings/members/extra", SETTINGS_TABS)?.label).toBe("Members");
  expect(activeTab("/settings/calendar", SETTINGS_TABS)?.label).toBe("Calendar");
  expect(activeTab("/settings/plan", SETTINGS_TABS)?.label).toBe("Plan");
  expect(activeTab("/settings", SETTINGS_TABS)).toBeUndefined();
});
