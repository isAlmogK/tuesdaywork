import type { NextConfig } from "next";

// Next reads .env files only from apps/web. Load the monorepo's root .env as well. Variables that are
// already set (CI, Playwright's web server) win over the file.
try {
  process.loadEnvFile("../../.env");
} catch {
  // No root .env (CI or a deployment): use the real environment.
}

// Nothing embeds Tuesday in a frame. The policy names only what no page needs; limiting script and connection addresses
// as well needs a report-only period first.
const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      // /api/files sends its own, stricter policy with each file.
      { source: "/((?!api/files/).*)", headers: SECURITY_HEADERS },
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
