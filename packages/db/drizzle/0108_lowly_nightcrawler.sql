ALTER TABLE "account_holders" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "portfolios" ADD COLUMN "sort_order" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Keep today's creation order: number holders per user and depots per holder by created_at, then id.
UPDATE "account_holders" AS h SET "sort_order" = r.rn FROM (SELECT "id", (row_number() OVER (PARTITION BY "user_id" ORDER BY "created_at", "id") - 1)::integer AS rn FROM "account_holders") AS r WHERE h."id" = r."id";--> statement-breakpoint
UPDATE "portfolios" AS p SET "sort_order" = r.rn FROM (SELECT "id", (row_number() OVER (PARTITION BY "user_id", "account_holder_id" ORDER BY "created_at", "id") - 1)::integer AS rn FROM "portfolios") AS r WHERE p."id" = r."id";
