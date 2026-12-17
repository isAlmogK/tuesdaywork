import { describe, expect, it } from "vitest";
import { firstMyWorkDateColumn, isMyWorkDateType, myWorkRank, nextMyWorkRank, rankChanges } from "./my-work-rank";

const c = (id: string, type: string, rank?: number) => ({ id, type, settings: rank === undefined ? {} : { myWorkDateRank: rank } });

describe("my-work-rank", () => {
  it("knows the date types", () => {
    expect(isMyWorkDateType("date")).toBe(true);
    expect(isMyWorkDateType("timeline")).toBe(true);
    expect(isMyWorkDateType("text")).toBe(false);
  });
  it("reads a rank", () => {
    expect(myWorkRank(c("a", "date", 2))).toBe(2);
    expect(myWorkRank(c("a", "date"))).toBeNull();
  });
  it("the next rank goes last", () => {
    expect(nextMyWorkRank([])).toBe(1);
    expect(nextMyWorkRank([c("a", "date", 2), c("b", "timeline", 5), c("x", "text", 9)])).toBe(6);
    expect(nextMyWorkRank([c("a", "date", 100)])).toBe(100);
  });
  it("rankChanges numbers the checked columns 1, 2, … and clears the others, sending only changes", () => {
    const cols = [c("start", "date"), c("end", "date", 1), c("tl", "timeline", 2), c("x", "text")];
    expect(rankChanges(cols, ["tl", "end"])).toEqual([
      { columnId: "end", rank: 2 },
      { columnId: "tl", rank: 1 },
    ]);
    expect(rankChanges(cols, [])).toEqual([
      { columnId: "end", rank: null },
      { columnId: "tl", rank: null },
    ]);
    expect(rankChanges(cols, ["end", "tl"])).toEqual([]);
  });
});

describe("firstMyWorkDateColumn", () => {
  const col = (id: string, type: string, position: number, rank?: number, scope = "item") =>
    ({ id, type, scope, position, settings: rank === undefined ? {} : { myWorkDateRank: rank } });
  it("the lowest rank, else the first Date, else the first Timeline; item columns only", () => {
    expect(firstMyWorkDateColumn([col("s", "date", 1), col("e", "date", 2, 2), col("t", "timeline", 0, 1)])!.id).toBe("t");
    expect(firstMyWorkDateColumn([col("t", "timeline", 0), col("d", "date", 5)])!.id).toBe("d");
    expect(firstMyWorkDateColumn([col("t", "timeline", 3)])!.id).toBe("t");
    expect(firstMyWorkDateColumn([col("x", "date", 0, 1, "subitem")])).toBeUndefined();
  });
});
