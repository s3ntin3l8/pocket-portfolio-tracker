import { describe, it, expect } from "vitest";
import { maxDrawdown, underwaterSeries, type NetWorthPoint } from "../src/drawdown.js";

function pt(date: string, netWorth: string): NetWorthPoint {
  return { date, netWorth };
}

describe("maxDrawdown", () => {
  it("returns zero values for a single-point series", () => {
    const series = [pt("2026-01-02", "100")];
    const result = maxDrawdown(series);
    expect(result.maxDrawdownPct).toBe("0");
    expect(result.peakDate).toBe("2026-01-02");
    expect(result.troughDate).toBe("2026-01-02");
    expect(result.currentDrawdownPct).toBe("0");
  });

  it("returns 0 drawdown for a strictly rising series", () => {
    const series = [pt("2026-01-01", "100"), pt("2026-01-02", "105"), pt("2026-01-03", "110")];
    const result = maxDrawdown(series);
    expect(result.maxDrawdownPct).toBe("0");
    expect(result.currentDrawdownPct).toBe("0");
  });

  it("computes a simple V-shaped drawdown correctly", () => {
    const series = [
      pt("2026-01-01", "100"),
      pt("2026-01-02", "90"),
      pt("2026-01-03", "80"),
      pt("2026-01-04", "95"),
    ];
    const result = maxDrawdown(series);
    expect(result.maxDrawdownPct).toBe("-0.2");
    expect(result.peakDate).toBe("2026-01-01");
    expect(result.troughDate).toBe("2026-01-03");
    expect(result.currentDrawdownPct).toBe("-0.05");
  });

  it("detects recovery when series returns to peak level", () => {
    const series = [
      pt("2026-01-01", "100"),
      pt("2026-01-02", "75"),
      pt("2026-01-03", "85"),
      pt("2026-01-04", "100"),
      pt("2026-01-05", "110"),
    ];
    const result = maxDrawdown(series);
    expect(result.maxDrawdownPct).toBe("-0.25");
    expect(result.peakDate).toBe("2026-01-01");
    expect(result.troughDate).toBe("2026-01-02");
    expect(result.recoveryDate).toBe("2026-01-04");
    expect(result.recoveryDays).toBe(2);
    expect(result.currentDrawdownPct).toBe("0");
  });

  it("handles a drawdown still in progress (no recovery)", () => {
    const series = [
      pt("2026-01-01", "100"),
      pt("2026-01-02", "95"),
      pt("2026-01-03", "85"),
      pt("2026-01-04", "82"),
    ];
    const result = maxDrawdown(series);
    expect(result.maxDrawdownPct).toBe("-0.18");
    expect(result.troughDate).toBe("2026-01-04");
    expect(result.recoveryDate).toBeUndefined();
    expect(result.recoveryDays).toBeUndefined();
    expect(result.currentDrawdownPct).toBe("-0.18");
  });

  it("picks the worst drawdown when there are multiple declines", () => {
    const series = [
      pt("2026-01-01", "100"),
      pt("2026-01-02", "95"),
      pt("2026-01-03", "110"),
      pt("2026-01-04", "105"),
      pt("2026-01-05", "80"),
    ];
    const result = maxDrawdown(series);
    // worst: 80 from peak 110 = -0.2727...
    expect(result.maxDrawdownPct).toBe("-0.27272727272727272727");
    expect(result.peakDate).toBe("2026-01-03");
    expect(result.troughDate).toBe("2026-01-05");
  });

  it("handles an empty series", () => {
    const result = maxDrawdown([]);
    expect(result.maxDrawdownPct).toBe("0");
    expect(result.peakDate).toBeNull();
    expect(result.troughDate).toBeNull();
  });

  describe("non-positive values (audit B13)", () => {
    const finite = (v: string) => Number.isFinite(Number(v));

    it("an all-zero series yields zeros, never NaN", () => {
      const r = maxDrawdown([pt("2026-01-01", "0"), pt("2026-01-02", "0")]);
      expect(r.maxDrawdownPct).toBe("0");
      expect(r.currentDrawdownPct).toBe("0");
    });

    it("leading zeros are skipped — the peak starts at the first positive value", () => {
      const r = maxDrawdown([
        pt("2026-01-01", "0"),
        pt("2026-01-02", "100"),
        pt("2026-01-03", "80"),
        pt("2026-01-04", "90"),
      ]);
      expect(r.maxDrawdownPct).toBe("-0.2");
      expect(r.peakDate).toBe("2026-01-02");
      expect(r.troughDate).toBe("2026-01-03");
      expect(r.currentDrawdownPct).toBe("-0.1");
    });

    it("a negative first value never produces -Infinity or a sign-flipped ratio", () => {
      const r = maxDrawdown([
        pt("2026-01-01", "-50"),
        pt("2026-01-02", "-10"),
        pt("2026-01-03", "0"),
      ]);
      expect(r.maxDrawdownPct).toBe("0");
      expect(r.currentDrawdownPct).toBe("0");
      expect(finite(r.maxDrawdownPct) && finite(r.currentDrawdownPct)).toBe(true);
    });

    it("a zero point after a positive peak is a finite -100% drawdown", () => {
      const r = maxDrawdown([pt("2026-01-01", "100"), pt("2026-01-02", "0")]);
      expect(r.maxDrawdownPct).toBe("-1");
      expect(r.currentDrawdownPct).toBe("-1");
    });

    it("reports the all-time-high date the current drawdown is measured against", () => {
      // Deepest drop 100 → 50 (a recovered episode: back to 100 on 01-05), then a NEW high of 200
      // and a fall to 150 today. The max episode peaks on 01-01, but "current" is measured
      // against the 01-06 high — the two dates differ.
      const r = maxDrawdown([
        pt("2026-01-01", "100"),
        pt("2026-01-02", "50"),
        pt("2026-01-05", "100"),
        pt("2026-01-06", "200"),
        pt("2026-01-07", "150"),
      ]);
      expect(r.peakDate).toBe("2026-01-01");
      expect(r.maxDrawdownPct).toBe("-0.5");
      expect(r.currentPeakDate).toBe("2026-01-06");
      expect(r.currentDrawdownPct).toBe("-0.25"); // 150 / 200 - 1
    });

    it("has no current peak date without a positive value", () => {
      expect(maxDrawdown([]).currentPeakDate).toBeNull();
      expect(
        maxDrawdown([pt("2026-01-01", "0"), pt("2026-01-02", "-5")]).currentPeakDate,
      ).toBeNull();
    });
  });
});

