import Link from "next/link";

const link = "underline underline-offset-4 hover:text-foreground";

/** Under sign-in and "Name your team", on Tuesday Cloud only: what continuing agrees to. */
export function TermsConsent() {
  return (
    <p className="mt-4 text-xs text-muted-foreground">
      By continuing you agree to the <Link href="/terms" className={link}>Terms</Link> and{" "}
      <Link href="/privacy" className={link}>Privacy policy</Link>.
    </p>
  );
}
