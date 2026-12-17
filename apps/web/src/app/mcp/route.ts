import { mcpUnauthorized } from "@tuesday/core";
import { mcpHttp } from "@/lib/agent-surfaces";
import { getMcpCallerFromBearer } from "@/lib/bearer";
import { auth } from "@/lib/core";

export const dynamic = "force-dynamic";

async function handle(request: Request): Promise<Response> {
  const caller = await getMcpCallerFromBearer(request.headers);
  return caller ? mcpHttp.fetch(request, caller) : mcpUnauthorized(auth);
}

export { handle as DELETE, handle as GET, handle as POST };
