import { expect, test } from "vitest";
import { itemForAi, type AiCopyInput } from "./copy-for-ai";

const status = { id: "c-status", title: "Status", type: "status", scope: "item" as const, settings: { labels: [{ id: "todo", name: "To Do", color: "gray" }, { id: "done", name: "Done", color: "green" }] } };
const notes = { id: "c-notes", title: "Notes", type: "long_text", scope: "item" as const, settings: {} };
const owner = { id: "c-owner", title: "Owner", type: "people", scope: "item" as const, settings: {} };
const formula = { id: "c-f", title: "Score", type: "formula", scope: "item" as const, settings: { expression: "1" } };
const subStatus = { ...status, id: "s-status", scope: "subitem" as const };

const base: AiCopyInput = {
  item: { id: "i1", boardId: "b1", groupId: "g1", parentId: null, name: "Check k9 comments", values: { "c-status": "todo", "c-notes": "Line one\nLine two", "c-owner": ["u1"], "c-f": 3 } },
  board: { name: "Tasks", groups: [{ id: "g1", name: "This sprint" }] },
  columns: [status, notes, owner, formula],
  subitemColumns: [subStatus],
  members: [{ userId: "u1", name: "Dana Levi", email: "dana@example.com" }, { userId: "u2", name: "", email: "sam@example.com" }],
  subitems: [{ name: "Reproduce", values: { "s-status": "done" }, done: true }, { name: "Fix", values: {}, done: false }],
  comments: [
    { authorId: "u2", body: "First, **bold**", createdAt: "2026-11-27T14:30:00.000Z", files: [] },
    { authorId: "u1", body: "", createdAt: "2026-11-28T09:05:00.000Z", files: [{ name: "log.txt" }, { name: "shot.png" }] },
  ],
  origin: "https://tuesday.test",
};

test("an item copies as markdown: title, place, link, fields, subitems and updates oldest first", () => {
  expect(itemForAi(base)).toBe([
    "# Check k9 comments",
    "",
    "Board: Tasks · Group: This sprint",
    "Link: https://tuesday.test/boards/b1?item=i1",
    "",
    "## Fields",
    "- Status: To Do",
    "- Notes:",
    "  Line one",
    "  Line two",
    "- Owner: Dana Levi",
    "",
    "## Subitems (2)",
    "- [x] Reproduce — Status: Done",
    "- [ ] Fix",
    "",
    "## Updates (2)",
    "",
    "### sam@example.com · 2026-11-27 14:30 UTC",
    "First, **bold**",
    "",
    "### Dana Levi · 2026-11-28 09:05 UTC",
    "Files: log.txt, shot.png",
    "",
  ].join("\n"));
});

test("empty sections are left out, a subitem names its parent, and a removed person reads as a former member", () => {
  const text = itemForAi({
    ...base,
    item: { ...base.item, parentId: "p1", values: {} },
    parentName: "Parent task",
    subitems: [],
    comments: [
      { authorId: "gone", body: "Hi", createdAt: "2026-11-27T14:30:00.000Z", files: [] },
      { authorId: null, body: "Bye", createdAt: "2026-11-27T14:31:00.000Z", files: [] },
    ],
  });
  expect(text).toContain("Board: Tasks · Group: This sprint · Subitem of: Parent task");
  expect(text).not.toContain("## Fields");
  expect(text).not.toContain("## Subitems");
  expect(text).toContain("### Former member · 2026-11-27 14:30 UTC\nHi");
  expect(text).toContain("### Deleted user · 2026-11-27 14:31 UTC\nBye");
});
