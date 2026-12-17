"use client";

import type { TeamRef } from "@tuesday/core/my-work-merge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ALL_TEAMS } from "@/my-work/team-filter";

/**
 * All teams or one; hidden for people in a single team. `className` sizes the trigger (My Work uses the board
 * toolbar's dropdown size); it defaults to 12rem wide.
 */
export function TeamFilter({ teams, value, onChange, className = "w-48 max-w-full" }: {
  teams: TeamRef[]; value: string; onChange(value: string): void; className?: string;
}) {
  if (teams.length < 2) return null;
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label="Team" className={className}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL_TEAMS}>All teams</SelectItem>
        {teams.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
