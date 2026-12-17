"use client";

import type { BoardShape } from "@tuesday/core/automation-text";
import { SearchIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Draft } from "./draft";
import { type Recipe, RECIPES, recipeLabel, recipeParts, searchRecipes } from "./recipes";

const SCRATCH = RECIPES.find((r) => r.category === null)!;
const CARD = "rounded-lg border text-left outline-none transition-colors duration-100 hover:border-foreground/20 hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50";

/** The Recipes section: search, Start from scratch, then a grid of sentence cards per category. */
export function RecipeGallery({ board, onPick, onSetup }: { board: BoardShape; onPick(draft: Draft): void; onSetup(recipe: Recipe): void }) {
  const [query, setQuery] = useState("");
  const groups = searchRecipes(query);
  return (
    <section aria-labelledby="recipes-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="recipes-heading" className="text-lg font-semibold">Recipes</h2>
        <div className="relative w-full sm:w-64">
          <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" aria-label="Search recipes" placeholder="Search recipes" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-8" />
        </div>
      </div>
      <button type="button" aria-label={recipeLabel(SCRATCH.text)} onClick={() => onPick(SCRATCH.draft(board))} className={`block w-full p-4 ${CARD}`}>
        <span className="block text-sm font-medium">Start from scratch</span>
        <span className="block text-sm text-muted-foreground">Build a rule from an empty sentence.</span>
      </button>
      {groups.length === 0 ? (
        <div className="space-y-2 text-sm">
          <p className="text-muted-foreground">No recipes match “{query.trim()}”.</p>
          <Button size="sm" variant="outline" onClick={() => setQuery("")}>Clear search</Button>
        </div>
      ) : groups.map(({ category, recipes }) => (
        <section key={category.id} aria-labelledby={`recipes-${category.id}`} className="space-y-2">
          <h3 id={`recipes-${category.id}`} className="text-xs font-medium text-muted-foreground">{category.title}</h3>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {recipes.map((recipe) => (
              <li key={recipe.id}><RecipeCard recipe={recipe} onPick={() => (recipe.setup ? onSetup(recipe) : onPick(recipe.draft(board)))} /></li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}

function RecipeCard({ recipe, onPick }: { recipe: Recipe; onPick(): void }) {
  return (
    <button type="button" aria-label={recipeLabel(recipe.text)} onClick={onPick} className={`h-full w-full p-4 text-sm leading-relaxed ${CARD}`}>
      {recipeParts(recipe.text).map((part, i) =>
        part.blank ? <span key={i} className="border-b-2 border-primary">{part.text}</span> : <span key={i}>{part.text}</span>)}
    </button>
  );
}
