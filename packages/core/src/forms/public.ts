import { and, eq, sql } from "drizzle-orm";
import { ownTx } from "../automations/own.ts";
import type { Db } from "../db/client.ts";
import { member } from "../db/schema/auth.ts";
import { forms } from "../db/schema/forms.ts";
import { columns } from "../db/schema/work.ts";
import {
  type FormAccess, type FormDesign, type HiddenField, type PublicQuestion, toFormDesign, toHiddenFields, toPublicQuestions,
} from "../form-text.ts";
import { isWorking, loadAccess } from "../plans/access.ts";
import type { PlansMode } from "../plans/plans.ts";
import { withAccount } from "../runtime/tenant.ts";

export interface FormSession { accountId: string }
export interface PublicForm {
  token: string; title: string; intro: string; access: FormAccess; design: FormDesign; questions: PublicQuestion[];
  /** Hidden Text questions, filled from URL parameters (or their fallback) rather than shown. */
  hidden: HiddenField[];
}
export type PublicFormResult = { status: "ok"; form: PublicForm } | { status: "unavailable" } | { status: "sign_in" };

export type FormRow = typeof forms.$inferSelect;
export type FormColumnRow = typeof columns.$inferSelect;
export interface LoadedForm { accountId: string; form: FormRow; columns: FormColumnRow[]; creatorRole: string | null }

/** Tokens are 32 URL-safe characters; anything else never reaches the database. */
const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

/** tuesday_form_by_token: the only way to a form without a team. Its id and account id, or null. */
export async function formByToken(db: Db, token: string): Promise<{ id: string; accountId: string } | null> {
  if (!TOKEN.test(token)) return null;
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local role tuesday_app`);
    const res = await tx.execute(sql`select id, account_id from tuesday_form_by_token(${token}::text)`);
    const row = (res.rows as { id: string; account_id: string }[])[0];
    return row ? { id: row.id, accountId: row.account_id } : null;
  });
}

/** TUESDAY_PLANS. cloud: a team whose trial or plan has ended has no open forms. Absent: off. */
export interface FormPlans { plans?: PlansMode }

/**
 * The form, its board's item columns and its creator's role, read under the form's own team. Null when there is no such
 * form, or (plans cloud) its team is not working: the page shows its closed state and uploads are refused.
 */
export async function loadFormByToken(db: Db, token: string, opts: FormPlans = {}): Promise<LoadedForm | null> {
  const found = await formByToken(db, token);
  if (!found) return null;
  return withAccount(db, found.accountId, async (tx) => {
    if (opts.plans === "cloud" && !isWorking(await loadAccess(tx, found.accountId, new Date()))) return null;
    const { own } = ownTx(tx, found.accountId);
    const [form] = await tx.select().from(forms).where(and(own(forms), eq(forms.id, found.id)));
    if (!form) return null;
    const cols = await tx.select().from(columns).where(and(own(columns), eq(columns.boardId, form.boardId), eq(columns.scope, "item")));
    // member is Better Auth's table with no row-level security: filter by the team explicitly.
    const [creator] = await tx.select({ role: member.role }).from(member)
      .where(and(eq(member.organizationId, found.accountId), eq(member.userId, form.createdBy)));
    return { accountId: found.accountId, form, columns: cols, creatorRole: creator?.role ?? null };
  });
}

const toShape = (c: FormColumnRow) => ({ id: c.id, title: c.title, type: c.type, scope: c.scope, settings: c.settings });

/**
 * What the public page shows. Unknown, closed and orphaned forms, and (plans cloud) forms of a team that is not working,
 * are unavailable; team forms need a session in their team.
 */
export async function publicForm(db: Db, token: string, session: FormSession | null, opts: FormPlans = {}): Promise<PublicFormResult> {
  const loaded = await loadFormByToken(db, token, opts);
  if (!loaded || !loaded.form.enabled || !loaded.creatorRole) return { status: "unavailable" };
  if (loaded.form.access === "team" && session?.accountId !== loaded.accountId) return { status: "sign_in" };
  const { form } = loaded;
  return {
    status: "ok",
    form: {
      token: form.token, title: form.title, intro: form.intro, access: form.access, design: toFormDesign(form.design),
      questions: toPublicQuestions(form.questions, loaded.columns.map(toShape)),
      hidden: toHiddenFields(form.questions, loaded.columns.map(toShape)),
    },
  };
}
