import type { ReplyLabel } from "@tuesday/core/automation-text";
import { describe, expect, it } from "vitest";
import {
  addedAsLead, boardOptions, dateRangeLabel, emptyReplies, filterTeam, followUpText, LABEL_CHOICES, labelChipColor, leavesView, localDay, mailboxOptions,
  mergeReplies, needsYou, paramsOf, readInboxUrl, reasonLine, REPLY_VIEWS, repliesInput, repliesTabCount, replyRowId, replySender, replyTime, urlView,
  shownLabel, type Reply,
} from "./replies-format";

const BOARD = "0b5c3a52-2f0e-4d43-9d55-7d1f5c1b2a10";
const reply = (over: Partial<Reply> = {}): Reply => ({
  mailboxId: "m1", mailboxAddress: "sales@us.test", threadKey: "t1", messageId: "e1", boardId: "b1", boardName: "Leads", itemId: null,
  itemName: null, from: { address: "dana@acme.test", name: "Dana Smith" }, subject: "Re: K9 records", snippet: "Sounds good",
  lastAt: "2026-12-15T10:00:00.000Z", receivedLast: true, autoReply: false, done: false, count: 2, label: null, reason: "", followUpOn: null, ...over,
});

describe("readInboxUrl", () => {
  const read = (search: string) => readInboxUrl(new URLSearchParams(search));
  it("opens Notifications unless the tab is replies", () => {
    expect(read("").tab).toBe("notifications");
    expect(read("tab=emails").tab).toBe("notifications");
    expect(read("tab=replies").tab).toBe("replies");
  });
  it("keeps a board id and turns times and dates into ISO times", () => {
    expect(read(`tab=replies&board=${BOARD}&from=2026-12-14&to=2026-12-15T09:00:00%2B02:00`)).toEqual({
      tab: "replies", board: BOARD, from: "2026-12-14T00:00:00.000Z", to: "2026-12-15T07:00:00.000Z",
    });
  });
  it("drops a board that isn't an id and a time that isn't a time", () => {
    expect(read("board=leads&from=yesterday&to=")).toEqual({ tab: "notifications", board: null, from: null, to: null });
  });
  it("reads a server page's searchParams, the first of a repeated key", () => {
    expect(readInboxUrl(paramsOf({ tab: ["replies", "x"], board: undefined })).tab).toBe("replies");
  });
});

describe("row text", () => {
  it("needs you: they wrote last, not automatically, nobody marked it done, and its label is worth an answer", () => {
    expect(needsYou(reply())).toBe(true);
    expect(needsYou(reply({ receivedLast: false }))).toBe(false);
    expect(needsYou(reply({ autoReply: true }))).toBe(false);
    expect(needsYou(reply({ done: true }))).toBe(false);
    expect(needsYou(reply({ label: "hot" }))).toBe(true);
    expect(needsYou(reply({ label: "needs_look" }))).toBe(true);
    expect(needsYou(reply({ label: "not_interested" }))).toBe(false);
    expect(needsYou(reply({ label: "remove_me" }))).toBe(false);
    expect(needsYou(reply({ label: "out_of_office" }))).toBe(false);
  });
  it("names the sender, else their address", () => {
    expect(replySender(reply())).toBe("Dana Smith");
    expect(replySender(reply({ from: { address: "dana@acme.test", name: "  " } }))).toBe("dana@acme.test");
  });
  it("makes an element id out of any thread key", () => {
    expect(replyRowId(reply({ threadKey: "local:1 2" }))).toBe("reply-m1-local_1_2");
  });
  it("says Added with the board, or that a rule is adding the lead", () => {
    expect(addedAsLead({ queued: false, boardName: "Leads" }, reply())).toBe("Added Dana Smith to Leads.");
    expect(addedAsLead({ queued: true, boardName: "Leads" }, reply())).toBe("Adding the lead. It will show in a moment.");
  });
  it("has an empty state for each view, and only All has no way to All", () => {
    expect(emptyReplies("needs_you")).toEqual({ message: "No replies need you.", hint: null, showAll: true });
    expect(emptyReplies("all")).toEqual({ message: "No replies yet.", hint: "Connect a mailbox in Settings → Email.", showAll: false });
    expect(emptyReplies("not_interested")).toMatchObject({ message: "Nobody said no.", showAll: true });
    expect(emptyReplies("auto")).toMatchObject({ message: "No automatic replies.", showAll: true });
    expect(emptyReplies("done")).toEqual({ message: "Nothing is marked done.", hint: null, showAll: true });
    expect(emptyReplies("summary")).toEqual({ message: "No replies in this summary.", hint: null, showAll: false });
  });
  it("says when marking a row done or not done takes it out of the view", () => {
    expect(leavesView("needs_you", true)).toBe(true);
    expect(leavesView("all", true)).toBe(true);
    expect(leavesView("done", false)).toBe(true);
    expect(leavesView("done", true)).toBe(false);
    expect(leavesView("all", false)).toBe(false);
    expect(leavesView("not_interested", true)).toBe(false);
    expect(leavesView("auto", true)).toBe(false);
    // A summary lists done and open alike.
    expect(leavesView("summary", true)).toBe(false);
    expect(leavesView("summary", false)).toBe(false);
  });
});

