import { mergeInboxPages } from "@tuesday/core/my-work-merge";
import { INBOX_PAGE } from "@/inbox/describe";
import { InboxTabs } from "@/inbox/inbox-tabs";
import { boardOptions, mailboxOptions, paramsOf, readInboxUrl, repliesInput, type RepliesFilters } from "@/inbox/replies-format";
import { call } from "@/lib/core";
import { requireCaller } from "@/lib/session";
import { teamCallers } from "@/lib/teams";
import { fanOut, splitFailures } from "@/server/fan-out";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function InboxPage({ searchParams }: { searchParams: SearchParams }) {
  const caller = await requireCaller();
  const teams = await teamCallers();
  const url = readInboxUrl(paramsOf(await searchParams));
  const [pages, members, boxes] = await Promise.all([
    fanOut(teams, ({ caller: c }) => call(c, "inbox.list", {})),
    fanOut(teams, ({ caller: c }) => call(c, "members.list", {})),
    fanOut(teams, ({ caller: c }) => call(c, "mailboxes.list", {})),
  ]);
  const ok = pages.flatMap((p) => (p.result.ok ? [{ team: p.team, ...p.result.data }] : []));
  // A team whose plan has ended is left out with one quiet line; any other failure offers a retry.
  const { failed, locked } = splitFailures(pages);
  // The item panel's People cells, and the actors' avatars, per team.
  const membersByTeam = Object.fromEntries(members.flatMap((m) => (m.result.ok ? [[m.team.id, m.result.data.members]] : [])));

  // Replies: the mailbox and board filters' choices, and the first list (with the address's board and time range) for the
  // Replies tab and its count: All when the address has a time range (a replies summary's link), Needs you otherwise. A board from the address belongs to one team: the others are asked for their count only.
  const mailboxes = mailboxOptions(boxes.flatMap((b) => (b.result.ok ? [{ team: b.team, mailboxes: b.result.data.mailboxes }] : [])));
  const board = url.board ? boardOptions(mailboxes).find((b) => b.id === url.board) ?? null : null;
  const filters: RepliesFilters = { mailboxId: null, boardId: board?.id ?? null, from: url.from, to: url.to };
  const view = url.from || url.to ? "all" as const : "needs_you" as const;
  const replies = await fanOut(teams, ({ team, caller: c }) =>
    call(c, "replies.list", repliesInput(view, board && board.teamId !== team.id ? { ...filters, boardId: null } : filters)));
  const parts = replies.flatMap((r) => (r.result.ok && (!board || board.teamId === r.team.id)
    ? [{ team: r.team, replies: r.result.data.replies, nextCursor: r.result.data.nextCursor }] : []));
  const counts = Object.fromEntries(replies.flatMap((r) => (r.result.ok ? [[r.team.id, r.result.data.needsYou]] : [])));

  return (
    <InboxTabs tab={url.tab} mailboxes={mailboxes} counts={counts}
      replies={{ parts, ...splitFailures(replies), filters, view }}
      notifications={{
        initial: mergeInboxPages(ok, INBOX_PAGE, {}), teams: teams.map((t) => t.team), failed, locked,
        userId: caller.actor.userId, activeTeamId: caller.accountId, membersByTeam,
      }} />
  );
}
