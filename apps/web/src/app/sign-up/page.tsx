import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth-card";
import { SIGN_UP } from "@/components/site/content";
import { TermsConsent } from "@/components/terms-consent";
import { plans, turnstileSiteKey } from "@/lib/core";
import { currentSession } from "@/lib/session";
import { SignInForm } from "../sign-in/sign-in-form";

export const metadata: Metadata = { title: "Sign up · Tuesday", robots: { index: false } };

/** Where the site's "Start your free trial" goes: sign-in's form (a new email gets an account) under its own words. */
export default async function SignUpPage() {
  if (await currentSession()) redirect("/");
  const googleEnabled = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  const cloud = plans === "cloud";
  return (
    <AuthCard title={cloud ? SIGN_UP.cta : "Create your account"} description={cloud ? SIGN_UP.note : "We'll email you a link. No password needed."}>
      <SignInForm next={null} googleEnabled={googleEnabled} turnstileSiteKey={turnstileSiteKey} />
      {cloud ? <TermsConsent /> : null}
      <p className="mt-4 text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/sign-in" className="font-medium text-foreground underline underline-offset-4">Sign in</Link>
      </p>
    </AuthCard>
  );
}