describe("underwaterSeries", () => {
  // A hand-built index whose deepest point falls mid-month (02-14), between two month ends.
  //   01-15 100                     first point, high 100, drawdown 0
  //   01-31 110   new high          0                       ← January's last point
  //   02-10  99   99/110 − 1        −0.1
  //   02-14  88   88/110 − 1        −0.2   the trough        ← not a month end
  //   02-28  99   99/110 − 1        −0.1                     ← February's last point
  //   03-15 121   new high          0
  //   03-31 108.9 108.9/121 − 1     −0.1                     ← March's last point = last day
  const series = [
    pt("2026-01-15", "100"),
    pt("2026-01-31", "110"),
    pt("2026-02-10", "99"),
    pt("2026-02-14", "88"),
    pt("2026-02-28", "99"),
    pt("2026-03-15", "121"),
    pt("2026-03-31", "108.9"),
  ];

  it("samples month ends and keeps a mid-month trough", () => {
    expect(underwaterSeries(series)).toEqual([
      { date: "2026-01-31", pct: "0" },
      { date: "2026-02-14", pct: "-0.2" },
      { date: "2026-02-28", pct: "-0.1" },
      { date: "2026-03-31", pct: "-0.1" },
    ]);
  });

  it("has maxDrawdownPct as its minimum and currentDrawdownPct as its last point", () => {
    const dd = maxDrawdown(series);
    const uw = underwaterSeries(series);
    expect(dd.maxDrawdownPct).toBe("-0.2");
    expect(dd.troughDate).toBe("2026-02-14");
    const min = uw.reduce((a, b) => (Number(b.pct) < Number(a.pct) ? b : a));
    expect(min).toEqual({ date: dd.troughDate, pct: dd.maxDrawdownPct });
    expect(uw.at(-1)).toEqual({ date: "2026-03-31", pct: dd.currentDrawdownPct });
  });

  it("does not repeat a trough that is already a month end", () => {
    const s = [pt("2026-01-10", "100"), pt("2026-01-31", "80"), pt("2026-02-05", "90")];
    // 80/100 − 1 = −0.2 on 01-31 (January's last point); 90/100 − 1 = −0.1 on 02-05.
    expect(underwaterSeries(s)).toEqual([
      { date: "2026-01-31", pct: "-0.2" },
      { date: "2026-02-05", pct: "-0.1" },
    ]);
  });

  it("keeps the first of two equally deep points, as maxDrawdown does", () => {
    const s = [
      pt("2026-01-10", "100"),
      pt("2026-01-12", "80"),
      pt("2026-01-20", "80"),
      pt("2026-01-31", "90"),
    ];
    expect(maxDrawdown(s).troughDate).toBe("2026-01-12");
    expect(underwaterSeries(s)).toEqual([
      { date: "2026-01-12", pct: "-0.2" },
      { date: "2026-01-31", pct: "-0.1" },
    ]);
  });

  it("is all zero for a rising series", () => {
    const s = [pt("2026-01-31", "100"), pt("2026-02-28", "105"), pt("2026-03-31", "110")];
    expect(underwaterSeries(s).map((p) => p.pct)).toEqual(["0", "0", "0"]);
    expect(maxDrawdown(s).maxDrawdownPct).toBe("0");
  });

  it("leaves out the points before the first positive value", () => {
    const s = [pt("2026-01-31", "0"), pt("2026-02-28", "100"), pt("2026-03-31", "50")];
    // No high before 02-28; 50/100 − 1 = −0.5.
    expect(underwaterSeries(s)).toEqual([
      { date: "2026-02-28", pct: "0" },
      { date: "2026-03-31", pct: "-0.5" },
    ]);
    expect(maxDrawdown(s).maxDrawdownPct).toBe("-0.5");
  });

  it("is empty without a positive value", () => {
    expect(underwaterSeries([])).toEqual([]);
    expect(underwaterSeries([pt("2026-01-31", "0"), pt("2026-02-28", "-5")])).toEqual([]);
  });
});
