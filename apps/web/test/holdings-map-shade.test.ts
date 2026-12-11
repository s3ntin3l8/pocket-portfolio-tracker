import { describe, expect, it } from "vitest";
import {
  SHADE_CLASS,
  costGainPct,
  monthShade,
  shadeFor,
  type Shade,
  type ShadeBasis,
} from "../src/lib/holdings-map/shade";

/** A row whose figure on `basis` is `pct` percent. */
function row(basis: ShadeBasis, pct: string) {
  if (basis === "cost") return { unrealizedPnLDisplay: pct, costBasisDisplay: "100" };
  return basis === "day" ? { dayChangePct: pct } : { ytdChangePct: pct };
}

const LONG: [string, Shade][] = [
  ["-25", "loss-3"],
  ["-10.01", "loss-3"],
  ["-10", "loss-2"],
  ["-5.01", "loss-2"],
  ["-5", "loss-1"],
  ["-0.01", "loss-1"],
  ["0", "flat"],
  ["0.01", "gain-1"],
  ["3.99", "gain-1"],
  ["4", "gain-2"],
  ["7.99", "gain-2"],
  ["8", "gain-3"],
  ["14.99", "gain-3"],
  ["15", "gain-4"],
  ["24.99", "gain-4"],
  ["25", "gain-5"],
  ["400", "gain-5"],
];

const DAY: [string, Shade][] = [
  ["-4", "loss-3"],
  ["-1.51", "loss-3"],
  ["-1.5", "loss-2"],
  ["-0.51", "loss-2"],
  ["-0.5", "loss-1"],
  ["-0.01", "loss-1"],
  ["0", "flat"],
  ["0.01", "gain-1"],
  ["0.49", "gain-1"],
  ["0.5", "gain-2"],
  ["0.99", "gain-2"],
  ["1", "gain-3"],
  ["1.99", "gain-3"],
  ["2", "gain-4"],
  ["2.99", "gain-4"],
  ["3", "gain-5"],
  ["12", "gain-5"],
];

describe("shadeFor: thresholds", () => {
  it.each(LONG)("cost %s%% → %s", (pct, shade) => {
    expect(shadeFor(row("cost", pct), "cost")).toBe(shade);
  });
  it.each(LONG)("ytd %s%% → %s", (pct, shade) => {
    expect(shadeFor(row("ytd", pct), "ytd")).toBe(shade);
  });
  it.each(DAY)("day %s%% → %s", (pct, shade) => {
    expect(shadeFor(row("day", pct), "day")).toBe(shade);
  });

  it("reads decimal strings exactly (no float rounding at a boundary)", () => {
    // 0.1 + 0.2 style drift would put 4.000000000000001 in gain-2 and 3.9999999 in gain-1.
    expect(shadeFor({ unrealizedPnLDisplay: "12", costBasisDisplay: "300" }, "cost")).toBe(
      "gain-2",
    );
    expect(
      shadeFor({ unrealizedPnLDisplay: "-5.0000000001", costBasisDisplay: "100" }, "cost"),
    ).toBe("loss-2");
    expect(shadeFor({ dayChangePct: "4.99999999e-1" }, "day")).toBe("gain-1");
  });
});

describe("shadeFor: what has no measured gain", () => {
  const priced = { unrealizedPnLDisplay: "30", costBasisDisplay: "100", dayChangePct: "1" };

  it("is unmeasured when valued at cost or without an FX rate, never a gain shade", () => {
    for (const basis of ["cost", "day", "ytd"] as const) {
      expect(shadeFor({ ...priced, valuedAtCost: true }, basis)).toBe("unmeasured");
      expect(shadeFor({ ...priced, fxMissing: true }, basis)).toBe("unmeasured");
    }
  });

  it("is unmeasured vs cost, and measured today and this year, when partly valued at cost", () => {
    // The real merged shape: one depot priced (cost 1000, P&L +500), one at cost (cost 1000,
    // P&L 0). The merged row sums the cost over both but the P&L comes from one, so 500 / 2000
    // would read +25% for a depot that is really +50%.
    const merged = {
      costBasisDisplay: "2000",
      unrealizedPnLDisplay: "500",
      dayChangePct: "1.2",
      ytdChangePct: "9",
      valuedAtCostPartial: true,
    };
    expect(costGainPct(merged)).toBeNull();
    expect(shadeFor(merged, "cost")).toBe("unmeasured");
    expect(shadeFor(merged, "day")).toBe("gain-3");
    expect(shadeFor(merged, "ytd")).toBe("gain-3");
  });

  it("is unmeasured for a null, empty or unparseable figure", () => {
    expect(shadeFor({ dayChangePct: null }, "day")).toBe("unmeasured");
    expect(shadeFor({ ytdChangePct: null }, "ytd")).toBe("unmeasured");
    expect(shadeFor({}, "ytd")).toBe("unmeasured");
    expect(shadeFor({ dayChangePct: "" }, "day")).toBe("unmeasured");
    expect(shadeFor({ dayChangePct: "n/a" }, "day")).toBe("unmeasured");
    expect(shadeFor({ dayChangePct: "Infinity" }, "day")).toBe("unmeasured");
  });

  it("is unmeasured on cost when the cost is zero or null", () => {
    expect(shadeFor({ unrealizedPnLDisplay: "5", costBasisDisplay: "0" }, "cost")).toBe(
      "unmeasured",
    );
    expect(shadeFor({ unrealizedPnLDisplay: "5", costBasisDisplay: null }, "cost")).toBe(
      "unmeasured",
    );
    expect(shadeFor({ unrealizedPnLDisplay: null, costBasisDisplay: "5" }, "cost")).toBe(
      "unmeasured",
    );
  });

  it("is cash for a cash row, on every basis", () => {
    for (const basis of ["cost", "day", "ytd"] as const) {
      expect(shadeFor({ cash: true }, basis)).toBe("cash");
    }
  });
});

describe("costGainPct", () => {
  it("is unrealized over cost in percent, as a Decimal", () => {
    expect(costGainPct({ unrealizedPnLDisplay: "1", costBasisDisplay: "3" })!.toFixed(4)).toBe(
      "33.3333",
    );
    expect(
      costGainPct({ unrealizedPnLDisplay: "-250.5", costBasisDisplay: "1002" })!.toString(),
    ).toBe("-25");
  });
});

describe("SHADE_CLASS", () => {
  it("names a bg-heat utility for every shade", () => {
    for (const [shade, cls] of Object.entries(SHADE_CLASS)) {
      expect(cls).toBe(`bg-heat-${shade}`);
    }
  });
});

describe("monthShade", () => {
  it("steps a month's return on the monthly scale, from a fraction", () => {
    expect(monthShade("0.003")).toBe("gain-1");
    expect(monthShade("0.015")).toBe("gain-2");
    expect(monthShade("0.03")).toBe("gain-3");
    expect(monthShade("0.05")).toBe("gain-4");
    expect(monthShade("0.12")).toBe("gain-5");
    expect(monthShade("-0.005")).toBe("loss-1");
    expect(monthShade("-0.02")).toBe("loss-2");
    expect(monthShade("-0.04")).toBe("loss-3");
  });

  it("counts a zero month as a gain, as the API's positive-months count does", () => {
    expect(monthShade("0")).toBe("gain-1");
    expect(monthShade("0.00001")).toBe("gain-1");
    expect(monthShade("-0.00004")).toBe("loss-1");
  });

  it("is null for no figure", () => {
    expect(monthShade("")).toBeNull();
    expect(monthShade("x")).toBeNull();
  });
});
