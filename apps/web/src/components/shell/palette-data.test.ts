import { describe, expect, it } from "vitest";
import { addRecent, flattenTree, freshRecent, loadRecent, opensPalette, rank, rememberRecent, saveRecent, type PaletteEntry } from "./palette-data";

const e = (title: string, kind: PaletteEntry["kind"] = "board"): PaletteEntry => ({ kind, id: title, title, href: `/x/${title}`, hint: "" });

describe("rank", () => {
  const entries = [e("Content calendar"), e("Launch"), e("Product launch plan"), e("Relaunch notes"), e("Hiring")];
  it("puts a title that starts with the query first, then a word that does, then any match", () => {
    expect(rank(entries, "lau").map((x) => x.title)).toEqual(["Launch", "Product launch plan", "Relaunch notes"]);
  });
  it("ignores case and surrounding space", () => expect(rank(entries, "  HIR ").map((x) => x.title)).toEqual(["Hiring"]));
  it("returns nothing for an empty query", () => expect(rank(entries, " ")).toEqual([]));
  it("caps the list", () => expect(rank(Array.from({ length: 20 }, (_, i) => e(`Board ${i}`)), "board", 6)).toHaveLength(6));
  it("also matches extra words when given, after title matches", () => {
    const withWords: (PaletteEntry & { words?: string })[] = [{ ...e("Sign out"), words: "log out" }, e("Outbox")];
    expect(rank(withWords, "out", 6, (x) => x.words ?? "").map((x) => x.title)).toEqual(["Outbox", "Sign out"]);
    expect(rank(withWords, "log", 6, (x) => x.words ?? "").map((x) => x.title)).toEqual(["Sign out"]);
  });
});

describe("flattenTree", () => {
  const tree = [{ id: "w", name: "Studio", icon: "rocket", color: "blue", position: 1, createdAt: "", files: [],
    boards: [{ id: "b1", name: "Launch", folderId: "f2", icon: "table", color: "green" }, { id: "b2", name: "Hiring", folderId: null }],
    folders: [{ id: "f", name: "Q1", parentId: null }, { id: "f2", name: "Ads", parentId: "f" }], docs: [{ id: "d", title: "Plan", folderId: null }] }];
  it("lists workspaces, folders, boards and docs with where they live as the hint", () => {
    const flat = flattenTree(tree as never);
    expect(flat.find((x) => x.id === "b1")).toMatchObject({ kind: "board", title: "Launch", href: "/boards/b1", hint: "Studio / Q1 / Ads", icon: "table", color: "green" });
    expect(flat.find((x) => x.id === "b2")).toMatchObject({ hint: "Studio" });
    expect(flat.find((x) => x.id === "d")).toMatchObject({ kind: "doc", title: "Plan", href: "/docs/d" });
    expect(flat.find((x) => x.id === "f")).toMatchObject({ kind: "folder", href: "/folders/f", hint: "Studio" });
    expect(flat.find((x) => x.id === "f2")).toMatchObject({ hint: "Studio / Q1" });
    expect(flat.find((x) => x.id === "w")).toMatchObject({ kind: "workspace", href: "/workspaces/w", hint: "Workspace", icon: "rocket" });
  });
  it("lists a doc with no title as Untitled", () => {
    const flat = flattenTree([{ ...tree[0], docs: [{ id: "d", title: "", folderId: null }] }] as never);
    expect(flat.find((x) => x.id === "d")?.title).toBe("Untitled");
  });
});

describe("addRecent", () => {
  it("puts the newest first, without duplicates, and keeps five", () => {
    let list: PaletteEntry[] = [];
    for (const t of ["a", "b", "c", "d", "e", "f", "c"]) list = addRecent(list, e(t));
    expect(list.map((x) => x.title)).toEqual(["c", "f", "e", "d", "b"]);
  });
  it("treats the same id of another kind as another entry", () => {
    expect(addRecent([e("a", "doc")], e("a", "board"))).toHaveLength(2);
  });
});

