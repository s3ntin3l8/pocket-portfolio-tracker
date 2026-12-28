import type { FastifyInstance } from "fastify";
import { and, asc, eq, sql } from "drizzle-orm";
import { accountHolders, holderTaxSettingsYear, lossCarryforward, portfolios } from "@portfolio/db";
import { createAndReturn, deleteOwnedOr404 } from "./helpers.js";
import { DE_TAX_AMOUNT_CURRENCY } from "./transactions/tax-helpers.js";
import {
  accountHolderInputSchema,
  accountHolderPatchSchema,
  holderTaxSettingsSetSchema,
  lossCarryforwardSetSchema,
  orderInputSchema,
} from "@portfolio/schema";

// People an investment account can belong to (the user, a child, a spouse, …).
// Defined once per user and linked from any number of portfolios so birth year and
// child-ness live in one place. See issue #207.
export async function accountHoldersRoute(app: FastifyInstance) {
  // List the authenticated user's holders.
  app.get("/account-holders", { preHandler: app.authenticate }, async (request) => {
    const id = request.userId;
    return app.db
      .select()
      .from(accountHolders)
      .where(eq(accountHolders.userId, id))
      .orderBy(
        asc(accountHolders.sortOrder),
        asc(accountHolders.createdAt),
        asc(accountHolders.id),
      );
  });

  // True when `ids` is exactly the set `owned` (same members, no duplicates, none missing).
  const isExactSet = (ids: string[], owned: string[]) =>
    ids.length === owned.length &&
    new Set(ids).size === ids.length &&
    ids.every((i) => owned.includes(i));

  // Set the display order of the caller's holders from the array position. Display only: it
  // feeds no calculation and no cache key. The list must be exactly the caller's holders.
  app.put("/account-holders/order", { preHandler: app.authenticate }, async (request, reply) => {
    const userId = request.userId;
    const parsed = orderInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_input", issues: parsed.error.issues });
    }
    const { ids } = parsed.data;
    const ok = await app.db.transaction(async (tx) => {
      const owned = await tx
        .select({ id: accountHolders.id })
        .from(accountHolders)
        .where(eq(accountHolders.userId, userId));
      if (
        !isExactSet(
          ids,
          owned.map((r) => r.id),
        )
      )
        return false;
      for (const [index, holderId] of ids.entries()) {
        await tx
          .update(accountHolders)
          .set({ sortOrder: index })
          .where(and(eq(accountHolders.id, holderId), eq(accountHolders.userId, userId)));
      }
      return true;
    });
    if (!ok) return reply.code(400).send({ error: "order_ids_mismatch" });
    return reply.code(204).send();
  });

  // Set the display order of one holder's depots from the array position.
  app.put<{ Params: { holderId: string } }>(
    "/account-holders/:holderId/portfolios/order",
    { preHandler: app.authenticate },
    async (request, reply) => {
      const userId = request.userId;
      const { holderId } = request.params;
      if (!(await ownedHolder(userId, holderId))) {
        return reply.code(404).send({ error: "account_holder_not_found" });
      }
      const parsed = orderInputSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "invalid_input", issues: parsed.error.issues });
      }
      const { ids } = parsed.data;
      const ok = await app.db.transaction(async (tx) => {
        const owned = await tx
          .select({ id: portfolios.id })
          .from(portfolios)
          .where(and(eq(portfolios.userId, userId), eq(portfolios.accountHolderId, holderId)));
        if (
          !isExactSet(
            ids,
            owned.map((r) => r.id),
          )
        )
          return false;
        for (const [index, portfolioId] of ids.entries()) {
          await tx
            .update(portfolios)
            .set({ sortOrder: index })
            .where(and(eq(portfolios.id, portfolioId), eq(portfolios.userId, userId)));
        }
        return true;
      });
      if (!ok) return reply.code(400).send({ error: "order_ids_mismatch" });
      return reply.code(204).send();
    },
  );

  // Create a holder for the authenticated user.
  app.post("/account-holders", { preHandler: app.authenticate }, async (request, reply) => {
    const id = request.userId;
    const input = accountHolderInputSchema.parse(request.body);
    // Appended after the user's last holder.
    const [{ next }] = await app.db
      .select({ next: sql<number>`coalesce(max(${accountHolders.sortOrder}) + 1, 0)::int` })
      .from(accountHolders)
      .where(eq(accountHolders.userId, id));
    return createAndReturn(app.db, reply, accountHolders, {
      userId: id,
      sortOrder: next,
      name: input.name,
      type: input.type,
      birthYear: input.birthYear ?? null,
      taxAllowanceAnnual: input.taxAllowanceAnnual ?? null,
      capitalGainsTaxRate: input.capitalGainsTaxRate ?? null,
      churchTax: input.churchTax ?? false,
      taxResidence: input.taxResidence ?? null,
    });
  });

  // Update a holder (owner only). Empty body is a no-op update.
  app.patch<{ Params: { holderId: string } }>(
    "/account-holders/:holderId",
    { preHandler: app.authenticate },
    async (request, reply) => {
      const id = request.userId;
      const { holderId } = request.params;
      const input = accountHolderPatchSchema.parse(request.body);
      const [updated] = await app.db
        .update(accountHolders)
        .set(input)
        .where(and(eq(accountHolders.id, holderId), eq(accountHolders.userId, id)))
        .returning();
      if (!updated) {
        return reply.code(404).send({ error: "account_holder_not_found" });
      }
      return updated;
    },
  );

  // Delete a holder (owner only). Any portfolios linked to it have their
  // account_holder_id set null (FK ON DELETE SET NULL) and revert to "standard".
  app.delete<{ Params: { holderId: string } }>(
    "/account-holders/:holderId",
    { preHandler: app.authenticate },
    async (request, reply) => {
      const { holderId } = request.params;
      return deleteOwnedOr404(
        reply,
        app.db,
        accountHolders,
        and(eq(accountHolders.id, holderId), eq(accountHolders.userId, request.userId)),
        "account_holder_not_found",
      );
    },
  );

  /** Confirm a holder exists and belongs to the requesting user. */
  async function ownedHolder(userId: string, holderId: string): Promise<boolean> {
    const [row] = await app.db
      .select({ id: accountHolders.id })
      .from(accountHolders)
      .where(and(eq(accountHolders.id, holderId), eq(accountHolders.userId, userId)))
      .limit(1);
    return Boolean(row);
  }

  function toCarryforwardEntries(rows: (typeof lossCarryforward.$inferSelect)[]) {
    return rows.map((r) => ({ pot: r.pot, amount: r.amount, currency: r.currency }));
  }

  async function readTaxSettings(holderId: string, taxYear: number) {
    const [row] = await app.db
      .select()
      .from(holderTaxSettingsYear)
      .where(
        and(
          eq(holderTaxSettingsYear.holderId, holderId),
          eq(holderTaxSettingsYear.taxYear, taxYear),
        ),
      )
      .limit(1);
    return {
      taxYear,
      taxAllowanceAnnual: row?.taxAllowanceAnnual ?? null,
      capitalGainsTaxRate: row?.capitalGainsTaxRate ?? null,
      churchTax: row?.churchTax ?? null,
    };
  }

  // Per-year tax settings (docs/tax.md "Per-year holder settings"): what the holder's cap, tax
  // rate and church tax were in one tax year, where they differ from today's.
  app.get<{ Params: { holderId: string }; Querystring: { taxYear?: string } }>(
    "/account-holders/:holderId/tax-settings",
    { preHandler: app.authenticate },
    async (request, reply) => {
      const { holderId } = request.params;
      const taxYear = request.query.taxYear ? parseInt(request.query.taxYear, 10) : undefined;
      if (!taxYear || !Number.isFinite(taxYear)) {
        return reply.code(400).send({ error: "tax_year_required" });
      }
      if (!(await ownedHolder(request.userId, holderId))) {
        return reply.code(404).send({ error: "account_holder_not_found" });
      }
      return readTaxSettings(holderId, taxYear);
    },
  );

  app.put<{ Params: { holderId: string } }>(
    "/account-holders/:holderId/tax-settings",
    { preHandler: app.authenticate },
    async (request, reply) => {
      const { holderId } = request.params;
      if (!(await ownedHolder(request.userId, holderId))) {
        return reply.code(404).send({ error: "account_holder_not_found" });
      }
      const parsed = holderTaxSettingsSetSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "invalid_input", issues: parsed.error.issues });
      }
      const { taxYear } = parsed.data;
      const values = {
        taxAllowanceAnnual: parsed.data.taxAllowanceAnnual ?? null,
        capitalGainsTaxRate: parsed.data.capitalGainsTaxRate ?? null,
        churchTax: parsed.data.churchTax ?? null,
      };

      await app.db.transaction(async (tx) => {
        await tx
          .delete(holderTaxSettingsYear)
          .where(
            and(
              eq(holderTaxSettingsYear.holderId, holderId),
              eq(holderTaxSettingsYear.taxYear, taxYear),
            ),
          );
        if (Object.values(values).some((v) => v !== null)) {
          await tx.insert(holderTaxSettingsYear).values({ holderId, taxYear, ...values });
        }
      });

      return readTaxSettings(holderId, taxYear);
    },
  );

  // Loss carry-forward (Verlustverrechnungstopf) — settled €-figures from the holder's
  // prior-year tax certificate, seeded manually (TR exposes no API for this — see
  // packages/core/src/tax.ts's two-pot netting, which consumes these). Dedicated
  // endpoints (not folded into the general PATCH above) since this is a distinct
  // per-year, atomic-replace-a-set concern, not a scalar profile field — mirrors
  // targets.ts's GET/PUT allocation-target-set pattern.
  app.get<{ Params: { holderId: string }; Querystring: { taxYear?: string } }>(
    "/account-holders/:holderId/loss-carryforward",
    { preHandler: app.authenticate },
    async (request, reply) => {
      const id = request.userId;
      const { holderId } = request.params;
      const taxYear = request.query.taxYear ? parseInt(request.query.taxYear, 10) : undefined;
      if (!taxYear || !Number.isFinite(taxYear)) {
        return reply.code(400).send({ error: "tax_year_required" });
      }
      if (!(await ownedHolder(id, holderId))) {
        return reply.code(404).send({ error: "account_holder_not_found" });
      }
      const rows = await app.db
        .select()
        .from(lossCarryforward)
        .where(and(eq(lossCarryforward.holderId, holderId), eq(lossCarryforward.taxYear, taxYear)));
      return { taxYear, entries: toCarryforwardEntries(rows) };
    },
  );

  app.put<{ Params: { holderId: string } }>(
    "/account-holders/:holderId/loss-carryforward",
    { preHandler: app.authenticate },
    async (request, reply) => {
      const id = request.userId;
      const { holderId } = request.params;
      if (!(await ownedHolder(id, holderId))) {
        return reply.code(404).send({ error: "account_holder_not_found" });
      }
      const parsed = lossCarryforwardSetSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "invalid_input", issues: parsed.error.issues });
      }
      const { taxYear, entries } = parsed.data;

      await app.db.transaction(async (tx) => {
        await tx
          .delete(lossCarryforward)
          .where(
            and(eq(lossCarryforward.holderId, holderId), eq(lossCarryforward.taxYear, taxYear)),
          );
        if (entries.length > 0) {
          await tx.insert(lossCarryforward).values(
            entries.map((e) => ({
              holderId,
              taxYear,
              pot: e.pot,
              amount: e.amount,
              // Every amount carries its own currency.
              currency: DE_TAX_AMOUNT_CURRENCY,
              source: "manual" as const,
            })),
          );
        }
      });

      const rows = await app.db
        .select()
        .from(lossCarryforward)
        .where(and(eq(lossCarryforward.holderId, holderId), eq(lossCarryforward.taxYear, taxYear)));
      return { taxYear, entries: toCarryforwardEntries(rows) };
    },
  );
}
