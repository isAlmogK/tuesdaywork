CREATE TABLE "signup_access" (
	"email" text PRIMARY KEY NOT NULL,
	"note" text,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL
);
