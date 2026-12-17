import { HONEYPOT_FIELD } from "@tuesday/core/form-text";
import { expect, test } from "vitest";
import { HONEYPOT_INPUT, HONEYPOT_LABEL } from "./honeypot";

// Browsers and password managers fill fields whose name or label looks like contact details. A filled honeypot drops the
// submission while it looks sent, so nothing about this field may look like one.
const AUTOFILL_WORDS = /web|site|url|homepage|company|name|mail|phone|tel|address|city|zip|org/i;

test("the honeypot's name and label give autofill nothing to match", () => {
  expect(HONEYPOT_FIELD).not.toMatch(AUTOFILL_WORDS);
  expect(HONEYPOT_LABEL).not.toMatch(AUTOFILL_WORDS);
});

test("the honeypot input opts out of browser autofill and the common password managers", () => {
  expect(HONEYPOT_INPUT).toMatchObject({
    name: HONEYPOT_FIELD, type: "text", tabIndex: -1, autoComplete: "off",
    "data-1p-ignore": true, "data-lpignore": "true", "data-bwignore": true, "data-form-type": "other",
  });
});
