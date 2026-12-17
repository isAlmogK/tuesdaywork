import type { ComponentProps } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import type { Member } from "@/lib/types";
import { cn } from "@/lib/utils";
import { labelStyle } from "../shared/label-colors";
import { displayName, initials, personColor } from "./value";

/** One person's small (24px) initials avatar in their steady tint, ringed in the row's colour so stacked avatars
 *  stay apart. Extra props (title, aria-hidden, className) go to the Avatar. */
export function PersonAvatar({ member, ...props }: ComponentProps<typeof Avatar> & { member: Member }) {
  return (
    <Avatar size="sm" {...props} className={cn("ring-2 ring-background group-hover/row:ring-row-hover group-data-[selected]/row:ring-row-selected", props.className)}>
      <AvatarFallback className="text-[10px]" style={labelStyle(personColor(member.userId))}>{initials(displayName(member))}</AvatarFallback>
    </Avatar>
  );
}

export function PeopleAvatars({ ids, members, max = 3 }: { ids: string[]; members: Member[]; max?: number }) {
  const people = ids.map((id) => members.find((m) => m.userId === id)).filter((m): m is Member => m !== undefined);
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <div className="flex items-center -space-x-1">
      {shown.map((m) => (
        <PersonAvatar key={m.userId} member={m} title={displayName(m)} />
      ))}
      {extra > 0 ? <span className="pl-2.5 text-xs text-muted-foreground">+{extra}</span> : null}
    </div>
  );
}
