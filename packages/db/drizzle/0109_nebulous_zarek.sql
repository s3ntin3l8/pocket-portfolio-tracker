CREATE TABLE "integrity_results" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"report" jsonb NOT NULL,
	"checked_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "integrity_results" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "integrity_results" ADD CONSTRAINT "integrity_results_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;