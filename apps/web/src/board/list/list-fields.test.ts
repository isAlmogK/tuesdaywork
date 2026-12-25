import { describe, expect, it } from "vitest";
import { listFields } from "./list-fields";

const col = (id: string, type: string, title = id, position = 0) => ({ id, type, title, position, scope: "item", settings: {} }) as never;

describe("listFields", () => {
  it("takes the first Status that isn't a priority and the first Date; people are left to the item panel", () => {
    const f = listFields([col("p", "status", "Priority", 1), col("s", "status", "Stage", 2), col("o", "people", "Owner", 3), col("d", "date", "Due", 4), col("d2", "date", "Review", 5)]);
    expect(f).toEqual({ status: expect.objectContaining({ id: "s" }), date: expect.objectContaining({ id: "d" }) });
  });
  it("falls back to a Timeline when the board has no Date column", () => {
    expect(listFields([col("t", "timeline", "Run")]).date?.id).toBe("t");
  });
  it("leaves out what the board doesn't have", () => {
    expect(listFields([col("n", "text", "Notes")])).toEqual({});
  });
  it("reads columns in position order", () => {
    expect(listFields([col("b", "date", "B", 2), col("a", "date", "A", 1)]).date?.id).toBe("a");
  });
});
