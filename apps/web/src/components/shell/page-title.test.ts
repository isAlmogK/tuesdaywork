import { expect, test } from "vitest";
import type { SidebarWorkspace } from "@/lib/types";
import { pageTitle } from "./page-title";

const workspaces: SidebarWorkspace[] = [{
  id: "w1", name: "Marketing", icon: "folder", color: "blue", position: 1, createdAt: "2026-11-01T00:00:00.000Z",
  boards: [{ id: "b1", name: "Product launch", icon: "layout-grid", color: "blue", folderId: null, position: 1, createdAt: "2026-11-01T00:00:00.000Z" }],
  folders: [{ id: "f1", name: "Plans", icon: "folder", color: "gray", parentId: null, position: 1, createdAt: "2026-11-01T00:00:00.000Z" }],
  docs: [{ id: "d1", title: "Launch brief", folderId: null }],
  files: [],
}];

test("fixed pages have their own names", () => {
  expect(pageTitle("/my-work", workspaces, "Northwind")).toBe("My Work");
  expect(pageTitle("/inbox", workspaces, "Northwind")).toBe("Inbox");
  expect(pageTitle("/settings/members", workspaces, "Northwind")).toBe("Settings");
});

test("boards, docs and folders take their names from the sidebar", () => {
  expect(pageTitle("/boards/b1", workspaces, "Northwind")).toBe("Product launch");
  expect(pageTitle("/docs/d1", workspaces, "Northwind")).toBe("Launch brief");
  expect(pageTitle("/folders/f1", workspaces, "Northwind")).toBe("Plans");
});

test("a workspace page takes the workspace's name", () => {
  expect(pageTitle("/workspaces/w1", workspaces, "Northwind")).toBe("Marketing");
  expect(pageTitle("/workspaces/nope", workspaces, "Northwind")).toBe("Northwind");
});

test("anything else falls back", () => {
  expect(pageTitle("/boards/unknown", workspaces, "Northwind")).toBe("Northwind");
  expect(pageTitle("/", workspaces, "Northwind")).toBe("Northwind");
});
