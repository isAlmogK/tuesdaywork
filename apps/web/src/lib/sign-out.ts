import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";

/** Signs out and loads the sign-in page; on failure, a toast says so. The Account menu and the ⌘K palette call it. */
export async function signOut(): Promise<void> {
  const { error } = await authClient.signOut();
  if (error) return void toast.error("We couldn't sign you out. Try again.");
  // A full load, so no signed-in page stays in the router cache.
  window.location.assign("/sign-in");
}