describe("labels", () => {
  it("has the five views, in order", () => {
    expect(REPLY_VIEWS.map((v) => v.label)).toEqual(["Needs you", "All", "Done", "Not interested", "Auto"]);
    expect(REPLY_VIEWS.map((v) => v.value)).toEqual(["needs_you", "all", "done", "not_interested", "auto"]);
  });
  it("shows a received message not read yet as Needs a look, and nothing for sent mail", () => {
    expect(shownLabel({ received: true, label: "hot" })).toBe("hot");
    expect(shownLabel({ received: true, label: null })).toBe("needs_look");
    expect(shownLabel({ received: false, label: null })).toBeNull();
  });
  it("colours the labels that need an answer, and the rest gray", () => {
    expect(["hot", "interested", "question", "not_now", "referral", "needs_look"].map((l) => labelChipColor(l as ReplyLabel)))
      .toEqual(["red", "green", "blue", "amber", "purple", "orange"]);
    expect(["not_interested", "remove_me", "out_of_office", "auto_reply", "not_relevant"].map((l) => labelChipColor(l as ReplyLabel)))
      .toEqual(["gray", "gray", "gray", "gray", "gray"]);
  });
  it("lists the eleven names for Change label", () => {
    expect(LABEL_CHOICES.map((c) => c.name)).toEqual([
      "Hot", "Interested", "Question", "Not now", "Referral", "Needs a look", "Not interested", "Asked to be removed", "Out of office", "Auto-reply", "Not relevant",
    ]);
  });
  it("says the follow-up day, with the year when it isn't this one", () => {
    expect(followUpText("2027-03-03", "2027-01-10")).toBe("Follow up Mar 3");
    expect(followUpText("2027-03-03", "2026-12-15")).toBe("Follow up Mar 3, 2027");
    expect(followUpText(null, "2026-12-15")).toBeNull();
    expect(followUpText("soon", "2026-12-15")).toBeNull();
  });
  it("puts the reason and the follow-up on one line, or nothing", () => {
    expect(reasonLine(reply({ reason: "Asks for pricing.", followUpOn: "2026-12-20" }), "2026-12-15")).toBe("Asks for pricing. · Follow up Dec 20");
    expect(reasonLine(reply({ reason: "", followUpOn: "2026-12-20" }), "2026-12-15")).toBe("Follow up Dec 20");
    expect(reasonLine(reply({ reason: " " }), "2026-12-15")).toBeNull();
    expect(reasonLine(reply({ reason: "Later.", followUpOn: "2026-12-20" }), null)).toBe("Later.");
  });
  it("reads the reader's day in their time zone", () => {
    expect(localDay(Date.parse("2026-12-15T23:30:00Z"), "UTC")).toBe("2026-12-15");
    expect(localDay(Date.parse("2026-12-15T23:30:00Z"), "Asia/Jerusalem")).toBe("2026-12-16");
  });
});

describe("replyTime", () => {
  const now = Date.parse("2026-12-15T15:00:00.000Z");
  it("reads just now, the time today, the date this year and the year before", () => {
    expect(replyTime("2026-12-15T14:59:30.000Z", now, "UTC")).toBe("just now");
    expect(replyTime("2026-12-15T09:05:00.000Z", now, "UTC")).toBe("9:05 AM");
    expect(replyTime("2026-12-14T23:00:00.000Z", now, "UTC")).toBe("Dec 14");
    expect(replyTime("2025-03-02T10:00:00.000Z", now, "UTC")).toBe("Mar 2, 2025");
  });
  it("decides today in the reader's time zone", () => {
    expect(replyTime("2026-12-14T23:00:00.000Z", now, "Asia/Jerusalem")).toBe("1:00 AM");
  });
});

describe("dateRangeLabel", () => {
  const f = (iso: string) => iso.slice(0, 10);
  it("says the range, or one end", () => {
    expect(dateRangeLabel("2026-12-14T00:00:00Z", "2026-12-15T00:00:00Z", f)).toBe("2026-12-14 to 2026-12-15");
    expect(dateRangeLabel("2026-12-14T00:00:00Z", null, f)).toBe("Since 2026-12-14");
    expect(dateRangeLabel(null, "2026-12-15T00:00:00Z", f)).toBe("Until 2026-12-15");
    expect(dateRangeLabel(null, null, f)).toBeNull();
  });
});

