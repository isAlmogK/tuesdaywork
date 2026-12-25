/**
 * The app's public address: BETTER_AUTH_URL when set; else, in production on Vercel, the project's production address
 * (the shortest custom domain, or its vercel.app address); else a Vercel preview's own branch address; else localhost.
 * Magic links, invitations and automation emails point here.
 */
export function resolveAppUrl(env: Record<string, string | undefined> = process.env): string {
  if (env.BETTER_AUTH_URL) return env.BETTER_AUTH_URL;
  if (env.VERCEL_ENV === "production" && env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (env.VERCEL_BRANCH_URL) return `https://${env.VERCEL_BRANCH_URL}`;
  return "http://localhost:3000";
}
