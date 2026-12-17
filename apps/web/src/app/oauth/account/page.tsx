import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth-card";
import { auth } from "@/lib/core";
import { currentSession } from "@/lib/session";
import { TeamPicker } from "./team-picker";

export default async function ChooseTeamPage() {
  const session = await currentSession();
  if (!session) redirect("/sign-in");
  const teams = await auth.api.listOrganizations({ headers: await headers() });
  if (teams.length === 0) {
    return (
      <AuthCard title="Create a team first" description="Apps connect to your Tuesday teams.">
        <p className="text-sm text-muted-foreground">
          <Link href="/onboarding" className="underline">Create a team</Link>, then start connecting again from the app.
        </p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Choose a team" description="The app will see all your teams. This one comes first.">
      <TeamPicker teams={teams.map((t) => ({ id: t.id, name: t.name }))} />
    </AuthCard>
  );
}
