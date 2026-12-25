"use client";

import type { TeamRef } from "@tuesday/core/my-work-merge";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { setBoardUrl, useBoardUrl } from "@/board/url-actions";
import { browserStorage } from "@/board/view/storage";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ALL_TEAMS, loadTeamFilter, saveTeamFilter, TEAM_FILTER_CHANGED } from "@/my-work/team-filter";
import { InboxView } from "./inbox-view";
import { repliesTabCount, type InboxTab, type MailboxOption } from "./replies-format";
import type { SummaryMeta } from "./describe";
import { RepliesView, type RepliesInitial, type RepliesRange } from "./replies-view";

type Notifications = Omit<ComponentProps<typeof InboxView>, "active">;

/**
 * The Inbox page: its title, the page tabs (Notifications, Replies) and the open tab. Both tabs stay mounted, so each
 * keeps its list and filters, but only the open one draws anything. The tab is in the address (?tab=replies); opening
 * an item sets ?tab=emails for the item panel, so the tab here is state, and ?tab=replies comes back when the item closes.
 */
export function InboxTabs({ tab: initialTab, notifications, replies, mailboxes, counts: initialCounts }: {
  tab: InboxTab; notifications: Notifications; replies: RepliesInitial; mailboxes: MailboxOption[]; counts: Record<string, number>;
}) {
  const { teams, userId, activeTeamId, membersByTeam } = notifications;
  const [tab, setTab] = useState<InboxTab>(initialTab);
  const [counts, setCounts] = useState(initialCounts);

  // The remembered team filter, shared with the Notifications tab and My Work: the Replies count follows it.
  const teamKey = teams.map((t: TeamRef) => t.id).join(",");
  const [teamFilter, setTeamFilter] = useState(ALL_TEAMS);
  useEffect(() => {
    const read = () => setTeamFilter(loadTeamFilter(browserStorage(), userId, teamKey.split(",")));
    read();
    window.addEventListener(TEAM_FILTER_CHANGED, read);
    return () => window.removeEventListener(TEAM_FILTER_CHANGED, read);
  }, [userId, teamKey]);
  const changeTeamFilter = (value: string) => {
    setTeamFilter(value);
    saveTeamFilter(browserStorage(), userId, value);
    window.dispatchEvent(new Event(TEAM_FILTER_CHANGED));
  };

  function changeTab(value: string) {
    const next = value === "replies" ? "replies" : "notifications";
    setTab(next);
    setBoardUrl({ tab: next === "replies" ? "replies" : null });
  }

  // A replies summary in Notifications opens Replies in its summary view: what it counted on its board in its period.
  const [range, setRange] = useState<RepliesRange | null>(null);
  function openReplies(meta: SummaryMeta) {
    changeTab("replies");
    setRange((r) => ({ ...meta, key: (r?.key ?? 0) + 1 }));
  }

  // Closing an item drops ?tab; on the Replies tab it comes back, so a reload stays here.
  const { item } = useBoardUrl();
  const wasOpen = useRef(false);
  useEffect(() => {
    if (item) { wasOpen.current = true; return; }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    if (tab === "replies") setBoardUrl({ tab: "replies" });
  }, [item, tab]);

  const shownTeams = teamFilter === ALL_TEAMS ? teams.map((t: TeamRef) => t.id) : [teamFilter];
  const count = repliesTabCount(counts, shownTeams);
  return (
    <div className="relative h-full overflow-y-auto">
      <div className="px-4 py-6 md:px-8">
        <h1 className="text-xl font-semibold">Inbox</h1>
        <Tabs value={tab} onValueChange={changeTab} className="mt-3 mb-4">
          <TabsList className="w-full border-b">
            <TabsTrigger value="notifications">Notifications</TabsTrigger>
            <TabsTrigger value="replies">
              Replies
              {count ? <span className="tabular-nums text-muted-foreground"><span className="sr-only">, </span>{count}<span className="sr-only"> need you</span></span> : null}
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <InboxView {...notifications} active={tab === "notifications"} onOpenReplies={openReplies} />
        <RepliesView initial={replies} teams={teams} mailboxes={mailboxes} userId={userId} activeTeamId={activeTeamId} membersByTeam={membersByTeam}
          teamFilter={teamFilter} onTeamFilter={changeTeamFilter} setCounts={setCounts} active={tab === "replies"} range={range} />
      </div>
    </div>
  );
}
