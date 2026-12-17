-- A mailbox works with several boards. Each existing mailbox keeps its board (its board for new people) in
-- mailbox_boards; a board's oldest mailbox is its default for new emails. The rows are written before row-level
-- security is forced on the table, so the migration's role writes them without an account.
CREATE UNIQUE INDEX "mailbox_boards_default_idx" ON "mailbox_boards" USING btree ("account_id","board_id") WHERE "is_default";
--> statement-breakpoint
INSERT INTO "mailbox_boards" ("account_id", "mailbox_id", "board_id", "is_default")
SELECT m.account_id, m.id, m.board_id,
  row_number() OVER (PARTITION BY m.account_id, m.board_id ORDER BY m.created_at, m.id) = 1
FROM "mailboxes" m
WHERE m.board_id IS NOT NULL;
--> statement-breakpoint
-- Every stored email is on an item until now: its board is the item's board.
UPDATE "email_messages" e SET "board_id" = i.board_id FROM "items" i WHERE i.id = e.item_id AND e.board_id IS NULL;
--> statement-breakpoint
ALTER TABLE "email_messages" ALTER COLUMN "board_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "mailbox_boards" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "mailbox_boards" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON "mailbox_boards"
  USING (account_id = current_setting('app.account_id', true))
  WITH CHECK (account_id = current_setting('app.account_id', true));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "mailbox_boards" TO tuesday_app;
