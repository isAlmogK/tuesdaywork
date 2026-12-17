import { resolveAppUrl } from "@/lib/app-url";
import { contactEmail } from "@/lib/contact-email";
import { securityTxt } from "@/lib/security-txt";
import { siteOn } from "@/lib/site-on";

// The address and the expiry are read on each request, so Expires never goes stale in a cached copy.
export const dynamic = "force-dynamic";

/** Public: the proxy lets /.well-known/ through without a session. */
export function GET() {
  // Without an address or the /contact page (a self-hosted server) there is nowhere to send people.
  if (!contactEmail() && !siteOn()) return new Response("Not found", { status: 404 });
  return new Response(securityTxt({ email: contactEmail(), appUrl: resolveAppUrl(), now: new Date() }), {
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}
