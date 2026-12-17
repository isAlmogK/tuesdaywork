import { accountSettings } from "../db/schema/my-work.ts";
import { safeTimeZone } from "../my-work/days.ts";
import type { OwnTx } from "./own.ts";

/** The team's IANA time zone for schedules and date triggers; UTC until an admin sets one. */
export async function teamTimeZone(ctx: OwnTx): Promise<string> {
  const [row] = await ctx.tx.select({ timeZone: accountSettings.timeZone }).from(accountSettings).where(ctx.own(accountSettings));
  return safeTimeZone(row?.timeZone);
}
