/**
 * The company that runs Tuesday, as the Estonian Commercial Code (§ 15) and the Information Society Services Act (§ 4)
 * ask a website to show it. Written once: the legal pages and the footer read it. No imports, so the footer's client
 * code can use it.
 */
export const COMPANY = {
  name: "Almog Ventures OÜ",
  registryCode: "17462207",
  /** Street and city; the country is apart, since /privacy already says "registered in Estonia". */
  address: "Juhkentali 8, 10132 Tallinn",
  country: "Estonia",
} as const;

/** The footer's company line. */
export const COMPANY_LINE = `${COMPANY.name} · Registry code ${COMPANY.registryCode} · ${COMPANY.address}, ${COMPANY.country}`;
