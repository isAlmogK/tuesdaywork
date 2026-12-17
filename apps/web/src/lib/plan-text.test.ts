import { expect, test } from "vitest";
import {
  acceptError, adminsLine, askAdminLine, bannerText, deleteTeamText, emailMatches, inviteRoom, lockedTeamsLine, mailboxesUsed, mailboxRoom,
  membersUsed, PLAN_LIMIT, planHeading, planLines, planName, type PlanInfo,
} from "./plan-text";

const DAY = 86_400_000;
const at = (iso: string) => new Date(iso);

function plan(over: Partial<PlanInfo> = {}): PlanInfo {
  return {
    state: "full", status: "trial", plan: null, billing: null, trialEndsAt: "2027-03-15T10:00:00.000Z", paidUntil: null,
    endsAt: "2027-03-15T10:00:00.000Z", lockedAt: "2027-03-15T10:00:00.000Z", deleteAt: "2027-06-13T10:00:00.000Z",
    members: 4, memberLimit: null, mailboxes: 0, mailboxLimit: 5, invoiceRequestedAt: null, ...over,
  };
}

// A plan paid until 1 January 2028 (the first moment not paid for): grace to 15 January, read-only to 14 April.
const paid = (state: PlanInfo["state"]) => plan({
  state, status: "active", plan: "team", billing: "yearly", trialEndsAt: null, paidUntil: "2028-01-01T00:00:00.000Z",
  endsAt: "2028-01-15T00:00:00.000Z", lockedAt: "2028-04-14T00:00:00.000Z", deleteAt: "2028-07-13T00:00:00.000Z", memberLimit: 15,
});

test("the trial countdown starts 7 days before the end and counts calendar days", () => {
  expect(bannerText(plan(), at("2027-03-08T09:00:00Z"), true)).toBeNull();
  expect(bannerText(plan(), at("2027-03-08T11:00:00Z"), false)).toEqual({ text: "Your trial ends in 7 days.", link: false });
  expect(bannerText(plan(), at("2027-03-10T23:00:00Z"), true)).toEqual({ text: "Your trial ends in 5 days.", link: true });
  expect(bannerText(plan(), at("2027-03-14T23:59:00Z"), true)?.text).toBe("Your trial ends tomorrow.");
  expect(bannerText(plan(), at("2027-03-15T00:01:00Z"), false)).toEqual({ text: "Your trial ends today.", link: false });
});

test("grace tells admins when the plan ended and when to renew by; members see nothing", () => {
  const now = at("2028-01-03T12:00:00Z");
  expect(bannerText(paid("grace"), now, true)).toEqual({ text: "Your plan ended on 1 January. Renew by 15 January to keep working.", link: true });
  expect(bannerText(paid("grace"), now, false)).toBeNull();
});

test("read-only says so to everyone; only admins get the link", () => {
  const now = at("2028-02-01T12:00:00Z");
  expect(bannerText(paid("read_only"), now, false)).toEqual({ text: "Your plan has ended. You can read everything, but not change it.", link: false });
  expect(bannerText(paid("read_only"), now, true)?.link).toBe(true);
});

test("a paid plan, free_forever, a locked team and a team without a record show no banner", () => {
  expect(bannerText(paid("full"), at("2027-12-30T00:00:00Z"), true)).toBeNull();
  expect(bannerText(plan({ status: "free_forever", trialEndsAt: null, endsAt: null, lockedAt: null, deleteAt: null }), at("2027-03-14T00:00:00Z"), true)).toBeNull();
  expect(bannerText(plan({ state: "locked" }), at("2027-03-16T00:00:00Z"), true)).toBeNull();
  expect(bannerText(plan({ state: "locked", status: null, trialEndsAt: null, endsAt: null, lockedAt: null, deleteAt: null }), new Date(), true)).toBeNull();
});

