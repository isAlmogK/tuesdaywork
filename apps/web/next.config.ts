import type { NextConfig } from "next";

// Next reads .env files only from apps/web. Load the monorepo's root .env as well. Variables that are
// already set (CI, Playwright's web server) win over the file.
try {
  process.loadEnvFile("../../.env");
} catch {
  // No root .env (CI or a deployment): use the real environment.
}

// The policy names only what no page needs; limiting script and connection addresses as well needs a report-only period
// first.
const policy = (frameAncestors: string) => ({
  key: "Content-Security-Policy", value: `frame-ancestors ${frameAncestors}; base-uri 'self'; object-src 'none'; form-action 'self'`,
});
const COMMON_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
];
// Nothing embeds Tuesday in a frame, except a public form: people put those on their own sites. X-Frame-Options has no
// "any site" value, so a form's page leaves it out.
const SECURITY_HEADERS = [policy("'none'"), { key: "X-Frame-Options", value: "DENY" }, ...COMMON_HEADERS];
const FORM_HEADERS = [policy("*"), ...COMMON_HEADERS];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      // /api/files sends its own, stricter policy with each file.
      { source: "/((?!api/files/|f/).*)", headers: SECURITY_HEADERS },
      { source: "/f/:path+", headers: FORM_HEADERS },
      // These addresses carry a secret (a token or an invitation): never pass them on to another site.
      ...["/unsubscribe", "/accept-invite/:path*"].map((source) => ({ source, headers: [{ key: "Referrer-Policy", value: "no-referrer" }] })),
    ];
  },
  // Turbopack compiles workspace packages on its own; this keeps a webpack build working too.
  transpilePackages: ["@tuesday/core", "@tuesday/mcp", "@tuesday/rest"],
  // exceljs (spreadsheet imports, in @tuesday/core) is CommonJS with optional native deps: load it at runtime.
  // imapflow and mailparser (connected mailboxes) are Node libraries with optional dependencies too.
  serverExternalPackages: ["exceljs", "imapflow", "mailparser"],
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
