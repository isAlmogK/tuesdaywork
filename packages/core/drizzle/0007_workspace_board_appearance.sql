ALTER TABLE "boards" ADD COLUMN "icon" text DEFAULT 'layout-grid' NOT NULL;--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "color" text DEFAULT 'blue' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "icon" text DEFAULT 'folder' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "color" text DEFAULT 'gray' NOT NULL;