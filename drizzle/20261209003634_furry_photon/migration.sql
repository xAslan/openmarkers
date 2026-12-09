CREATE TABLE "import_documents" (
	"id" serial PRIMARY KEY,
	"profile_id" integer NOT NULL,
	"digest" text NOT NULL,
	"format" text NOT NULL,
	"source_name" text NOT NULL,
	"payload" text NOT NULL,
	"mappings" text NOT NULL,
	"created_at" timestamp DEFAULT now(),
	CONSTRAINT "import_documents_profile_id_digest_unique" UNIQUE("profile_id","digest")
);
--> statement-breakpoint
ALTER TABLE "results" ADD COLUMN "source_record" text;--> statement-breakpoint
ALTER TABLE "import_documents" ADD CONSTRAINT "import_documents_profile_id_profiles_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE;