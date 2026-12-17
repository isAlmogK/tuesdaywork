import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";

/** Goes to an item on its board. Another team's board opens only as that team, so the active team switches first. */
export async function openOnBoard(
  target: { boardId: string; itemId: string; teamId: string; teamName: string },
  activeTeamId: string,
  push: (href: string) => void,
): Promise<void> {
  const href = `/boards/${target.boardId}?item=${target.itemId}`;
  if (target.teamId === activeTeamId) return push(href);
  const { error } = await authClient.organization.setActive({ organizationId: target.teamId });
  if (error) return void toast.error(`Couldn't switch to ${target.teamName}. Try again.`);
  window.location.assign(href);
}
