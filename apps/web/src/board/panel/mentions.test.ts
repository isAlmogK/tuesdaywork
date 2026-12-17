import { expect, test } from "vitest";
import { filterMembers, insertMention, mentionQuery, mentionedIds } from "./mentions";

const ada = { userId: "u1", name: "Ada Lovelace", email: "ada@example.com", role: "admin" as const };
const grace = { userId: "u2", name: "", email: "grace@example.com", role: "member" as const };

test("an @ at the start of a word opens the picker", () => {
  expect(mentionQuery("Hi @ad", 6)).toEqual({ start: 3, query: "ad" });
  expect(mentionQuery("@", 1)).toEqual({ start: 0, query: "" });
  expect(mentionQuery("mail@ada", 8)).toBeNull();
  expect(mentionQuery("Hi @ada there", 13)).toBeNull();
});

test("picking a person replaces the query with their name", () => {
  expect(insertMention("Hi @ad thanks", 3, 6, "Ada Lovelace")).toEqual({ text: "Hi @Ada Lovelace thanks", caret: 16 });
  expect(insertMention("@a", 0, 2, "Ada")).toEqual({ text: "@Ada ", caret: 5 });
});

test("members match by any word of their name or by email", () => {
  expect(filterMembers([ada, grace], "lov")).toEqual([ada]);
  expect(filterMembers([ada, grace], "gr")).toEqual([grace]);
  expect(filterMembers([ada, grace], "")).toEqual([ada, grace]);
});

test("only names still in the text are sent as mentions", () => {
  const picked = [{ userId: "u1", name: "Ada Lovelace" }, { userId: "u2", name: "grace@example.com" }, { userId: "u1", name: "Ada Lovelace" }];
  expect(mentionedIds("Thanks @Ada Lovelace!", picked)).toEqual(["u1"]);
});
