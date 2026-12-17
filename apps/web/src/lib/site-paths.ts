/** The case study's address. Written here, not in its own file, so the top bar doesn't load every story for a link. */
export const CASE_STUDY_PATH = "/customers/dogbase";

/**
 * The marketing site: public, light only, outside the app frame. The comparison pages live under /vs/; the answer pages
 * (components/site/guides.ts) and the case study (components/site/case-study.ts) are listed here by hand so this file,
 * which the proxy and the theme load, stays small.
 */
export const SITE_PATHS = [
  "/", "/contact", "/privacy", "/terms", "/dpa",
  "/pricing", "/self-hosted", "/mcp-server", "/sales-email", "/open-source-monday-alternative",
  "/about", CASE_STUDY_PATH,
] as const;

/** A page's own share image, with any hash Next adds: /pricing/opengraph-image-1a2b3c, /customers/x/twitter-image. */
const SHARE_IMAGE = /^((?:\/[\w-]+)+)\/(?:opengraph|twitter)-image(?:[-.][\w.-]*)?$/;

export const isSitePath = (pathname: string) => {
  if ((SITE_PATHS as readonly string[]).includes(pathname) || pathname.startsWith("/vs/")) return true;
  const page = SHARE_IMAGE.exec(pathname)?.[1];
  return page !== undefined && (SITE_PATHS as readonly string[]).includes(page);
};
