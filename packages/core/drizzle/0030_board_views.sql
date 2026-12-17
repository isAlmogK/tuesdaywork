ALTER TABLE "boards" ADD COLUMN "views" text[] DEFAULT '{}' NOT NULL;
-- No new grant: 0003 grants table-level UPDATE on boards to tuesday_app, and the RLS policy covers the new column.
