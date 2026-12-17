import { expect, test } from "vitest";
import { boardsInput, boardsText, canConnect, groupByWorkspace, mailboxState, newPeopleBoard, readWithAiHint, sharedBoards, warmupAnswer } from "./mailbox-format";

const ago = () => "2 minutes ago";
const base = { status: "active" as const, lastError: null, lastSyncedAt: "2026-12-14T09:00:00.000Z", boards: [{ id: "b1", name: "Leads", isDefault: true }] };

test("mailboxState says how the mailbox is doing and what to do about a problem", () => {
  expect(mailboxState(base, ago)).toEqual({ label: "Active", detail: "Checked 2 minutes ago", problem: false });
  expect(mailboxState({ ...base, lastSyncedAt: null }, ago)).toEqual({ label: "Active", detail: "The first check runs within a minute", problem: false });
  expect(mailboxState({ ...base, lastError: "Couldn't reach Google: timeout" }, ago)).toEqual({ label: "Active", detail: "Couldn't reach Google: timeout", problem: true });
  expect(mailboxState({ ...base, status: "paused", lastError: "Its board was deleted. Choose a board in Settings → Email." }, ago))
    .toEqual({ label: "Paused", detail: "Its board was deleted. Choose a board to start again.", problem: true });
  expect(mailboxState({ ...base, status: "needs_attention", lastError: "Invalid credentials" }, ago))
    .toEqual({ label: "Needs attention", detail: "Invalid credentials. Enter a new app password to start again.", problem: true });
  expect(mailboxState({ ...base, status: "needs_attention", lastError: null }, ago).detail).toBe("Google refused the sign-in. Enter a new app password to start again.");
  // Connected with no board: nothing is wrong, and nothing is read.
  expect(mailboxState({ ...base, boards: [], lastSyncedAt: null }, ago))
    .toEqual({ label: "Not reading yet", detail: "Choose a board in Edit mailbox to start reading its mail.", problem: false });
  expect(mailboxState({ ...base, boards: [], status: "needs_attention", lastError: "Invalid credentials" }, ago).label).toBe("Needs attention");
});

test("canConnect needs an address, a name and a password; a board can wait", () => {
  const full = { address: "sales@x.test", name: "Alex", password: "abcd efgh ijkl mnop" };
  expect(canConnect(full)).toBe(true);
  expect(canConnect({ ...full, address: "sales" })).toBe(false);
  expect(canConnect({ ...full, name: "  " })).toBe(false);
  expect(canConnect({ ...full, password: "" })).toBe(false);
});

const boards = [
  { id: "b1", name: "Leads", workspace: "Sales" },
  { id: "b2", name: "Partners", workspace: "Sales" },
  { id: "b3", name: "Hiring", workspace: "People" },
];

test("groupByWorkspace keeps the page's order and puts each board under its workspace", () => {
  expect(groupByWorkspace(boards)).toEqual([
    { workspace: "Sales", boards: [boards[0], boards[1]] },
    { workspace: "People", boards: [boards[2]] },
  ]);
  expect(groupByWorkspace([])).toEqual([]);
});

test("newPeopleBoard is the chosen board while ticked, else the only ticked board, else none", () => {
  expect(newPeopleBoard(["b1", "b2"], "b2")).toBe("b2");
  expect(newPeopleBoard(["b1"], "")).toBe("b1");
  expect(newPeopleBoard(["b1"], "b2")).toBe("b1");
  expect(newPeopleBoard(["b1", "b3"], "b2")).toBe("");
  expect(newPeopleBoard([], "b1")).toBe("");
});

test("boardsInput sends every ticked board with the board for new people first", () => {
  expect(boardsInput(["b3", "b1", "b2"], "b2", boards)).toEqual({ boardIds: ["b2", "b1", "b3"], boardId: "b2" });
  expect(boardsInput(["b3"], "", boards)).toEqual({ boardIds: ["b3"], boardId: "b3" });
  // A ticked board the page doesn't list (none should be) is still sent, last.
  expect(boardsInput(["bx", "b1"], "b1", boards)).toEqual({ boardIds: ["b1", "bx"], boardId: "b1" });
  // No board ticked: the mailbox works with none, and there is no board for new people to send.
  expect(boardsInput([], "b1", boards)).toEqual({ boardIds: [] });
  expect(boardsInput([], "", [])).toEqual({ boardIds: [] });
  expect(boardsInput(["b1", "b2"], "", boards)).toBeNull();
  expect(boardsInput(["b1", "b2"], "b3", boards)).toBeNull();
});

test("boardsText lists a mailbox's boards, the board for new people first", () => {
  const two = [{ id: "b1", name: "Leads", isDefault: true }, { id: "b2", name: "Partners", isDefault: false }];
  expect(boardsText({ boardId: "b2", boards: two })).toBe("Partners, Leads");
  expect(boardsText({ boardId: "b1", boards: two })).toBe("Leads, Partners");
  // Paused: the board for new people was deleted, the others stay.
  expect(boardsText({ boardId: null, boards: [two[1]!] })).toBe("Partners");
  expect(boardsText({ boardId: null, boards: [] })).toBe("No board");
});

test("sharedBoards lists the boards with two or more mailboxes and each one's default", () => {
  const list = [
    { id: "m1", address: "a@x.test", boards: [{ id: "b1", name: "Leads", isDefault: true }, { id: "b2", name: "Partners", isDefault: true }] },
    { id: "m2", address: "b@x.test", boards: [{ id: "b1", name: "Leads", isDefault: false }] },
    { id: "m3", address: "c@x.test", boards: [{ id: "b1", name: "Leads", isDefault: false }, { id: "b3", name: "Hiring", isDefault: true }] },
  ];
  expect(sharedBoards(list)).toEqual([{
    boardId: "b1", boardName: "Leads", defaultId: "m1",
    mailboxes: [{ id: "m1", address: "a@x.test" }, { id: "m2", address: "b@x.test" }, { id: "m3", address: "c@x.test" }],
  }]);
  expect(sharedBoards(list.slice(0, 1))).toEqual([]);
});

test("warmupAnswer fills the field with the tag, or says why there is none", () => {
  expect(warmupAnswer({ tag: " wu-x1 ", reason: null })).toEqual({ tag: "wu-x1", message: null });
  expect(warmupAnswer({ tag: null, reason: "Instantly doesn't know this mailbox." })).toEqual({ tag: null, message: "Instantly doesn't know this mailbox." });
  expect(warmupAnswer({ tag: "", reason: null })).toEqual({ tag: null, message: "Instantly has no warm-up tag for this mailbox." });
});

test("the Read replies with AI hint says where reply text goes, and where to set a key when the team has none", () => {
  expect(readWithAiHint(true)).toEqual({ hint: "Each reply's text goes to Anthropic with your team's key, to label it.", keyMissing: null });
  expect(readWithAiHint(false).keyMissing).toBe("Add your team's Anthropic key in Settings → AI keys.");
});
