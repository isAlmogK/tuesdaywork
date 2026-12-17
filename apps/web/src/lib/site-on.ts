/**
 * Whether this server shows the marketing site: the landing page, prices, legal pages, comparisons and the sitemap. They
 * sell Tuesday Cloud and name the company that runs it, so only Tuesday Cloud has them (TUESDAY_PLANS=cloud).
 * TUESDAY_SITE=on or off wins either way, to work on the site or to hide it.
 */
export function siteOn(env: Record<string, string | undefined> = process.env): boolean {
  if (env.TUESDAY_SITE === "on") return true;
  if (env.TUESDAY_SITE === "off") return false;
  return env.TUESDAY_PLANS === "cloud";
}
