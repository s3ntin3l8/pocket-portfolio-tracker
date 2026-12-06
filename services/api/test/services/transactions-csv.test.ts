import { describe, it, expect, vi } from "vitest";
import {
  csvCell,
  csvStream,
  EXPORT_BATCH_SIZE,
  type ExportRow,
} from "../../src/services/transactions-csv.js";

describe("csvCell", () => {
  it("quotes per RFC 4180", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell(null)).toBe("");
  });

  it("guards formulas but leaves numbers alone", () => {
    expect(csvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(csvCell("+1 call me")).toBe("'+1 call me");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell("-x")).toBe("'-x");
    expect(csvCell("\tx")).toBe("'\tx");
    expect(csvCell("-12.5")).toBe("-12.5");
    expect(csvCell("+3")).toBe("'+3");
    expect(csvCell("1e-7")).toBe("1e-7");
    // A guarded cell that also needs quoting gets both.
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
  });
});

function row(i: number): ExportRow {
  return {
    id: `id-${i}`,
    instrumentId: null,
    type: "deposit",
    quantity: "0",
    price: String(i),
    fees: "0",
    currency: "EUR",
    executedAt: new Date(Date.UTC(2025, 0, 1) - i * 60_000),
    status: "normal",
    portfolioName: "P",
    symbol: null,
    isin: null,
    instrumentName: null,
    externalId: null,
    description: null,
  } as ExportRow;
}

async function readAll(stream: NodeJS.ReadableStream): Promise<string> {
  let out = "";
  for await (const chunk of stream) out += chunk.toString();
  return out;
}

describe("csvStream", () => {
  it("pulls batches with a keyset cursor and never more than a batch at a time", async () => {
    const total = EXPORT_BATCH_SIZE * 2 + 7;
    const all = Array.from({ length: total }, (_, i) => row(i));
    const fetchBatch = vi.fn(async (after: { executedAt: Date; id: string } | null) => {
      const start = after ? all.findIndex((r) => r.id === after.id) + 1 : 0;
      return all.slice(start, start + EXPORT_BATCH_SIZE);
    });
    const text = await readAll(csvStream(fetchBatch));
    expect(text.startsWith("\uFEFFdate,type,portfolio,")).toBe(true);
    const lines = text.trimEnd().split("\r\n");
    expect(lines).toHaveLength(total + 1);
    // 3 batches: 500, 500, 7 (the short one ends it).
    expect(fetchBatch).toHaveBeenCalledTimes(3);
    expect(fetchBatch.mock.calls[1]![0]).toEqual({
      executedAt: all[EXPORT_BATCH_SIZE - 1]!.executedAt,
      id: `id-${EXPORT_BATCH_SIZE - 1}`,
    });
    // A deposit's amount is its price.
    expect(lines[1]!.split(",")[11]).toBe("0");
  });

  it("uses a first page the caller already fetched, then continues from it", async () => {
    const all = Array.from({ length: EXPORT_BATCH_SIZE + 3 }, (_, i) => row(i));
    const fetchBatch = vi.fn(async () => all.slice(EXPORT_BATCH_SIZE));
    const text = await readAll(csvStream(fetchBatch, all.slice(0, EXPORT_BATCH_SIZE)));
    expect(text.trimEnd().split("\r\n")).toHaveLength(all.length + 1);
    expect(fetchBatch).toHaveBeenCalledTimes(1);
    expect(fetchBatch).toHaveBeenCalledWith({
      executedAt: all[EXPORT_BATCH_SIZE - 1]!.executedAt,
      id: `id-${EXPORT_BATCH_SIZE - 1}`,
    });
  });

  it("an empty set is the BOM and header only; a failing batch ends the stream with the error", async () => {
    const empty = await readAll(csvStream(async () => []));
    expect(empty.split("\r\n").filter(Boolean)).toHaveLength(1);
    await expect(
      readAll(
        csvStream(async () => {
          throw new Error("db down");
        }),
      ),
    ).rejects.toThrow("db down");
  });
});
