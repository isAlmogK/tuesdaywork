ALTER TABLE "workspaces" ADD COLUMN "position" double precision;--> statement-breakpoint
-- Existing workspaces keep their creation order: 1, 2, 3, … per account.
UPDATE "workspaces" SET "position" = ranked.n FROM (
  SELECT "id", row_number() OVER (PARTITION BY "account_id" ORDER BY "created_at", "id") AS n FROM "workspaces"
) AS ranked WHERE "workspaces"."id" = ranked."id";--> statement-breakpoint
ALTER TABLE "workspaces" ALTER COLUMN "position" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "user_prefs" ADD COLUMN "hidden_board_ids" uuid[] DEFAULT '{}' NOT NULL;
