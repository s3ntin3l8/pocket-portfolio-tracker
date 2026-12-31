CREATE TABLE "portfolio_tax_allocation_year" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"portfolio_id" uuid NOT NULL,
	"tax_year" integer NOT NULL,
	"tax_allowance_annual" numeric NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "portfolio_tax_allocation_year" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "portfolio_tax_allocation_year" ADD CONSTRAINT "portfolio_tax_allocation_year_portfolio_id_portfolios_id_fk" FOREIGN KEY ("portfolio_id") REFERENCES "public"."portfolios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "portfolio_tax_allocation_year_portfolio_year_idx" ON "portfolio_tax_allocation_year" USING btree ("portfolio_id","tax_year");