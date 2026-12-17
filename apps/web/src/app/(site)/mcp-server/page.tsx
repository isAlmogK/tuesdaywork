import type { Metadata } from "next";
import { GuidePage } from "@/components/site/guide-page";
import { GUIDES, guideMetadata } from "@/components/site/guides";

const guide = GUIDES["mcp-server"];

export const metadata: Metadata = guideMetadata(guide);

/** /mcp-server: the MCP server, what an agent can do and how to connect. /mcp is the endpoint itself. */
export default function McpServer() {
  return <GuidePage guide={guide} />;
}