describe("freshRecent", () => {
  it("drops boards and docs gone from the tree, takes the tree's current names and keeps items as saved", () => {
    const tree = [{ ...e("Launch v2"), id: "b1" }];
    const saved = [{ ...e("Launch"), id: "b1" }, { ...e("Old"), id: "gone" }, { ...e("Gone doc", "doc"), id: "d" }, e("Write post", "item")];
    expect(freshRecent(saved, tree).map((x) => x.title)).toEqual(["Launch v2", "Write post"]);
  });
});

describe("loadRecent and saveRecent", () => {
  function memory(initial: Record<string, string> = {}) {
    const data = { ...initial };
    return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } };
  }
  it("keeps a list per team", () => {
    const s = memory();
    saveRecent(s, "t1", [e("a")]);
    expect(Object.keys(s.data)).toEqual(["tuesday:recent:t1"]);
    expect(loadRecent(s, "t1").map((x) => x.title)).toEqual(["a"]);
    expect(loadRecent(s, "t2")).toEqual([]);
  });
  it("returns nothing for a missing, broken or wrong-shaped value, and skips bad entries", () => {
    expect(loadRecent(memory(), "t")).toEqual([]);
    expect(loadRecent(memory({ "tuesday:recent:t": "{not json" }), "t")).toEqual([]);
    expect(loadRecent(memory({ "tuesday:recent:t": "{\"a\":1}" }), "t")).toEqual([]);
    const mixed = JSON.stringify([e("ok"), { kind: "board", id: 3 }, null, { ...e("x"), kind: "spaceship" }]);
    expect(loadRecent(memory({ "tuesday:recent:t": mixed }), "t").map((x) => x.title)).toEqual(["ok"]);
  });
  it("rememberRecent puts the entry first and saves an item without its status", () => {
    const s = memory();
    rememberRecent(s, "t", e("a"));
    rememberRecent(s, "t", { ...e("Write post", "item"), status: { name: "Done", color: "green" } });
    const list = loadRecent(s, "t");
    expect(list.map((x) => x.title)).toEqual(["Write post", "a"]);
    expect(list[0]).not.toHaveProperty("status");
  });
  it("survives storage that throws", () => {
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); } };
    expect(loadRecent(broken, "t")).toEqual([]);
    expect(() => saveRecent(broken, "t", [e("a")])).not.toThrow();
    expect(loadRecent(null, "t")).toEqual([]);
  });
});

describe("opensPalette", () => {
  const el = (tagName: string, inside: string | null = null, editable = false) =>
    ({ tagName, isContentEditable: editable, closest: (s: string) => (inside && s.includes(inside) ? {} : null) });
  const key = (target: unknown, over: Partial<{ key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) =>
    opensPalette({ key: "k", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, target: target as EventTarget, ...over });

  it("⌘K and Ctrl+K toggle it anywhere, typing included", () => {
    expect(key(el("INPUT"), { metaKey: true })).toBe("toggle");
    expect(key(el("DIV", '[role="dialog"]'), { ctrlKey: true, key: "K" })).toBe("toggle");
    expect(key(el("BODY"), { metaKey: true, shiftKey: true })).toBe(null);
    expect(key(el("BODY"))).toBe(null);
  });
  it("/ opens it only outside text fields, menus and dialogs", () => {
    expect(key(el("BODY"), { key: "/" })).toBe("open");
    expect(key(el("BUTTON"), { key: "/" })).toBe("open");
    expect(key(el("INPUT"), { key: "/" })).toBe(null);
    expect(key(el("TEXTAREA"), { key: "/" })).toBe(null);
    expect(key(el("DIV", null, true), { key: "/" })).toBe(null);
    expect(key(el("DIV", '[role="menu"]'), { key: "/" })).toBe(null);
    expect(key(el("DIV", '[role="dialog"]'), { key: "/" })).toBe(null);
    expect(key(el("BODY"), { key: "/", metaKey: true })).toBe(null);
  });
});
