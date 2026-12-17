import { expect, it } from "vitest";
import { fanOut, splitFailures } from "./fan-out";

const t = (id: string) => ({ team: { id, name: id } });
it("keeps the teams that answer and reports the ones that fail or time out", async () => {
  const out = await fanOut([t("a"), t("b"), t("c")], async ({ team }) => {
    if (team.id === "b") throw new Error("boom");
    if (team.id === "c") await new Promise((r) => setTimeout(r, 50));
    return team.id;
  }, 10);
  expect(out.map((o) => [o.team.id, o.result.ok])).toEqual([["a", true], ["b", false], ["c", false]]);
  expect(out[2]!.result).toMatchObject({ ok: false, code: "timeout" });
});

it("a team whose plan has ended is left out quietly, not reported as failed", async () => {
  const out = await fanOut([t("a"), t("b"), t("c")], async ({ team }) => {
    if (team.id === "b") throw Object.assign(new Error("This team's trial has ended."), { code: "plan_required" });
    if (team.id === "c") throw Object.assign(new Error("Not found"), { code: "not_found" });
    return team.id;
  });
  expect(out[1]!.result).toMatchObject({ ok: false, code: "plan_required" });
  const { failed, locked } = splitFailures(out);
  expect(failed.map((x) => x.id)).toEqual(["c"]);
  expect(locked.map((x) => x.id)).toEqual(["b"]);
  expect(splitFailures([])).toEqual({ failed: [], locked: [] });
});
