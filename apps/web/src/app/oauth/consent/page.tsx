import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth-card";
import { auth } from "@/lib/core";
import { describeScopes } from "@/lib/oauth-consent";
import { currentSession } from "@/lib/session";
import { ConsentButtons } from "./consent-buttons";
import { consentCopy, destination } from "./consent-copy";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const first = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);

export default async function ConsentPage({ searchParams }: { searchParams: SearchParams }) {
  // proxy.ts already sent signed-out people to /sign-in?next=...; this covers a session that just expired.
  const session = await currentSession();
  if (!session) redirect("/sign-in");
  const params = await searchParams;
  const requestHeaders = await headers();
  const clientId = first(params.client_id);
  const client = clientId
    ? await auth.api.getOAuthClientPublic({ query: { client_id: clientId }, headers: requestHeaders }).catch(() => null)
    : null;
  const teams = await auth.api.listOrganizations({ headers: requestHeaders });
  if (!client || teams.length === 0) {
    return (
      <AuthCard title="This connection link isn't valid">
        <p className="text-sm text-muted-foreground">It may have expired. Start connecting again from the app.</p>
      </AuthCard>
    );
  }
  const appName = client.client_name ?? "This app";
  const copy = consentCopy(appName, session.user.email, teams.map((t) => t.name));
  const goesTo = destination(appName, first(params.redirect_uri));
  return (
    <AuthCard title={`Connect ${appName} to Tuesday`} description={copy.description}>
      <ul aria-label="What it can do" className="mb-6 list-disc space-y-1 pl-5 text-sm">
        <li>{copy.scope}</li>
        {describeScopes(first(params.scope)).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <div className="mb-6 space-y-2 text-sm">
        <p className="font-medium break-words">{goesTo.line}</p>
        {goesTo.warning ? <p role="note" className="text-destructive">{goesTo.warning}</p> : null}
      </div>
      <p className="mb-4 text-xs text-muted-foreground">
        Each team can disconnect it in Settings → Connected apps. To add a team you join later, disconnect the app in every team, then connect again.
      </p>
      <ConsentButtons />
    </AuthCard>
  );
}
