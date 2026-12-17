// In-memory capture of emailed links for end-to-end tests. Only active when TUESDAY_E2E=1.
// Stored on globalThis because each Next route is bundled separately but shares one process.
const store = globalThis as typeof globalThis & { __tuesdayMailbox?: Map<string, string[]> };

export function e2eEnabled(): boolean {
  // Never on the live server, whatever its settings say: these features hand out sign-in links.
  return process.env.TUESDAY_E2E === "1" && process.env.VERCEL_ENV !== "production";
}

export function captureLink(email: string, link: string): void {
  const box = (store.__tuesdayMailbox ??= new Map());
  const key = email.toLowerCase();
  box.set(key, [...(box.get(key) ?? []), link]);
}

export function latestMagicLink(email: string): string | null {
  const links = store.__tuesdayMailbox?.get(email.toLowerCase()) ?? [];
  return links.findLast((link) => link.includes("/magic-link/verify")) ?? null;
}
