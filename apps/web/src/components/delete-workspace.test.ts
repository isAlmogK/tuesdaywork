import { expect, test } from "vitest";
import { countsOf, deleteWorkspaceDescription, nameMatches, pageInWorkspace } from "./delete-workspace";

test("the description lists what goes, leaving zero counts out", () => {
  expect(deleteWorkspaceDescription({ boards: 4, folders: 2, docs: 3, files: 5 }))
    .toBe("Its 4 boards, 2 folders, 3 docs and 5 files go with it, with every item and update inside. This can't be undone.");
  expect(deleteWorkspaceDescription({ boards: 1, folders: 0, docs: 1, files: 0 }))
    .toBe("Its 1 board and 1 doc go with it, with every item and update inside. This can't be undone.");
  expect(deleteWorkspaceDescription({ boards: 1, folders: 0, docs: 0, files: 0 }))
    .toBe("Its 1 board goes with it, with every item and update inside. This can't be undone.");
  expect(deleteWorkspaceDescription({ boards: 0, folders: 0, docs: 0, files: 1 }))
    .toBe("Its 1 file goes with it. This can't be undone.");
  expect(deleteWorkspaceDescription({ boards: 0, folders: 0, docs: 0, files: 0 })).toBe("This can't be undone.");
});

test("the name must match exactly, ignoring spaces at the ends", () => {
  expect(nameMatches(" Marketing ", "Marketing")).toBe(true);
  expect(nameMatches("marketing", "Marketing")).toBe(false);
  expect(nameMatches("", "Marketing")).toBe(false);
  expect(nameMatches("Market", "Marketing")).toBe(false);
});

const ws = { id: "w1", boards: [{ id: "b1" }], folders: [{ id: "f1" }], docs: [{ id: "d1" }] };

test("pages inside the workspace", () => {
  for (const p of ["/workspaces/w1", "/boards/b1", "/boards/b1/kanban", "/folders/f1", "/docs/d1"]) expect(pageInWorkspace(p, ws)).toBe(true);
  for (const p of ["/my-work", "/workspaces/w2", "/boards/b2", "/boards/b10", "/docs/d2", "/settings"]) expect(pageInWorkspace(p, ws)).toBe(false);
});

test("countsOf counts the sidebar's lists", () => {
  expect(countsOf({ boards: [1, 2], folders: [], docs: [1], files: [1, 2, 3] })).toEqual({ boards: 2, folders: 0, docs: 1, files: 3 });
});
