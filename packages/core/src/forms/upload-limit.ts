import { and, count, eq, gt, lt } from "drizzle-orm";
import { ownTx } from "../automations/own.ts";
import type { Db } from "../db/client.ts";
import { formUploadStarts } from "../db/schema/forms.ts";
import { RATE_UPLOADS_PER_FORM_PER_HOUR, RATE_UPLOADS_PER_IP_PER_10_MIN } from "../form-text.ts";
import { withAccount } from "../runtime/tenant.ts";
import { type FormPlans, loadFormByToken } from "./public.ts";
import { hashIp } from "./spam.ts";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * Counts a public form's recent upload starts in Postgres and records this one. "limited" past 30 per IP in 10
 * minutes or 500 per form in an hour; rows older than a day are deleted as it goes.
 */
export async function admitFormUpload(
  deps: { db: Db; formSecret: string; now?: () => Date } & FormPlans, token: string, ip: string | null,
): Promise<"ok" | "unavailable" | "limited"> {
  const now = deps.now?.() ?? new Date();
  const loaded = await loadFormByToken(deps.db, token, { plans: deps.plans });
  if (!loaded || !loaded.form.enabled) return "unavailable";
  const { form, accountId } = loaded;
  const ipHash = hashIp(deps.formSecret, ip);
  return withAccount(deps.db, accountId, async (tx) => {
    const { own } = ownTx(tx, accountId);
    const mine = and(own(formUploadStarts), eq(formUploadStarts.formId, form.id));
    await tx.delete(formUploadStarts).where(and(mine, lt(formUploadStarts.createdAt, new Date(now.getTime() - DAY_MS))));
    const [perIp] = await tx.select({ n: count() }).from(formUploadStarts)
      .where(and(mine, eq(formUploadStarts.ipHash, ipHash), gt(formUploadStarts.createdAt, new Date(now.getTime() - 10 * MINUTE_MS))));
    const [perForm] = await tx.select({ n: count() }).from(formUploadStarts)
      .where(and(mine, gt(formUploadStarts.createdAt, new Date(now.getTime() - HOUR_MS))));
    if ((perIp?.n ?? 0) >= RATE_UPLOADS_PER_IP_PER_10_MIN || (perForm?.n ?? 0) >= RATE_UPLOADS_PER_FORM_PER_HOUR) return "limited";
    await tx.insert(formUploadStarts).values({ accountId, formId: form.id, ipHash, createdAt: now });
    return "ok";
  });
}
