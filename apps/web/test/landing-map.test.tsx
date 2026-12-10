import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "../messages/en.json";
import id from "../messages/id.json";
import { LandingMap } from "../src/components/landing-map";

function renderMap(locale: "en" | "id" = "en") {
  return render(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : id}>
      <LandingMap className="h-full w-full" />
    </NextIntlClientProvider>,
  );
}

const pctOf = (s: string) => Number.parseFloat(s);

describe("LandingMap (the landing page's static holdings map)", () => {
  it("is decoration: hidden from assistive tech, with nothing focusable or interactive", () => {
    renderMap();
    const map = screen.getByTestId("landing-map");
    expect(map).toHaveAttribute("aria-hidden");
    expect(map.querySelectorAll("button, a, input, select, textarea, [tabindex]")).toHaveLength(0);
    expect(map.querySelectorAll("[role]")).toHaveLength(0);
  });

  it("groups invented positions under the brokers the glance card names", () => {
    renderMap();
    const map = screen.getByTestId("landing-map");
    const groups = [...map.querySelectorAll("[data-landing-group]")].map((g) =>
      g.getAttribute("data-landing-group"),
    );
    expect(groups.sort()).toEqual(["dkb", "ibkr", "tr"]);
    expect(map).toHaveTextContent("Trade Republic");
    expect(map).toHaveTextContent("IBKR");
    expect(map).toHaveTextContent("DKB");
    expect(map).toHaveTextContent("WRLD");
  });

  it("tiles the box with the real layout: every group inside it, none overlapping", () => {
    renderMap();
    const rects = [...screen.getByTestId("landing-map").querySelectorAll("[data-landing-group]")]
      .map((g) => (g as HTMLElement).style)
      .map((s) => ({
        x: pctOf(s.left),
        y: pctOf(s.top),
        w: pctOf(s.width),
        h: pctOf(s.height),
      }));
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(100.001);
      expect(r.y + r.h).toBeLessThanOrEqual(100.001);
    }
    const area = rects.reduce((s, r) => s + r.w * r.h, 0);
    expect(area).toBeCloseTo(100 * 100, 0);
  });

  it("uses greyscale steps only: no gain/loss shade, no gradient", () => {
    const { container } = renderMap();
    const html = container.innerHTML;
    expect(html).not.toMatch(/heat-|gradient|mint|success|destructive|blur/);
  });

  it("labels the cash cells through the messages (Indonesian too)", () => {
    renderMap("id");
    expect(screen.getByTestId("landing-map")).toHaveTextContent(id.Landing.mapCash);
  });
});
