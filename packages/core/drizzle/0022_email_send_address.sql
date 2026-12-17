ALTER TABLE "email_sends" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "email_sends" ADD COLUMN "address" text;--> statement-breakpoint
ALTER TABLE "email_sends" ADD CONSTRAINT "email_sends_one_recipient" CHECK (num_nonnulls("email_sends"."user_id", "email_sends"."address") = 1);