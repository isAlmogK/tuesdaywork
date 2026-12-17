import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth-card";
import { LINK_EXPIRED, readSignInParams } from "@/lib/auth-helpers";
import { TermsConsent } from "@/components/terms-consent";
import { plans, signupGate, turnstileSiteKey } from "@/lib/core";
import { currentSession } from "@/lib/session";
import { InviteOnlyNotice } from "./invite-only-notice";
import { SignInForm } from "./sign-in-form";

export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { next, expired, notAllowed } = readSignInParams(await searchParams, signupGate.mode === "invite");
  if (await currentSession()) redirect(next ?? "/");
  const googleEnabled = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  return (
    <AuthCard title="Sign in to Tuesday" description="We'll email you a sign-in link. No password needed.">
      {notAllowed ? <InviteOnlyNotice /> : null}
      {expired ? (
        <p role="status" className="mb-4 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{LINK_EXPIRED}</p>
      ) : null}
      <SignInForm next={next} googleEnabled={googleEnabled} turnstileSiteKey={turnstileSiteKey} />
      {plans === "cloud" ? <TermsConsent /> : null}
    </AuthCard>
  );
}
