import { expect, test } from "vitest";
import { waitForToken } from "./turnstile-token";

test("waitForToken gives a token at once when the check has passed", async () => {
  expect(await waitForToken(() => "tok", { tries: 3, everyMs: 1 })).toBe("tok");
});

test("waitForToken waits for a check that is still running", async () => {
  let asked = 0;
  expect(await waitForToken(() => (++asked < 3 ? "" : "tok"), { tries: 5, everyMs: 1 })).toBe("tok");
});

test("waitForToken gives up with nothing, so a blocked check ends in a message and not a stuck button", async () => {
  expect(await waitForToken(() => "", { tries: 3, everyMs: 1 })).toBe("");
});
