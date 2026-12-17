// The big free email providers, for the nudge to sign up with a work address (onboarding). Pure, so Client Components
// can use it. The whole domain must match: gmail.com.example.com is a company's own domain.
const PERSONAL = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com", "icloud.com", "me.com", "mac.com",
  "aol.com", "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.de", "gmx.net", "web.de", "mail.com", "yandex.com", "yandex.ru",
  "zoho.com", "fastmail.com", "hey.com", "tutanota.com", "qq.com", "163.com",
]);
/** Yahoo's country domains: yahoo.fr, yahoo.co.uk, yahoo.com.au. */
const YAHOO_COUNTRY = /^yahoo\.(?:[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/;

/** Whether the address is at one of the big free providers. Case and spaces at the ends don't matter. */
export function isPersonalEmail(email: string): boolean {
  const at = email.trim().toLowerCase().split("@");
  const domain = at.length === 2 && at[0] ? at[1]! : "";
  return PERSONAL.has(domain) || YAHOO_COUNTRY.test(domain);
}
