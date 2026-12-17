CREATE TABLE "mailbox_boards" (
	"account_id" text NOT NULL,
	"mailbox_id" uuid NOT NULL,
	"board_id" uuid NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	CONSTRAINT "mailbox_boards_mailbox_id_board_id_pk" PRIMARY KEY("mailbox_id","board_id")
);
--> statement-breakpoint
ALTER TABLE "email_messages" ALTER COLUMN "item_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "email_messages" ADD COLUMN "board_id" uuid;--> statement-breakpoint
ALTER TABLE "email_messages" ADD COLUMN "handled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "email_messages" ADD COLUMN "handled_by" text;--> statement-breakpoint
ALTER TABLE "mailboxes" ADD COLUMN "warmup_tag" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "mailbox_boards" ADD CONSTRAINT "mailbox_boards_account_id_organization_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mailbox_boards" ADD CONSTRAINT "mailbox_boards_mailbox_id_mailboxes_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."mailboxes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mailbox_boards" ADD CONSTRAINT "mailbox_boards_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mailbox_boards_board_idx" ON "mailbox_boards" USING btree ("account_id","board_id");--> statement-breakpoint
ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_handled_by_user_id_fk" FOREIGN KEY ("handled_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;