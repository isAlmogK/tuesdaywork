import type { MetadataRoute } from "next";
import { META } from "@/components/site/content";
import { siteOn } from "@/lib/site-on";

// Read on each request: a self-hosted server and Tuesday Cloud run the same build.
export const dynamic = "force-dynamic";

// /f/ stays open so Twitterbot and LinkedInBot can read a form link's card; form pages carry noindex instead.
// /mcp is the MCP endpoint and /mcp-server the page about it: the longer Allow wins, so the page stays open.
// A self-hosted server has only the app, so nothing but its form links is open.
export default function robots(): MetadataRoute.Robots {
  if (!siteOn()) return { rules: { userAgent: "*", allow: "/f/", disallow: "/" } };
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/mcp-server"],
      disallow: [
        "/my-work", "/boards", "/docs", "/folders", "/workspaces", "/inbox", "/settings", "/plan", "/onboarding", "/sign-in", "/sign-up", "/accept-invite", "/api/",
        "/oauth/", "/mcp",
      ],
    },
    sitemap: `${META.origin}/sitemap.xml`,
  };
}
