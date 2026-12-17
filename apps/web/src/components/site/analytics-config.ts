/** Vercel Web Analytics is on only for Tuesday Cloud, which sets TUESDAY_ANALYTICS=vercel. Self-hosted never loads it. */
export const analyticsEnabled = (env: Record<string, string | undefined>) => env.TUESDAY_ANALYTICS === "vercel";