test("the plan screen's heading names the team and the state", () => {
  expect(planHeading(plan({ state: "locked" }), "Kennel Co")).toBe("The trial for Kennel Co has ended");
  expect(planHeading(plan({ state: "locked", status: null }), "Kennel Co")).toBe("The trial for Kennel Co has ended");
  expect(planHeading(paid("locked"), "Kennel Co")).toBe("The plan for Kennel Co has ended");
  expect(planHeading(paid("read_only"), "Kennel Co")).toBe("The plan for Kennel Co has ended");
  expect(planHeading(paid("grace"), "Kennel Co")).toBe("The plan for Kennel Co has ended");
  expect(planHeading(plan(), "Kennel Co")).toBe("Kennel Co is on a free trial");
  expect(planHeading(paid("full"), "Kennel Co")).toBe("Kennel Co is on the Team plan");
  expect(planHeading(plan({ status: "free_forever" }), "Kennel Co")).toBe("Kennel Co is on Tuesday for free");
});

test("the plan screen's lines give the dates, and 'safe until' only when there is a deletion date", () => {
  expect(planLines(plan({ state: "locked" }))).toEqual(["It's locked until an admin chooses a plan.", "Your data is safe until 13 June 2027."]);
  expect(planLines(plan({ state: "locked", status: null, trialEndsAt: null, endsAt: null, lockedAt: null, deleteAt: null })))
    .toEqual(["It's locked until an admin chooses a plan."]);
  expect(planLines(paid("locked"))).toEqual(["It's locked until an admin renews the plan.", "Your data is safe until 13 July 2028."]);
  expect(planLines(paid("read_only"))).toEqual(["You can read everything, but not change it. It locks on 14 April 2028.", "Your data is safe until 13 July 2028."]);
  expect(planLines(paid("grace"))).toEqual(["It ended on 1 January 2028. Renew by 15 January 2028 to keep working."]);
  expect(planLines(plan())).toEqual(["The trial ends on 15 March 2027."]);
  expect(planLines(paid("full"))).toEqual(["Paid until 31 December 2027, billed yearly."]);
  expect(planLines(plan({ status: "free_forever", endsAt: null, deleteAt: null }))).toEqual([]);
});

test("members used, of the limit when there is one", () => {
  expect(membersUsed(plan({ members: 4, memberLimit: 15 }))).toBe("4 of 15 members");
  expect(membersUsed(plan({ members: 1, memberLimit: 15 }))).toBe("1 of 15 members");
  expect(membersUsed(plan({ members: 1, memberLimit: null }))).toBe("1 member");
  expect(membersUsed(plan({ members: 60, memberLimit: null }))).toBe("60 members");
});

test("mailboxes used, of the limit when there is one", () => {
  expect(mailboxesUsed(plan({ mailboxes: 1, mailboxLimit: 2 }))).toBe("1 of 2 mailboxes");
  expect(mailboxesUsed(plan({ mailboxes: 0, mailboxLimit: 1 }))).toBe("0 of 1 mailbox");
  expect(mailboxesUsed(plan({ mailboxes: 1, mailboxLimit: null }))).toBe("1 mailbox");
  expect(mailboxesUsed(plan({ mailboxes: 3, mailboxLimit: null }))).toBe("3 mailboxes");
});

test("Settings → Invites is full when members and waiting invitations reach the limit", () => {
  expect(inviteRoom(plan({ members: 14, memberLimit: 15 }), 0)).toEqual({ used: "14 of 15 members", full: false });
  expect(inviteRoom(plan({ members: 14, memberLimit: 15 }), 1)).toEqual({ used: "14 of 15 members, 1 invited", full: true });
  expect(inviteRoom(plan({ members: 12, memberLimit: 15 }), 2)).toEqual({ used: "12 of 15 members, 2 invited", full: false });
  expect(inviteRoom(plan({ members: 20, memberLimit: 15 }), 0)).toEqual({ used: "20 of 15 members", full: true });
  expect(inviteRoom(plan({ members: 60, memberLimit: null }), 3)).toEqual({ used: "60 members, 3 invited", full: false });
});

