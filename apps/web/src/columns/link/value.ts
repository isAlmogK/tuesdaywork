import { fail, ok, type Parsed } from "../shared/parse";

export interface LinkValue { url: string; text?: string }

export function parseLink(input: string, previous: LinkValue | undefined): Parsed<LinkValue> {
  const raw = input.trim();
  if (!raw) return ok(null);
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return fail("Enter a web address like example.com");
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname) return fail("Enter a web address like example.com");
  return ok(previous?.text ? { url: url.href, text: previous.text } : { url: url.href });
}

export function linkLabel(value: LinkValue): string {
  if (value.text) return value.text;
  try {
    const url = new URL(value.url);
    return `${url.hostname.replace(/^www\./, "")}${url.pathname}`.replace(/\/$/, "");
  } catch {
    return value.url;
  }
}
