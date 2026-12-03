import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { SummaryRail } from "../src/components/add-transaction-form/summary-rail";

const t = (key: string) => `t:${key}`;
const tt = (key: string) => `type:${key}`;

function renderRail(portfolio: React.ComponentProps<typeof SummaryRail>["portfolio"]) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <SummaryRail
        portfolio={portfolio}
        type="buy"
        quantity="10"
        price="128.44"
        fees="1"
        tax=""
        currency="EUR"
        t={t}
        tt={tt}
      />
    </NextIntlClientProvider>,
  );
}

describe("SummaryRail", () => {
  it("names the depot with its code, then owner and country", () => {
    const { container } = renderRail({
      id: "p1",
      name: "Trade Republic",
      brokerage: "Trade Republic",
      accountHolder: "Sample Investor",
      country: "DE",
      depotCode: { owner: "code-yellow", country: "ink", depot: "code-green" },
    });
    expect(screen.getByText("Trade Republic")).toBeInTheDocument();
    expect(screen.getByText("Sample Investor · Germany")).toBeInTheDocument();
    expect(container.querySelectorAll("[data-token]")).toHaveLength(3);
  });

  it("falls back to the brokerage icon and line without a code or owner", () => {
    const { container } = renderRail({
      id: "p1",
      name: "Main",
      brokerage: "DKB",
      accountHolder: null,
    });
    expect(container.querySelector("[data-token]")).toBeNull();
    expect(screen.getAllByText("DKB").length).toBeGreaterThan(0);
  });

  it("totals a buy with its fees", () => {
    renderRail(undefined);
    expect(screen.getByText("€1,285.40")).toBeInTheDocument();
    expect(screen.getByText("type:buy")).toBeInTheDocument();
  });
});
