import { describe, expect, it } from "vitest";
import { isPriorityLike } from "./priority-like";

describe("isPriorityLike", () => {
  it("is true for a priority column", () => expect(isPriorityLike({ type: "priority", title: "Urgency" })).toBe(true));
  it("is true for a Status column titled Priority, any case or spacing", () => expect(isPriorityLike({ type: "status", title: " priority " })).toBe(true));
  it("is false for any other Status column", () => expect(isPriorityLike({ type: "status", title: "Stage" })).toBe(false));
  it("is false for other types titled Priority", () => expect(isPriorityLike({ type: "text", title: "Priority" })).toBe(false));
});
