import { initials } from "@/columns/people/value";

const sameYear = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const otherYear = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

const dayStart = (t: number) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** An update's time: "just now", "5m", "3h" (today), "Yesterday", then "Nov 26" (with the year when it isn't this one). */
export function relativeTime(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime();
  const minutes = Math.floor(Math.max(0, now - then) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m`;
  const days = Math.round((dayStart(now) - dayStart(then)) / 86_400_000);
  if (days <= 0) return `${Math.floor(minutes / 60)}h`;
  if (days === 1) return "Yesterday";
  return (new Date(then).getFullYear() === new Date(now).getFullYear() ? sameYear : otherYear).format(then);
}

/**
 * Who wrote an update, from the board's members: their name and initials. Without a name, the part of the email before
 * the @ and its first letter (the email itself isn't shown). Someone no longer on the team is "Former member"; no
 * author at all (they deleted their account) is "Deleted user".
 */
export function updateAuthor(members: { userId: string; name: string; email: string }[], authorId: string | null): { name: string; initials: string } {
  if (!authorId) return { name: "Deleted user", initials: "?" };
  const member = members.find((m) => m.userId === authorId);
  if (!member) return { name: "Former member", initials: "?" };
  const name = member.name.trim();
  if (name) return { name, initials: initials(name) };
  const local = member.email.split("@")[0] || member.email;
  return { name: local, initials: (member.email[0] ?? "?").toUpperCase() };
}
