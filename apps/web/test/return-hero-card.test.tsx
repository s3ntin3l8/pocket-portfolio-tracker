import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { ReturnHeroCard } from "../src/components/insights/return-hero-card";
import messages from "../messages/en.json";

type Props = Parameters<typeof ReturnHeroCard>[0];
const base: Props = {
  xirr: 0.084,
  sinceYear: 2021,
  young: false,
  thisYearXirr: 0.11,
  twrSincePct: 56.1,
  benchmark: { symbol: "^GSPC", activeReturn: -0.318, since: "Jan 2021" },
};

function renderHero(props: Partial<Props> = {}, locale = "en") {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <ReturnHeroCard {...base} {...props} />
    </NextIntlClientProvider>,
  );
}

describe("ReturnHeroCard", () => {
  it("shows the XIRR as the hero figure with its money-weighted basis", () => {
    renderHero();
    expect(screen.getByText("+8.40%")).toHaveClass("text-hero", "text-success");
    expect(screen.getByText(/Money-weighted.*since Jan 2021/)).toBeInTheDocument();
  });

  it("puts each context figure beside the basis it is measured on", () => {
    renderHero();
    expect(screen.getByText("This year · XIRR")).toBeInTheDocument();
    expect(screen.getByText("+11.00%")).toBeInTheDocument();
    expect(screen.getByText("Time-weighted · since 2021")).toBeInTheDocument();
    expect(screen.getByText("+56.10%")).toBeInTheDocument();
    expect(screen.getByText("Active return vs S&P 500")).toBeInTheDocument();
    expect(screen.getByText("-31.80%")).toHaveClass("text-destructive");
    expect(screen.getByText("Cumulative since Jan 2021")).toBeInTheDocument();
  });

  it("leaves out the figures the API did not return, and shows a dash for no XIRR", () => {
    renderHero({ xirr: null, thisYearXirr: null, twrSincePct: null, benchmark: null });
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.queryByText("This year · XIRR")).toBeNull();
    expect(screen.queryByRole("term")).toBeNull();
  });

  it("warns that a young XIRR may overstate", () => {
    renderHero({ young: true });
    expect(screen.getByText(/annualised from under a year/)).toBeInTheDocument();
  });
});
