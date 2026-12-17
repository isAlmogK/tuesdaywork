ALTER TABLE "email_messages" ADD COLUMN "label" text;--> statement-breakpoint
ALTER TABLE "email_messages" ADD COLUMN "label_reason" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "email_messages" ADD COLUMN "label_source" text;--> statement-breakpoint
ALTER TABLE "email_messages" ADD COLUMN "labelled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "email_messages" ADD COLUMN "follow_up_on" date;--> statement-breakpoint
ALTER TABLE "mailboxes" ADD COLUMN "read_with_ai" boolean DEFAULT true NOT NULL;--> statement-breakpoint
CREATE INDEX "email_messages_labelled_idx" ON "email_messages" USING btree ("account_id","labelled_at");