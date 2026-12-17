CREATE TABLE "plan_emails" (
	"account_id" text NOT NULL,
	"kind" text NOT NULL,
	"ref" text NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plan_emails_account_id_kind_ref_pk" PRIMARY KEY("account_id","kind","ref")
);
--> statement-breakpoint
CREATE TABLE "team_plans" (
	"account_id" text PRIMARY KEY NOT NULL,
	"status" text NOT NULL,
	"plan" text,
	"trial_ends_at" timestamp with time zone,
	"paid_until" timestamp with time zone,
	"billing" text,
	"member_limit" integer,
	"note" text,
	"created_by" text,
	"resumed_at" timestamp with time zone,
	"invoice_requested_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "team_plans_status" CHECK ("team_plans"."status" in ('trial', 'active', 'free_forever')),
	CONSTRAINT "team_plans_trial_ends" CHECK ("team_plans"."status" <> 'trial' or "team_plans"."trial_ends_at" is not null),
	CONSTRAINT "team_plans_active_paid" CHECK ("team_plans"."status" <> 'active' or ("team_plans"."plan" is not null and "team_plans"."paid_until" is not null))
);
--> statement-breakpoint
ALTER TABLE "plan_emails" ADD CONSTRAINT "plan_emails_account_id_organization_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_plans" ADD CONSTRAINT "team_plans_account_id_organization_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_plans" ADD CONSTRAINT "team_plans_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "team_plans_created_by_idx" ON "team_plans" USING btree ("created_by");