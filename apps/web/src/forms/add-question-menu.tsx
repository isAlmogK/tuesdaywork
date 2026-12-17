"use client";

import { MAX_QUESTIONS } from "@tuesday/core/form-text";
import { PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useBuilder } from "./builder-context";
import { columnIcon } from "./column-icons";
import { addColumnQuestion, plusMenu } from "./draft";

/** The "+" between cards: the board's unused columns first, then New question (which makes a column). */
export function AddQuestionMenu({ position, label }: { position: number; label: string }) {
  const b = useBuilder();
  const menu = plusMenu(b.content, b.columns);
  const full = b.content.questions.length >= MAX_QUESTIONS;
  return (
    // Clicks here mustn't reach the canvas, which clears the selection.
    <div className="flex justify-center py-1.5" onClick={(e) => e.stopPropagation()}>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button size="icon-xs" variant="outline" aria-label={label} disabled={b.readOnly || full}><PlusIcon /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" className="max-h-96 w-64 overflow-y-auto">
          {menu.boardColumns.length > 0 ? (
            <>
              <DropdownMenuLabel>Board columns</DropdownMenuLabel>
              {menu.boardColumns.map((c) => {
                const Icon = columnIcon(c.type);
                return (
                  <DropdownMenuItem key={c.id} onSelect={() => { b.edit(addColumnQuestion(b.content, c, position)); b.select(c.id); }}>
                    <Icon /> {c.title}
                  </DropdownMenuItem>
                );
              })}
              <DropdownMenuSeparator />
            </>
          ) : null}
          <DropdownMenuLabel>New question</DropdownMenuLabel>
          {menu.newQuestions.map((t) => {
            const Icon = columnIcon(t.column);
            return (
              <DropdownMenuItem key={t.type} onSelect={() => void b.addNewQuestion(t.type, position)}>
                <Icon /> {t.name}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
