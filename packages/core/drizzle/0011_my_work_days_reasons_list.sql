ALTER TABLE "my_work_days" ALTER COLUMN "reasons" SET DEFAULT '[]'::jsonb;--> statement-breakpoint
UPDATE "my_work_days" SET "reasons" = '[]'::jsonb WHERE jsonb_typeof("reasons") = 'object';
