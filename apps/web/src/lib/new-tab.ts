const OURS = "https://tuesdaywork.com";

/** Spread on a link: one to another site opens in a new tab; our own pages and files, mail and app links stay put. */
export function newTab(href: string, rel = ""): { target?: "_blank"; rel?: string } {
  const outside = /^https?:\/\//i.test(href) && href !== OURS && !href.startsWith(`${OURS}/`);
  if (!outside) return rel ? { rel } : {};
  return { target: "_blank", rel: rel ? `${rel} noopener` : "noopener" };
}
