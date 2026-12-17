-- Form builder: forms keep a draft (what the builder edits) apart from the live columns (what the public page,
-- submissions and automations use), a live design, and when the form was first published. Row-level security and
-- grants are unchanged: these are columns on the existing forms table (see 0019_intake_rls). Existing forms are live
-- already, so their draft is a copy of the live columns and published_at is their updated_at.
ALTER TABLE "forms" ADD COLUMN "draft" jsonb;--> statement-breakpoint
ALTER TABLE "forms" ADD COLUMN "design" jsonb DEFAULT '{"accent":"blue","band":true}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "forms" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
UPDATE "forms" SET
  "draft" = jsonb_build_object(
    'title', "title", 'intro', "intro", 'questions', "questions", 'design', "design",
    'groupId', "group_id", 'afterSubmit', "after_submit", 'access', "access"
  ),
  "published_at" = "updated_at";--> statement-breakpoint
ALTER TABLE "forms" ALTER COLUMN "draft" SET NOT NULL;
