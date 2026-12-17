import { expect, test } from "vitest";
import { failureResponse, failureStatus, okResponse, textFailure } from "./route-result";

test("failure codes map to HTTP statuses", async () => {
  expect([failureStatus("unauthorized"), failureStatus("forbidden"), failureStatus("not_found"), failureStatus("invalid"), failureStatus("conflict"), failureStatus("plan_required"), failureStatus("unknown")])
    .toEqual([401, 403, 404, 400, 409, 402, 500]);
  const res = failureResponse({ ok: false, code: "not_found", message: "File not found" });
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ ok: false, code: "not_found", message: "File not found" });
  const ok = okResponse({ a: 1 }, 201);
  expect(ok.status).toBe(201);
  expect(await ok.json()).toEqual({ ok: true, data: { a: 1 } });
  const text = textFailure({ ok: false, code: "not_found", message: "File not found" });
  expect(text.status).toBe(404);
  expect(await text.text()).toBe("File not found");
});
