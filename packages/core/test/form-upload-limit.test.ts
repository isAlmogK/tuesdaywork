import { expect, test } from "vitest";
import { RATE_UPLOADS_PER_FORM_PER_HOUR, RATE_UPLOADS_PER_IP_PER_10_MIN } from "../src/form-text.ts";
import { admitFormUpload } from "../src/forms/upload-limit.ts";
import { createTestAccount, db } from "./helpers.ts";

/** A published form on a new team's board, as in form-submit.test.ts. */
async function setupForm() {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Sales" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Demo Request" });
  const form = await a.call("forms.create", { boardId: board.id, title: "Demo Request" });
  await a.call("forms.publish", { formId: form.id });
  return { a, board, form };
}

test("upload starts are limited per IP and per form, and only count the form's own team", async () => {
  const { form } = await setupForm();
  let clock = Date.now();
  const deps = { db, formSecret: "upload-limit-secret", now: () => new Date(clock) };
  for (let i = 0; i < RATE_UPLOADS_PER_IP_PER_10_MIN; i++) expect(await admitFormUpload(deps, form.token, "203.0.113.7")).toBe("ok");
  expect(await admitFormUpload(deps, form.token, "203.0.113.7")).toBe("limited");
  expect(await admitFormUpload(deps, form.token, "198.51.100.9")).toBe("ok"); // another IP
  clock += 11 * 60 * 1000;
  expect(await admitFormUpload(deps, form.token, "203.0.113.7")).toBe("ok"); // the window passed

  const other = await setupForm(); // another team's form: its own counts
  expect(await admitFormUpload(deps, other.form.token, "203.0.113.7")).toBe("ok");
});

test("an unknown or closed form is unavailable", async () => {
  const deps = { db, formSecret: "upload-limit-secret" };
  expect(await admitFormUpload(deps, "no-such-token", "203.0.113.7")).toBe("unavailable");
  const { a, form } = await setupForm();
  await a.call("forms.update", { formId: form.id, enabled: false });
  expect(await admitFormUpload(deps, form.token, "203.0.113.7")).toBe("unavailable");
});

test("the per-form hourly cap applies across IPs", async () => {
  const { form } = await setupForm();
  const deps = { db, formSecret: "upload-limit-secret" };
  for (let i = 0; i < RATE_UPLOADS_PER_FORM_PER_HOUR; i++) await admitFormUpload(deps, form.token, `10.0.${Math.floor(i / 250)}.${i % 250}`);
  expect(await admitFormUpload(deps, form.token, "192.0.2.1")).toBe("limited");
}, 60_000);
