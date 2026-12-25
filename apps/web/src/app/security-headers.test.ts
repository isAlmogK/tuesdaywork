import { expect, test } from "vitest";
// @ts-expect-error Next's own matcher for header sources, bundled without types.
import * as matcher from "next/dist/compiled/path-to-regexp";
import nextConfig from "../../next.config";

const { pathToRegexp } = matcher as { pathToRegexp(source: string): RegExp };

/** Every header next.config.ts sends with a path, in lower case. A later rule wins, as in Next. */
async function headersFor(path: string): Promise<Record<string, string>> {
  const sent: Record<string, string> = {};
  for (const rule of await nextConfig.headers!()) {
    if (!pathToRegexp(rule.source).test(path)) continue;
    for (const { key, value } of rule.headers) sent[key.toLowerCase()] = value;
  }
  return sent;
}

test("any site can put a public form in a frame", async () => {
  const sent = await headersFor("/f/OhN4bMMOITRQi0d3fRc9Q0PPtuPqXlwA");
  expect(sent["content-security-policy"]).toBe("frame-ancestors *; base-uri 'self'; object-src 'none'; form-action 'self'");
  // Browsers without frame-ancestors obey this one, so a form must not send it at all.
  expect(sent).not.toHaveProperty("x-frame-options");
  expect(sent["x-content-type-options"]).toBe("nosniff");
  expect(sent["referrer-policy"]).toBe("strict-origin-when-cross-origin");
});

test.each(["/", "/my-work", "/sign-in", "/boards/abc", "/folders/abc", "/files", "/api/forms/abc", "/oauth/consent", "/settings/team", "/feedback"])(
  "%s can't be put in a frame", async (path) => {
    const sent = await headersFor(path);
    expect(sent["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(sent["x-frame-options"]).toBe("DENY");
  },
);
