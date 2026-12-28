CREATE TABLE "holder_tax_settings_year" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"holder_id" uuid NOT NULL,
	"tax_year" integer NOT NULL,
	"tax_allowance_annual" numeric,
	"capital_gains_tax_rate" numeric,
	"church_tax" boolean,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "holder_tax_settings_year" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "holder_tax_settings_year" ADD CONSTRAINT "holder_tax_settings_year_holder_id_account_holders_id_fk" FOREIGN KEY ("holder_id") REFERENCES "public"."account_holders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "holder_tax_settings_year_holder_year_idx" ON "holder_tax_settings_year" USING btree ("holder_id","tax_year");
