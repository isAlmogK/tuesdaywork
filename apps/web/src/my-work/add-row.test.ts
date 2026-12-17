import { describe, expect, it, test } from "vitest";
import type { Column } from "@/lib/types";
import { addedMessage, chipClass, chipColumns, chipDate, chipValues, pickBoard, sectionDefaults, sectionOfDate } from "./add-row";

// 2026-11-30 is a Monday.
const MON = "2026-11-30", THU = "2026-12-03", FRI = "2026-12-04", SAT = "2026-12-05", SUN = "2026-12-06";

describe("sectionDefaults", () => {
  it("Focus has no add row", () => {
    expect(sectionDefaults("focus", MON)).toBeNull();
  });
  it("Today adds today", () => {
    expect(sectionDefaults("date:today", MON)).toEqual({ date: MON, boardId: null, teamId: null });
  });
  it("This week is this Friday while it's after today, else Sunday", () => {
    expect(sectionDefaults("date:this_week", MON)!.date).toBe(FRI);
    expect(sectionDefaults("date:this_week", THU)!.date).toBe(FRI);
    expect(sectionDefaults("date:this_week", FRI)!.date).toBe(SUN);
    expect(sectionDefaults("date:this_week", SAT)!.date).toBe(SUN);
  });
  it("Next week is next week's Friday", () => {
    expect(sectionDefaults("date:next_week", MON)!.date).toBe("2026-12-11");
    expect(sectionDefaults("date:next_week", SUN)!.date).toBe("2026-12-11");
  });
  it("Later and Without a date add with no date", () => {
    expect(sectionDefaults("date:later", MON)).toEqual({ date: null, boardId: null, teamId: null });
    expect(sectionDefaults("date:no_date", MON)!.date).toBeNull();
  });
  it("board and team sections", () => {
    expect(sectionDefaults("board:b1", MON)).toEqual({ date: null, boardId: "b1", teamId: null });
    expect(sectionDefaults("team:t1", MON)).toEqual({ date: null, boardId: null, teamId: "t1" });
  });
  it("no row on Overdue, On hold, Upcoming, priority and status sections", () => {
    for (const key of ["date:overdue", "hold", "upcoming:2026-12-01", "priority:1", "status:abc", "team:calendar"]) {
      expect(sectionDefaults(key, MON)).toBeNull();
    }
  });
});

describe("sectionOfDate", () => {
  it("matches My Work's buckets", () => {
    expect(sectionOfDate(null, MON)).toBe("no_date");
    expect(sectionOfDate("2026-11-29", MON)).toBe("overdue");
    expect(sectionOfDate(MON, MON)).toBe("today");
    expect(sectionOfDate(SUN, MON)).toBe("this_week");
    expect(sectionOfDate("2026-12-13", MON)).toBe("next_week");
    expect(sectionOfDate("2026-12-14", MON)).toBe("later");
  });
});

describe("chipDate and addedMessage", () => {
  it("names today and tomorrow, else a short date", () => {
    expect(chipDate(MON, MON)).toBe("Today");
    expect(chipDate("2026-12-01", MON)).toBe("Tomorrow");
    expect(chipDate(FRI, MON)).toBe("Fri, Dec 4");
  });
  it("says where the task went, and the section when it landed elsewhere", () => {
    expect(addedMessage({ boardName: "Tasks", date: MON, today: MON, sectionKey: "date:today" })).toBe("Added to Tasks, due today");
    expect(addedMessage({ boardName: "Tasks", date: null, today: MON, sectionKey: "date:no_date" })).toBe("Added to Tasks");
    expect(addedMessage({ boardName: "Tasks", date: "2026-12-09", today: MON, sectionKey: "date:today" })).toBe("Added to Tasks, due Wed, Dec 9, in Next week");
    // Focus, board and team rows don't name a date section.
    expect(addedMessage({ boardName: "Tasks", date: "2026-12-09", today: MON, sectionKey: "focus" })).toBe("Added to Tasks, due Wed, Dec 9");
  });
});

describe("pickBoard", () => {
  const boards = [{ id: "a" }, { id: "b" }];
  it("the preferred board when listed, else the first", () => {
    expect(pickBoard(boards, "b")!.id).toBe("b");
    expect(pickBoard(boards, "gone")!.id).toBe("a");
    expect(pickBoard(boards, null)!.id).toBe("a");
    expect(pickBoard([], "a")).toBeUndefined();
  });
});

describe("chipColumns", () => {
  const col = (id: string, type: string, title: string, position: number, scope: "item" | "subitem" = "item") =>
    ({ id, boardId: "b", type, title, position, scope, settings: { labels: [] } }) as unknown as Column;
  it("finds status and priority, reading a Status titled Priority as priority", () => {
    const out = chipColumns([col("s", "status", "Status", 2), col("p", "status", "Priority", 1)]);
    expect(out.status?.id).toBe("s");
    expect(out.priority?.id).toBe("p");
  });
  it("prefers a priority-type column and skips subitem columns", () => {
    const out = chipColumns([col("p", "status", "Priority", 1), col("q", "priority", "Urgency", 3), col("x", "status", "Status", 0, "subitem")]);
    expect(out).toEqual({ status: undefined, priority: expect.objectContaining({ id: "q" }) });
  });
});
test("chipValues keeps only picked values", () => {
  const s = { id: "s" } as Column;
  const p = { id: "p" } as Column;
  expect(chipValues({ status: { column: s, value: "todo" }, priority: { column: p, value: null } })).toEqual({ s: "todo" });
});

describe("chipClass", () => {
  it("fills a chip that holds a value, with no outline", () => {
    const set = chipClass(true).split(" ");
    expect(set).toContain("bg-secondary");
    expect(set).toContain("text-secondary-foreground");
    expect(set).toContain("border-transparent");
    expect(set).not.toContain("border-input");
  });
  it("keeps the outline and muted text on an empty chip", () => {
    const empty = chipClass(false).split(" ");
    expect(empty).toContain("border-input");
    expect(empty).toContain("text-muted-foreground");
    expect(empty).not.toContain("bg-secondary");
  });
});
