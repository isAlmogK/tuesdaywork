"use server";

import type { UnsubscribeResult } from "@tuesday/core";
import { unsubscribeLink } from "@/lib/core";
import type { Result } from "@/lib/result";

/** The page's "Turn off emails" button. Returns Result and never throws. */
export async function turnOffEmails(token: string): Promise<Result<UnsubscribeResult>> {
  try {
    return { ok: true, data: await unsubscribeLink(token) };
  } catch (err) {
    console.error("[tuesday] unsubscribe failed", err instanceof Error ? err.message : err);
    return { ok: false, code: "unknown", message: "Couldn't change your email settings. Try again." };
  }
}
