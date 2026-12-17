import { expect, test } from "vitest";
import { writeRuleNotifications } from "../src/automations/notify.ts";
import { withAccount } from "../src/runtime/tenant.ts";
import { addMember, createTestAccount, db } from "./helpers.ts";

test("rule notifications reach current members, the rule's maker included", async () => {
  const a = await createTestAccount();
  const mate = await addMember(a.accountId);
  const outsider = await createTestAccount();
  const ws = await a.call("workspaces.create", { name: "Ops" });
  const board = await a.call("boards.create", { workspaceId: ws.id, name: "Launch" });
  const item = await a.call("items.create", { boardId: board.id, name: "Ship" });
  const summary = "Ship is due · When Due date arrives at 09:00, notify the people in Owner";
  const write = (recipients: string[]) => withAccount(db, a.accountId, (tx) =>
    writeRuleNotifications(tx, { accountId: a.accountId, actorId: a.userId, itemId: item.id, recipients, summary }));
  expect((await write([a.userId, mate.userId, mate.userId, outsider.userId])).sort()).toEqual([a.userId, mate.userId].sort());
  expect((await a.call("inbox.list", {})).entries).toMatchObject([{ kind: "automation", itemId: item.id, actorId: a.userId, summary }]);
  expect((await mate.call("inbox.list", {})).entries.map((e) => e.kind)).toEqual(["automation"]);
  expect(await write([])).toEqual([]);
});
