import { expect, test } from "vitest";
import { addMember, createTestAccount } from "./helpers.ts";

const localTime = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));

test("the team time zone is unset (UTC) until an admin sets it", async () => {
  const a = await createTestAccount();
  expect(await a.call("settings.getTimeZone", {})).toEqual({ timeZone: null, effective: "UTC" });
  expect(await a.call("settings.setTimeZone", { timeZone: "Europe/London" })).toEqual({ timeZone: "Europe/London", effective: "Europe/London" });
  const mate = await addMember(a.accountId, "member");
  expect(await mate.call("settings.getTimeZone", {})).toEqual({ timeZone: "Europe/London", effective: "Europe/London" });
  await expect(mate.call("settings.setTimeZone", { timeZone: "Asia/Tokyo" })).rejects.toMatchObject({ code: "forbidden" });
  await expect(a.call("settings.setTimeZone", { timeZone: "Mars/Olympus" })).rejects.toMatchObject({ code: "invalid", message: expect.stringContaining("Unknown time zone") });
  const other = await createTestAccount();
  expect(await other.call("settings.getTimeZone", {})).toEqual({ timeZone: null, effective: "UTC" });
});

test("changing the zone moves schedule rules to 09:00 in the new zone", async () => {
  const a = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const rule = await a.call("automations.create", {
    boardId: board.id, trigger: { type: "schedule", every: "day", time: "09:00" }, actions: [{ type: "create_item", groupId: board.groups[0]!.id, name: "Daily" }],
  });
  expect(localTime(rule.nextRunAt!, "UTC")).toBe("09:00");
  await a.call("settings.setTimeZone", { timeZone: "Pacific/Auckland" });
  const [moved] = (await a.call("automations.list", { boardId: board.id })).automations;
  expect(localTime(moved!.nextRunAt!, "Pacific/Auckland")).toBe("09:00");
});
