ALTER TABLE "files" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;
--> statement-breakpoint
UPDATE "files" SET "updated_at" = "created_at";
--> statement-breakpoint
-- files.updateText saves new bytes under a new key. The old key is noted like a deleted file's, so purgeFiles deletes
-- its bytes 30 days later, unless an undo pointed the row back at it.
CREATE TRIGGER files_note_replaced AFTER UPDATE OF "storage_key" ON "files" FOR EACH ROW
WHEN (OLD.storage_key IS DISTINCT FROM NEW.storage_key) EXECUTE FUNCTION tuesday_note_removed_file();
