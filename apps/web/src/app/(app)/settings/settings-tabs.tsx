"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { SETTINGS_TABS, activeTab, visibleTabs } from "./tabs";

export function SettingsTabs({ isAdmin, plansOn }: { isAdmin: boolean; plansOn: boolean }) {
  const pathname = usePathname();
  const current = activeTab(pathname, SETTINGS_TABS);
  return (
    // The same underlined tabs as components/ui/tabs.tsx. Narrow, the row scrolls sideways inside its own box; the
    // -mb-px lets the active underline cover the bar's hairline.
    <div className="border-b">
      <nav aria-label="Settings" className="-mb-px flex gap-5 overflow-x-auto">
        {visibleTabs(SETTINGS_TABS, isAdmin, plansOn).map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={tab === current ? "page" : undefined}
            className={cn(
              "flex h-9 shrink-0 items-center whitespace-nowrap rounded-t-sm border-b-2 border-transparent px-0.5 text-sm font-medium text-muted-foreground outline-none transition-colors duration-100 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              tab === current && "border-primary text-foreground",
            )}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
