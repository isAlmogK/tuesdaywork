import { INVITE_ONLY } from "@/lib/auth-helpers";

/** Shown when sign-up is invite-only and this email can't create an account. Used by the sign-in and sign-up pages and their form. */
export function InviteOnlyNotice() {
  return <p role="status" className="mb-4 rounded-md border px-3 py-2 text-sm">{INVITE_ONLY}</p>;
}
