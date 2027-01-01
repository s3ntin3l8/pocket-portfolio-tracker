import { describe, expect, it } from "vitest";
import {
  assignDemoTransactionIds,
  type SeedTransactionIdRow,
} from "../../src/db/seed-demo/helpers.js";

const EMAIL = "seed-demo-admin-test@example.com";

function row(over: Partial<SeedTransactionIdRow> = {}): SeedTransactionIdRow {
  return {
    portfolioId: "p1",
    instrumentId: "i1",
    type: "buy",
    executedAt: new Date("2025-01-02T10:00:00.000Z"),
    quantity: "1",
    price: "10",
    fees: "0",
    tax: null,
    currency: "EUR",
    ...over,
  };
}

describe("assignDemoTransactionIds", () => {
  it("gives two identical rows different fixed ids", () => {
    const rows = [row(), row()];
    assignDemoTransactionIds(rows, EMAIL);
    expect(rows[0]!.id).toBeDefined();
    expect(rows[1]!.id).toBeDefined();
    expect(rows[0]!.id).not.toBe(rows[1]!.id);
    expect(rows[0]!.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it("keeps existing rows' ids when a differently shaped row is inserted before them", () => {
    const first = [
      row(),
      row({ instrumentId: "i2", executedAt: new Date("2025-02-03T10:00:00.000Z") }),
    ];
    assignDemoTransactionIds(first, EMAIL);
    const before = first.map((r) => r.id);

    const inserted = row({
      type: "dividend",
      price: "5",
      executedAt: new Date("2025-01-01T09:00:00.000Z"),
    });
    const second = [
      inserted,
      row(),
      row({ instrumentId: "i2", executedAt: new Date("2025-02-03T10:00:00.000Z") }),
    ];
    assignDemoTransactionIds(second, EMAIL);
    expect(second.slice(1).map((r) => r.id)).toEqual(before);
    expect(second[0]!.id).toBeDefined();
  });
});
