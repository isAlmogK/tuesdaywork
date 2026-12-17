import { expect, test, vi } from "vitest";
import { toFailure } from "./to-failure";

class FakeTuesdayError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

test("core errors keep their code and message", () => {
  expect(toFailure(new FakeTuesdayError("not_found", "Board not found"))).toEqual({ ok: false, code: "not_found", message: "Board not found" });
  expect(toFailure(new FakeTuesdayError("invalid", "Invalid value for Status"))).toMatchObject({ code: "invalid" });
  expect(toFailure(new FakeTuesdayError("plan_required", "This team's trial has ended."))).toEqual({ ok: false, code: "plan_required", message: "This team's trial has ended." });
});

test("anything else becomes a generic message and is logged", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(toFailure(new Error("connection refused"))).toEqual({ ok: false, code: "unknown", message: "Something went wrong. Try again." });
  expect(toFailure(new FakeTuesdayError("weird", "x")).code).toBe("unknown");
  expect(log).toHaveBeenCalledTimes(2);
  log.mockRestore();
});

test("invalid errors keep their field details for the form", () => {
  const err = Object.assign(new FakeTuesdayError("invalid", "This rule can't be saved."), { details: { fields: { "actions.0.groupId": "No group" } } });
  expect(toFailure(err)).toEqual({ ok: false, code: "invalid", message: "This rule can't be saved.", details: { fields: { "actions.0.groupId": "No group" } } });
});
