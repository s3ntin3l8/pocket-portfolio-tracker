import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { integrityResults } from "@portfolio/db";
import { collectBodies, runIntegrity, RULES } from "../services/integrity/index.js";

/**
 * `GET /me/integrity` — runs the cross-endpoint invariants (`services/integrity`) over the
 * caller's own data and returns the findings. The check itself only issues GETs, in-process, with
 * the caller's own credential, so it sees exactly what that credential sees (a read-scoped PAT
 * gets cached-only FX, like every other read). A finding names a rule, its scope, and expected
 * vs. actual — evidence for "this looks wrong", not a verdict on which side is wrong.
 * `abstentions` lists where a rule skipped data instead of comparing it: those scopes are NOT
 * known to be consistent.
 *
 * A successful run is kept as the caller's last result (`integrity_results`, one row per user);
 * `GET /me/integrity/last` serves it without running anything.
 *
 * Findings carry amounts: they go to the authenticated caller only and are never logged.
 */
export async function integrityRoute(app: FastifyInstance) {
  app.get("/me/integrity", { preHandler: app.authenticate }, async (request, reply) => {
    // `app.authenticate` has already rejected anything without a Bearer credential.
    const authorization = request.headers.authorization as string;

    const get = async (url: string): Promise<unknown> => {
      const res = await app.inject({ method: "GET", url, headers: { authorization } });
      if (res.statusCode !== 200) throw new Error(`${url} -> ${res.statusCode}`);
      return res.json();
    };

    let bodies;
    try {
      bodies = await collectBodies(get);
    } catch (err) {
      request.log.warn(
        { err: err instanceof Error ? err.message : String(err) },
        "integrity collect failed",
      );
      return reply.code(502).send({
        error: "integrity_collect_failed",
        detail: err instanceof Error ? err.message : String(err),
      });
    }
    const { findings, abstentions } = runIntegrity(bodies);
    const checkedAt = new Date();
    const report = {
      checkedAt: checkedAt.toISOString(),
      portfolioCount: bodies.portfolios.length,
      rulesRun: Object.keys(RULES),
      findings,
      // "No findings" is only as strong as this list is short: a rule that skipped data
      // (no FX rate, another currency, history not collected) compared nothing there.
      abstentions,
    };
    try {
      await app.db
        .insert(integrityResults)
        .values({ userId: request.userId, report, checkedAt })
        .onConflictDoUpdate({ target: integrityResults.userId, set: { report, checkedAt } });
    } catch (err) {
      // The run succeeded, so it is still answered. Only the error's name is logged: a failed
      // query's message quotes its parameters, which here are the findings' amounts.
      request.log.warn(
        { errName: err instanceof Error ? err.name : typeof err },
        "integrity result not stored",
      );
    }
    return report;
  });

  app.get("/me/integrity/last", { preHandler: app.authenticate }, async (request, reply) => {
    const [row] = await app.db
      .select({ report: integrityResults.report })
      .from(integrityResults)
      .where(eq(integrityResults.userId, request.userId));
    if (!row) return reply.code(204).send();
    return row.report;
  });
}
