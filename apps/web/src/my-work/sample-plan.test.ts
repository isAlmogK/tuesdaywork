import { describe, expect, it } from "vitest";
import { samplePlan, todayIn } from "./sample-plan";

describe("samplePlan", () => {
  const plan = samplePlan("2026-12-02");

  it("has three groups and eight items", () => {
    expect(plan.groups.map((g) => g.name)).toEqual(["This week", "Next up", "Done"]);
    expect(plan.items).toHaveLength(8);
  });
  it("puts every item in one of its groups", () => {
    const names = new Set(plan.groups.map((g) => g.name));
    for (const item of plan.items) expect(names.has(item.group)).toBe(true);
  });
  it("dates the work around today: one overdue, one today, the rest ahead or done", () => {
    const due = plan.items.map((i) => i.due);
    expect(due.filter((d) => d < "2026-12-02")).toHaveLength(3); // one overdue and the two done ones
    expect(due).toContain("2026-12-02");
    expect(plan.items.filter((i) => i.group === "Done").every((i) => i.status === "Done")).toBe(true);
    expect(plan.items.filter((i) => i.group !== "Done" && i.due < "2026-12-02")).toHaveLength(1);
  });
  it("uses only the labels a new board has", () => {
    for (const item of plan.items) {
      expect(["In Progress", "Done", "Stuck", null]).toContain(item.status);
      expect(["Critical", "High", "Medium", "Low", null]).toContain(item.priority);
    }
  });
  it("crosses a month end", () => {
    expect(samplePlan("2026-12-31").items.find((i) => i.name === "Book the demo recording")?.due).toBe("2027-01-02");
  });
});

describe("todayIn", () => {
  const late = new Date("2026-12-02T23:30:00Z");
  it("is the calendar day in the time zone", () => {
    expect(todayIn(late, "Asia/Tokyo")).toBe("2026-12-03");
    expect(todayIn(late, "America/New_York")).toBe("2026-12-02");
  });
  it("falls back to UTC with no zone or an unknown one", () => {
    expect(todayIn(late, null)).toBe("2026-12-02");
    expect(todayIn(late, "Not/AZone")).toBe("2026-12-02");
  });
});
