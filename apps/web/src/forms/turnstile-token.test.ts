import { expect, test } from "vitest";
import { parseSubmission } from "./render";
import { addToken, waitForToken } from "./turnstile-token";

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

test("addToken puts the token of a check that finishes late in the submission, over the empty one read at first", async () => {
  const data = new FormData();
  data.append("cf-turnstile-response", "");
  let asked = 0;
  expect(await addToken(data, () => (++asked < 3 ? "" : "tok"), { tries: 5, everyMs: 1 })).toBe(true);
  expect(data.getAll("cf-turnstile-response")).toEqual(["tok"]);
  expect(parseSubmission([], data).turnstileToken).toBe("tok");
});

test("addToken says no when the check never passes, so the page sends nothing", async () => {
  expect(await addToken(new FormData(), () => "", { tries: 3, everyMs: 1 })).toBe(false);
});
