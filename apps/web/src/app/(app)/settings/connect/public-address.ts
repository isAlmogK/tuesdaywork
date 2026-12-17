const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])$|\.(localhost|test)$/;

/** Claude's connectors call Tuesday from Anthropic's servers, so they need a public HTTPS address. */
export function needsPublicAddress(appUrl: string): boolean {
  const url = new URL(appUrl);
  return url.protocol !== "https:" || LOCAL_HOST.test(url.hostname);
}
