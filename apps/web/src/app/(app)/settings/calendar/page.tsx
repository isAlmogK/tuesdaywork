import { Button } from "@/components/ui/button";
import { call } from "@/lib/core";
import { requireCaller } from "@/lib/session";
import { CalendarSettings } from "./calendar-settings";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function CalendarSettingsPage({ searchParams }: { searchParams: SearchParams }) {
  const caller = await requireCaller();
  const [params, status] = await Promise.all([
    searchParams,
    call(caller, "calendar.status", {}).catch((err: unknown) => {
      console.error("[tuesday] loading Google Calendar status failed:", err instanceof Error ? err.message : "unknown error");
      return null;
    }),
  ]);
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Calendar</h2>
      {params.error === "1" ? (
        <p role="alert" className="rounded-md border p-3 text-sm">Couldn't connect Google Calendar. Try again.</p>
      ) : null}
      {!status ? (
        <p className="rounded-md border p-3 text-sm">Couldn't reach Google Calendar. Reload the page to try again.</p>
      ) : !status.available ? (
        <p className="rounded-md border p-3 text-sm">
          Google Calendar needs <code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code> and <code>TUESDAY_SECRET_KEY</code> on the server.
        </p>
      ) : !status.connected ? (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">Show your Google Calendar events in My Work. Only you see them.</p>
          {/* A plain link: the connect route redirects to Google, so the client router must not fetch it. */}
          <Button asChild className="pointer-coarse:h-11">
            <a href="/api/calendar/connect">Connect Google Calendar</a>
          </Button>
        </div>
      ) : (
        <CalendarSettings status={status} />
      )}
    </section>
  );
}
