import { call } from "@/lib/core";
import { requireCaller } from "@/lib/session";
import { loadSidebar } from "@/server/sidebar-data";
import { DeleteAccount } from "./delete-account";
import { EmailPrefsForm } from "./email-prefs-form";
import { HiddenBoards } from "./hidden-boards";
import { PrefsForm } from "./prefs-form";
import { ProfileNameForm } from "./profile-name-form";

export default async function PreferencesPage() {
  const caller = await requireCaller();
  const [prefs, workspaces, me, team] = await Promise.all([
    call(caller, "prefs.get", {}), loadSidebar(caller), call(caller, "profile.get", {}), call(caller, "team.get", {}),
  ]);
  const boards = workspaces.flatMap((w) => w.boards.map((b) => ({ id: b.id, name: `${w.name} / ${b.name}` })));
  const hidden = new Set(prefs.hiddenBoardIds);
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">Preferences</h2>
      <ProfileNameForm initial={me.name} email={me.email} />
      <PrefsForm initial={prefs} boards={boards} />
      <EmailPrefsForm initial={prefs.email} enabled={prefs.emailEnabled} teamName={team.name} />
      <HiddenBoards boards={boards.filter((b) => hidden.has(b.id))} />
      <div className="space-y-2 border-t pt-6 text-sm">
        <h3 className="font-medium">Delete your account</h3>
        <p className="text-muted-foreground">You leave every team you&apos;re in. A team you&apos;re the only owner of needs another owner first, or to be deleted.</p>
        <DeleteAccount email={me.email} />
      </div>
    </section>
  );
}
