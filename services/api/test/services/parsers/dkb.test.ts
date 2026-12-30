import { describe, it, expect } from "vitest";
import { parseDkb } from "../../../src/services/parsers/dkb.js";
import { shortHash } from "../../../src/services/parsers/hash.js";

// DKB Girokonto Umsatzliste header (mirrors the route fixtures).
const HEADER = [
  '"Girokonto";"DE78120300001066505387"',
  '"Zeitraum:";"01.01.2026 - 15.06.2026"',
  '""',
  '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"',
];

it("uses the magnitude of the share count in a DKB depot snapshot", () => {
  const { drafts, errors } = parseDkb(
    [
      '"Datum der Erstellung";"Wertpapierbezeichnung";"ISIN";"Einstiegskurs";"Stückzahl";"Assetklasse"',
      '"08.06.2026";"Test Fund";"LU1737652583";"100,00";"-1,25";"ETF"',
    ].join("\n"),
  );
  expect(errors).toEqual([]);
  expect(drafts).toMatchObject([{ action: "buy", quantity: "1.25" }]);
});

describe("parseDkb — Decimal price back-out (no Preis token)", () => {
  it("backs the per-share price out of the settlement amount with Decimal precision", () => {
    // A one-off market buy: Stück present, NO "Preis" token, settlement Betrag -100.
    // 100 / 3 is a repeating decimal — Decimal rounds it cleanly to 8 dp, and the fee
    // collapses to 0 (price·qty reconstructs the settlement amount).
    const row =
      '"08.06.26";"09.06.26";"Gebucht";"Max Mustermann";"DKB AG";"Depot 0506740786 Wertp.Abrechn. 05.06.2026 000006520078300 WKN A2H9Q0 Gesch.Art KV TESTFUND ISIN LU1737652583 Stück           3";"Ausgang";"0000000000";"-100";"";"";""';
    const { drafts, errors } = parseDkb([...HEADER, row].join("\n"));
    expect(errors).toEqual([]);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      action: "buy",
      quantity: "3",
      price: "33.33333333",
      fees: "0",
    });
  });
});

describe("parseDkb — cash row ids", () => {
  const PAYEE = "Testbank AG";
  const cashRow = (date: string, vz: string) =>
    `"${date}";"${date}";"Gebucht";"Max Mustermann";"${PAYEE}";"${vz}";"Ausgang";"0000000000";"-50";"";"";""`;
  const ids = (...rows: string[]) => {
    const { drafts, errors } = parseDkb([...HEADER, ...rows].join("\n"));
    expect(errors).toEqual([]);
    return drafts.map((d) => d.externalId);
  };
  const contract = "Sparrate Vertrag 123456789012345";

  it("gives rows on different dates with the same long number different ids", () => {
    const got = ids(
      cashRow("01.04.26", contract),
      cashRow("01.05.26", contract),
      cashRow("01.06.26", contract),
    );
    expect(new Set(got).size).toBe(3);
    for (const id of got) expect(id).toMatch(/^dkb:cash:[0-9a-f]+$/);
  });

  it("counts identical rows in file order", () => {
    const row = cashRow("01.06.26", "Taschengeld");
    const [first, second, third] = ids(row, row, row);
    expect(second).toBe(`${first}:1`);
    expect(third).toBe(`${first}:2`);
  });

  it("gives the same ids when the same file is parsed again", () => {
    const rows = [
      cashRow("01.05.26", contract),
      cashRow("01.06.26", "Taschengeld"),
      cashRow("01.06.26", "Taschengeld"),
    ];
    expect(ids(...rows)).toEqual(ids(...rows));
  });

  it("keeps the content id a row without a long number had before", () => {
    const input = ["01.06.26", "Ausgang", "-50", "Max Mustermann", PAYEE, "Taschengeld"].join("|");
    expect(ids(cashRow("01.06.26", "Taschengeld"))).toEqual([`dkb:cash:${shortHash(input)}`]);
  });

  it("keeps the booking reference as the id of a securities row", () => {
    const vz =
      "Depot 0506740786 Wertp.Abrechn. 05.06.2026 000006520078300 WKN A2H9Q0 Gesch.Art KV TESTFUND ISIN LU1737652583 Stück 3";
    expect(ids(cashRow("08.06.26", vz))).toEqual(["dkb:000006520078300"]);
  });
});
