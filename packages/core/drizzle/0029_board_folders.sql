ALTER TABLE "boards" ADD COLUMN "folder_id" uuid;--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "position" double precision;--> statement-breakpoint
-- Existing boards keep the order they were listed in (creation order): 1, 2, 3… per workspace, all at the root.
UPDATE "boards" SET "position" = ranked.n FROM (
  SELECT "id", row_number() OVER (PARTITION BY "workspace_id" ORDER BY "created_at", "id") AS n FROM "boards"
) AS ranked WHERE "boards"."id" = ranked."id";--> statement-breakpoint
ALTER TABLE "boards" ALTER COLUMN "position" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "boards" ADD CONSTRAINT "boards_folder_id_folders_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."folders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "boards_folder_idx" ON "boards" USING btree ("account_id","workspace_id","folder_id");
-- No new grant: 0003 grants table-level UPDATE on boards to tuesday_app, which covers the new columns.
