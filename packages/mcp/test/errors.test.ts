import { TuesdayError } from "@tuesday/core/errors";
import { expect, test } from "vitest";
import { toolError } from "../src/errors.ts";

test("plan_required tells the agent what happened, where to go and not to retry", () => {
  const message = "This team's trial has ended. An admin can choose a plan at https://tuesday.test/plan.";
  expect(toolError(new TuesdayError("plan_required", message))).toEqual({
    isError: true,
    content: [{
      type: "text",
      text: `plan_required: ${message}\nThis team's trial or plan has ended. Tell the user; an admin can choose or renew a plan. Don't retry.`,
    }],
  });
});
