import { expect, test } from "vitest";
import {
  calendarStorageKey, collapsedGroupsKey, loadCollapsedGroups, loadStoredView, saveCollapsedGroups, saveStoredView, timelineStorageKey,
  viewStorageKey,
} from "./storage";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

const broken = {
  getItem: (): string | null => { throw new Error("blocked"); },
  setItem: () => { throw new Error("blocked"); },
  removeItem: () => { throw new Error("blocked"); },
};

test("the last view is kept per user and board, and the default view clears it", () => {
  const storage = memoryStorage();
  const key = viewStorageKey("u1", "b1");
  expect(key).toBe("tuesday.view.u1.b1");
  saveStoredView(storage, key, "g=groups&hide=c1");
  expect(loadStoredView(storage, key)).toBe("g=groups&hide=c1");
  expect(loadStoredView(storage, viewStorageKey("u2", "b1"))).toBeNull();
  saveStoredView(storage, key, "");
  expect(storage.map.has(key)).toBe(false);
});

test("blocked or missing storage never throws", () => {
  expect(loadStoredView(broken, "k")).toBeNull();
  expect(() => saveStoredView(broken, "k", "g=groups")).not.toThrow();
  expect(loadStoredView(null, "k")).toBeNull();
  expect(() => saveStoredView(null, "k", "g=groups")).not.toThrow();
});

test("the Calendar's column and month are kept per user and board, apart from the view", () => {
  const storage = memoryStorage();
  const key = calendarStorageKey("u1", "b1");
  expect(key).toBe("tuesday.calendar.u1.b1");
  expect(key).not.toBe(viewStorageKey("u1", "b1"));
  saveStoredView(storage, key, "cal=c1&month=2026-12");
  expect(loadStoredView(storage, key)).toBe("cal=c1&month=2026-12");
});

test("the Timeline's column, first day and zoom have their own key", () => {
  const key = timelineStorageKey("u1", "b1");
  expect(key).toBe("tuesday.timeline.u1.b1");
  expect(key).not.toBe(calendarStorageKey("u1", "b1"));
});

test("collapsed groups are kept per user and board, and an empty set clears the key", () => {
  const storage = memoryStorage();
  const key = collapsedGroupsKey("u1", "b1");
  expect(key).toBe("tuesday.collapsed.u1.b1");
  saveCollapsedGroups(storage, key, new Set(["g1", "v:c1:done"]));
  expect([...loadCollapsedGroups(storage, key)]).toEqual(["g1", "v:c1:done"]);
  expect(loadCollapsedGroups(storage, collapsedGroupsKey("u2", "b1")).size).toBe(0);
  expect(loadCollapsedGroups(storage, collapsedGroupsKey("u1", "b2")).size).toBe(0);
  saveCollapsedGroups(storage, key, new Set());
  expect(storage.map.has(key)).toBe(false);
});

test("bad or blocked storage means every group starts open, and failed writes are ignored", () => {
  const storage = memoryStorage();
  storage.setItem("k", "{not json");
  expect(loadCollapsedGroups(storage, "k").size).toBe(0);
  storage.setItem("k", JSON.stringify({ g1: true }));
  expect(loadCollapsedGroups(storage, "k").size).toBe(0);
  storage.setItem("k", JSON.stringify(["g1", 2]));
  expect([...loadCollapsedGroups(storage, "k")]).toEqual(["g1"]);
  expect(loadCollapsedGroups(broken, "k").size).toBe(0);
  expect(loadCollapsedGroups(null, "k").size).toBe(0);
  expect(() => saveCollapsedGroups(broken, "k", new Set(["g1"]))).not.toThrow();
});
