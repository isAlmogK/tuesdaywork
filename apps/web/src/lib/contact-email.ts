/** TUESDAY_CONTACT_EMAIL, or null when it isn't set. Read at request time. */
export function contactEmail(): string | null {
  return process.env.TUESDAY_CONTACT_EMAIL?.trim() || null;
}
