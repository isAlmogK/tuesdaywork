import { expect, test } from "vitest";
import { describeEntry, emptyInbox, entryTarget, entryTitle, repliesHref, showsBoard } from "./describe";
import { readInboxUrl } from "./replies-format";

const e = (kind: "mention" | "assigned" | "comment" | "automation", actorName: string | null = "Dana") =>
  ({ kind, actorName }) as Parameters<typeof describeEntry>[0];

test("each kind reads as a short sentence", () => {
  expect(describeEntry(e("mention"))).toBe("Dana mentioned you");
  expect(describeEntry(e("assigned"))).toBe("Dana assigned you");
  expect(describeEntry(e("comment"))).toBe("Dana commented");
  expect(describeEntry(e("automation", null))).toBe("An automation");
  expect(describeEntry(e("comment", null))).toBe("Someone commented");
});

test("an email entry leads with Email, whoever the email is from", () => {
  expect(describeEntry({ kind: "email", actorName: null })).toBe("Email");
});

test("a replies summary reads as one, and an entry without an item names none", () => {
  expect(describeEntry({ kind: "summary", actorName: null })).toBe("Replies summary");
  expect(entryTitle({ kind: "summary", actorName: null, itemName: null })).toBe("Replies summary");
  expect(entryTitle({ kind: "mention", actorName: "Dana", itemName: "Ship" })).toBe("Dana mentioned you on Ship");
});

const META = { boardId: "0b5c3a52-2f0e-4d43-9d55-7d1f5c1b2a10", from: "2026-12-14T09:00:00.000Z", to: "2026-12-15T09:00:00.000Z" };

test("a summary opens the Replies tab on its board and time range, which the Inbox reads back", () => {
  const href = repliesHref(META);
  expect(href).toBe(`/inbox?tab=replies&board=${META.boardId}&from=2026-12-14T09%3A00%3A00.000Z&to=2026-12-15T09%3A00%3A00.000Z`);
  expect(readInboxUrl(new URL(href, "http://t.test").searchParams)).toEqual({ tab: "replies", board: META.boardId, from: META.from, to: META.to });
  expect(entryTarget({ kind: "summary", itemId: null, meta: META })).toEqual({ kind: "replies", meta: META, href });
});

test("an entry on an item opens the item, an email entry on its emails", () => {
  expect(entryTarget({ kind: "email", itemId: "i1", meta: null })).toEqual({ kind: "item", itemId: "i1", tab: "emails" });
  expect(entryTarget({ kind: "mention", itemId: "i1" })).toEqual({ kind: "item", itemId: "i1", tab: null });
});

test("an entry with no item and no summary opens nothing and shows no board", () => {
  expect(entryTarget({ kind: "summary", itemId: null, meta: null })).toBeNull();
  expect(entryTarget({ kind: "email", itemId: null })).toBeNull();
  expect(showsBoard({ kind: "email", itemId: null, meta: null })).toBe(false);
  expect(showsBoard({ kind: "summary", itemId: null, meta: META })).toBe(true);
  expect(showsBoard({ kind: "mention", itemId: "i1" })).toBe(true);
});

test("the empty Inbox says what's missing and offers one action", () => {
  expect(emptyInbox("all")).toEqual({
    message: "Nothing in your Inbox.",
    hint: "Mentions, assignments and replies on your items show up here.",
    action: { label: "Open My Work", to: "my-work" },
  });
  expect(emptyInbox("unread")).toEqual({
    message: "No unread entries.",
    hint: "Everything here has been read.",
    action: { label: "Show all", to: "all" },
  });
});
