ALTER TABLE "documents" ADD COLUMN "kind" text;--> statement-breakpoint
UPDATE "documents" SET "kind" = 'annual_tax_report' WHERE "category" = 'tax_report';