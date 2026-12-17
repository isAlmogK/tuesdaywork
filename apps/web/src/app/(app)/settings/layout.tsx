import type { ReactNode } from "react";
import { call, plans } from "@/lib/core";
import { requireCaller } from "@/lib/session";
import { SettingsTabs } from "./settings-tabs";
import { TeamTimeZoneDefault } from "./time-zone-default";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const caller = await requireCaller();
  const isAdmin = caller.actor.role === "admin";
  const zone = isAdmin ? await call(caller, "settings.getTimeZone", {}) : null;
  return (
    <div className="relative h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
        <h1 className="text-xl font-semibold">Settings</h1>
        <SettingsTabs isAdmin={isAdmin} plansOn={plans === "cloud"} />
        {zone && zone.timeZone === null ? <TeamTimeZoneDefault /> : null}
        {children}
      </div>
    </div>
  );
}