test("the connect-mailbox button is gone at the limit", () => {
  expect(mailboxRoom(plan({ mailboxes: 1, mailboxLimit: 2 }))).toEqual({ used: "1 of 2 mailboxes", full: false });
  expect(mailboxRoom(plan({ mailboxes: 2, mailboxLimit: 2 }))).toEqual({ used: "2 of 2 mailboxes", full: true });
  expect(mailboxRoom(plan({ mailboxes: 9, mailboxLimit: null }))).toEqual({ used: "9 mailboxes", full: false });
});

test("accepting an invitation to a full team names the team; other refusals keep the server's words", () => {
  expect(acceptError({ code: PLAN_LIMIT, message: "Your Team plan has room for 15 members." }, "Kennel Co"))
    .toBe("Kennel Co is full on its plan. Ask an admin to make room.");
  expect(acceptError({ code: "PLAN_REQUIRED", message: "This team's trial has ended." }, "Kennel Co")).toBe("This team's trial has ended.");
  expect(acceptError({}, "Kennel Co")).toBe("We couldn't accept the invitation.");
});

test("members are told who to ask", () => {
  expect(askAdminLine(plan({ state: "locked" }), "Kennel Co")).toBe("Ask an admin of Kennel Co to choose a plan.");
  expect(askAdminLine(paid("read_only"), "Kennel Co")).toBe("Ask an admin of Kennel Co to renew the plan.");
  expect(adminsLine(["Dana"])).toBe("Admin: Dana.");
  expect(adminsLine(["Dana", "Sam", "Noa"])).toBe("Admins: Dana, Sam and Noa.");
  expect(adminsLine([])).toBeNull();
});

test("deleting a team says what goes, how many lose access, and that it can't be undone", () => {
  expect(deleteTeamText(1)).toBe("Its workspaces, boards, docs and files are deleted for good. This can't be undone.");
  expect(deleteTeamText(4)).toBe("Its workspaces, boards, docs and files are deleted for good, and its 4 members lose access. This can't be undone.");
});

test("locked teams in My Work and the Inbox are one quiet line, however many there are", () => {
  expect(lockedTeamsLine([])).toBeNull();
  expect(lockedTeamsLine(["Kennel Co"])).toBe("Kennel Co needs a plan, so its work isn't shown here.");
  expect(lockedTeamsLine(["Kennel Co", "Old Mill"])).toBe("Kennel Co and Old Mill need a plan, so their work isn't shown here.");
  expect(lockedTeamsLine(["Kennel Co", "Old Mill", "Pine"])).toBe("Kennel Co, Old Mill and Pine need a plan, so their work isn't shown here.");
});

test("no banner text uses a banned character", () => {
  for (const t of [plan(), paid("grace"), paid("read_only")]) {
    for (let d = 0; d < 8; d++) {
      const b = bannerText(t, new Date(Date.parse(t.endsAt!) - d * DAY), true);
      if (b) expect(b.text).not.toMatch(/[!—]/);
    }
  }
});

test("Delete my account takes the person's own address, in any case", () => {
  expect(emailMatches(" Dana@Kennel.test ", "dana@kennel.test")).toBe(true);
  expect(emailMatches("sam@kennel.test", "dana@kennel.test")).toBe(false);
  expect(emailMatches("", "dana@kennel.test")).toBe(false);
  expect(emailMatches(undefined, "dana@kennel.test")).toBe(false);
});

test("Settings → Plan names the plan", () => {
  expect(planName(plan())).toBe("Free trial");
  expect(planName(paid("grace"))).toBe("Team plan");
  expect(planName(paid("read_only"))).toBe("Team plan, ended");
  expect(planName(plan({ status: "free_forever" }))).toBe("Free");
  expect(planName(plan({ status: null, state: "locked" }))).toBe("No plan");
});