describe("repliesTabCount", () => {
  it("adds the teams shown and says nothing at zero", () => {
    expect(repliesTabCount({ a: 2, b: 3 }, ["a", "b"])).toBe("5");
    expect(repliesTabCount({ a: 2, b: 3 }, ["b"])).toBe("3");
    expect(repliesTabCount({ a: 0 }, ["a", "c"])).toBeNull();
    expect(repliesTabCount({ a: 120 }, ["a"])).toBe("99+");
  });
});

describe("filters", () => {
  const mailboxes = mailboxOptions([
    { team: { id: "A", name: "Alpha" }, mailboxes: [{ id: "m1", address: "sales@a.test", boards: [{ id: "b2", name: "Partners", isDefault: true }, { id: "b1", name: "Leads", isDefault: true }] }] },
    { team: { id: "B", name: "Beta" }, mailboxes: [{ id: "m2", address: "hi@b.test", boards: [{ id: "b3", name: "Deals", isDefault: true }] }] },
  ] as Parameters<typeof mailboxOptions>[0]);
  const boards = boardOptions(mailboxes);

  it("lists each mailbox with its team, and each board once by name", () => {
    expect(mailboxes.map((m) => [m.id, m.teamId])).toEqual([["m1", "A"], ["m2", "B"]]);
    expect(boards.map((b) => [b.name, b.teamId])).toEqual([["Deals", "B"], ["Leads", "A"], ["Partners", "A"]]);
  });
  it("asks only the team of the mailbox or board filter", () => {
    expect(filterTeam({ mailboxId: "m2", boardId: null }, mailboxes, boards)).toBe("B");
    expect(filterTeam({ mailboxId: null, boardId: "b1" }, mailboxes, boards)).toBe("A");
    expect(filterTeam({ mailboxId: null, boardId: null }, mailboxes, boards)).toBeNull();
  });
  it("sends only the filters that are set", () => {
    expect(repliesInput("all", { mailboxId: null, boardId: "b1", from: null, to: "2026-12-15T00:00:00.000Z" }, "c1"))
      .toEqual({ view: "all", boardId: "b1", to: "2026-12-15T00:00:00.000Z", cursor: "c1" });
    expect(repliesInput("needs_you", { mailboxId: null, boardId: null, from: null, to: null })).toEqual({ view: "needs_you" });
  });
});

describe("mergeReplies", () => {
  const A = { id: "A", name: "Alpha" };
  const B = { id: "B", name: "Beta" };
  const at = (h: number) => `2026-12-15T${String(h).padStart(2, "0")}:00:00.000Z`;
  it("puts every team's rows newest first, tagged with their team", () => {
    const rows = mergeReplies([
      { team: A, replies: [reply({ threadKey: "a1", lastAt: at(9) })], nextCursor: null },
      { team: B, replies: [reply({ threadKey: "b1", lastAt: at(10) })], nextCursor: null },
    ]);
    expect(rows.map((r) => [r.threadKey, r.teamName])).toEqual([["b1", "Beta"], ["a1", "Alpha"]]);
  });
  it("holds back rows older than the oldest loaded from a team with more", () => {
    const rows = mergeReplies([
      { team: A, replies: [reply({ threadKey: "a1", lastAt: at(12) }), reply({ threadKey: "a2", lastAt: at(8) })], nextCursor: null },
      { team: B, replies: [reply({ threadKey: "b1", lastAt: at(11) }), reply({ threadKey: "b2", lastAt: at(10) })], nextCursor: "next" },
    ]);
    expect(rows.map((r) => r.threadKey)).toEqual(["a1", "b1", "b2"]);
  });
});

describe("urlView", () => {
  it("opens a summary when the address has both ends of a period, All with one, Needs you with none", () => {
    expect(urlView({ from: "2026-12-12T08:00:00.000Z", to: "2026-12-19T08:00:00.000Z" })).toBe("summary");
    expect(urlView({ from: "2026-12-12T08:00:00.000Z", to: null })).toBe("all");
    expect(urlView({ from: null, to: "2026-12-19T08:00:00.000Z" })).toBe("all");
    expect(urlView({ from: null, to: null })).toBe("needs_you");
  });
  it("opens All, not a summary of every board, when the address names a board that isn't one of the mailboxes'", () => {
    expect(urlView({ from: "2026-12-12T08:00:00.000Z", to: "2026-12-19T08:00:00.000Z" }, false)).toBe("all");
    expect(urlView({ from: "2026-12-12T08:00:00.000Z", to: "2026-12-19T08:00:00.000Z" }, true)).toBe("summary");
  });
});
