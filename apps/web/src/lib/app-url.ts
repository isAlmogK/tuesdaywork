/**
 * The app's public address: BETTER_AUTH_URL (production sets it), else a Vercel preview's own branch address, else
 * localhost. Magic links, invitations and automation emails point here.
 */
export function resolveAppUrl(env: Record<string, string | undefined> = process.env): string {
  if (env.BETTER_AUTH_URL) return env.BETTER_AUTH_URL;
  if (env.VERCEL_BRANCH_URL) return `https://${env.VERCEL_BRANCH_URL}`;
  return "http://localhost:3000";
}
