-- Only the trigger and the owner connection (purgeFiles) use this table: row-level security with no policy, no grants.
ALTER TABLE "removed_files" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE "removed_files" FROM tuesday_app;
--> statement-breakpoint
-- Every files row that is deleted, cascades included, leaves its storage key behind so the bytes can be deleted later.
-- SECURITY DEFINER: the delete usually runs as tuesday_app, which can't write here.
CREATE FUNCTION tuesday_note_removed_file() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO removed_files (storage_key) VALUES (OLD.storage_key)
  ON CONFLICT (storage_key) DO UPDATE SET removed_at = now();
  RETURN NULL;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION tuesday_note_removed_file() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER files_note_removed AFTER DELETE ON "files" FOR EACH ROW EXECUTE FUNCTION tuesday_note_removed_file();
