// en-GB: "A, B and C", without the serial comma, as in the rest of Tuesday's copy.
const list = new Intl.ListFormat("en-GB", { style: "long", type: "conjunction" });

/** The consent page's lines for the teams a grant will reach (every team the person is in). */
export function consentCopy(appName: string, email: string, teams: string[]) {
  const one = teams.length === 1;
  return {
    description: one ? `${appName} will act as ${email} in the team ${teams[0]}.` : `${appName} will act as ${email} in your teams ${list.format(teams)}.`,
    scope: `Read and change workspaces, boards, items and comments in ${one ? teams[0] : "each of these teams"}`,
  };
}

/** Where Claude and ChatGPT receive access. Anyone can register an app under any name, so only the address tells them apart. */
const KNOWN_HOSTS = new Set(["claude.ai", "claude.com", "chatgpt.com"]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Where approving sends access, from the request's redirect_uri. The library checked that address against the app's own
 * and signed the request, so a changed one can't be approved.
 */
export function destination(appName: string, redirectUri: string | undefined): { line: string; known: boolean; warning?: string } {
  const warning = `Tuesday can't confirm this is ${appName}: apps choose their own name. Approve only if you started this yourself and know the address above.`;
  const url = redirectUri && URL.canParse(redirectUri) ? new URL(redirectUri) : null;
  if (!url) return { line: "This link doesn't say where access goes.", known: false, warning };
  const web = url.protocol === "https:" || url.protocol === "http:";
  if (!web) return { line: `Access goes to an app on this device (${url.protocol}).`, known: false, warning };
  if (LOCAL_HOSTS.has(url.hostname)) return { line: "Access goes to an app on this computer.", known: true };
  const line = `Access goes to ${url.hostname}.`;
  return url.protocol === "https:" && KNOWN_HOSTS.has(url.hostname) ? { line, known: true } : { line, known: false, warning };
}
