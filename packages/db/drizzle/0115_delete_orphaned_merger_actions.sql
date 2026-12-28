-- Custom SQL migration (#1805): drop depot-scoped merger rows whose legs are gone.
-- Deleting, re-dating or reassigning both merger legs used to leave the corporate_actions
-- row behind, and derivations then re-created the merger from it (when taxable) while the
-- unique key blocked recording it again. A row survives if its depot still holds a
-- `kind = 'merger'` transaction on the ex-date (UTC day) for either of its instruments.
-- Global rows (portfolio_id IS NULL) are never touched. Idempotent.
DELETE FROM "corporate_actions" ca
WHERE ca."type" = 'merger'
	AND ca."portfolio_id" IS NOT NULL
	AND NOT EXISTS (
		SELECT 1
		FROM "transactions" t
		WHERE t."portfolio_id" = ca."portfolio_id"
			AND t."kind" = 'merger'
			AND (t."executed_at" AT TIME ZONE 'UTC')::date = ca."ex_date"
			AND (t."instrument_id" = ca."instrument_id" OR t."instrument_id" = ca."target_instrument_id")
	);
