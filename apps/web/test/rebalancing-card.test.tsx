import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import {
  ApiError,
  type TargetWeight,
  type DriftRow,
  type RebalancingPlan,
} from "@portfolio/api-client";

const refresh = vi.fn();
const getNetworthTargets = vi.fn<() => Promise<TargetWeight[]>>(async () => []);
const putNetworthTargets = vi.fn<() => Promise<TargetWeight[]>>(async () => []);

const getRebalancingPlan =
  vi.fn<(dimension: string, newCash: string, portfolioId?: string) => Promise<RebalancingPlan>>();

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ refresh }),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/lib/api", () => ({
  useApiClient: () => ({ getNetworthTargets, putNetworthTargets, getRebalancingPlan }),
}));

import {
  RebalancingCard,
  type RebalancingSlice,
} from "../src/components/insights/rebalancing-card";

const SLICES: RebalancingSlice[] = [
  { key: "equity", label: "Stocks", actualPct: 62 },
  { key: "gold", label: "Gold", actualPct: 20 },
  { key: "bond", label: "Bonds", actualPct: 18 },
];

const DRIFT: DriftRow[] = [
  { key: "equity", targetPct: 55, actualPct: 62, driftPct: 7, actualValue: "0", status: "over" },
  { key: "gold", targetPct: 20, actualPct: 20, driftPct: 0, actualValue: "0", status: "on_target" },
  { key: "bond", targetPct: 25, actualPct: 18, driftPct: -7, actualValue: "0", status: "under" },
];

function plan(overrides: Partial<RebalancingPlan> = {}): RebalancingPlan {
  return {
    dimension: "asset_class",
    displayCurrency: "EUR",
    newCash: "2000",
    targets: [],
    drift: DRIFT,
    trades: [
      { key: "bond", deltaValue: "1500.5", side: "buy" },
      { key: "mutual_fund", deltaValue: "499.5", side: "buy" },
    ],
    ...overrides,
  };
}

function enterAmount(amount: string) {
  fireEvent.change(screen.getByLabelText("New cash"), { target: { value: amount } });
  fireEvent.submit(screen.getByLabelText("New cash").closest("form")!);
}

function renderCard(
  drift?: DriftRow[],
  portfolioId?: string,
  slices: RebalancingSlice[] = SLICES,
  locale = "en",
  catalog = messages,
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={catalog}>
      <RebalancingCard portfolioId={portfolioId} slices={slices} drift={drift} />
    </NextIntlClientProvider>,
  );
}

const UNHELD_SLICES: RebalancingSlice[] = [
  { key: "equity", label: "Stocks", actualPct: 60 },
  { key: "bond", label: "Bonds", actualPct: 40 },
];

async function openEditor() {
  fireEvent.click(screen.getByRole("button", { name: /Edit/ }));
  await screen.findByRole("button", { name: "Save targets" });
  await screen.findByLabelText(/Stocks/);
}

describe("RebalancingCard", () => {
  beforeEach(() => {
    refresh.mockClear();
    getNetworthTargets.mockClear();
    putNetworthTargets.mockClear();
    getRebalancingPlan.mockReset();
    getRebalancingPlan.mockResolvedValue(plan());
  });

  it("read view: shows actual% and signed drift per class when targets are saved", () => {
    renderCard(DRIFT);
    expect(screen.getByText("Rebalancing")).toBeInTheDocument();
    expect(screen.getByText("62.0%")).toBeInTheDocument();
    expect(screen.getByText("7.0 pp over")).toBeInTheDocument();
    expect(screen.getByText("7.0 pp under")).toBeInTheDocument();
    // A class inside the band still shows its drift, not only "on target".
    expect(screen.getByText("0.0 pp · on target")).toBeInTheDocument();
    // The current → target pair, and no asset-class colour on the row (DESIGN.md).
    expect(screen.getByText("55.0%")).toBeInTheDocument();
    expect(document.querySelector("[style*='background']")).toBeNull();
    expect(screen.getByText("Drift 7.0%")).toBeInTheDocument();
  });

  it("shows the no-targets note when the scope has no saved targets", () => {
    renderCard(undefined);
    expect(screen.getByText(/No targets set for this scope yet/)).toBeInTheDocument();
    expect(screen.queryByText(/^Drift \d/)).not.toBeInTheDocument();
  });

  it("flips to the edit form on Edit, pre-filling from actualPct, and disables Save until the sum is 100", async () => {
    renderCard(DRIFT);
    fireEvent.click(screen.getByRole("button", { name: /Edit/ }));

    await waitFor(() => expect(getNetworthTargets).toHaveBeenCalledWith("asset_class"));
    const saveButton = await screen.findByRole("button", { name: "Save targets" });
    // Existing targets pre-fill; 55+20+25 = 100 so Save should already be enabled.
    expect(saveButton).not.toBeDisabled();

    const inputs = screen.getAllByRole("textbox");
    fireEvent.change(inputs[0], { target: { value: "90" } });
    expect(screen.getByRole("button", { name: "Save targets" })).toBeDisabled();
    expect(screen.getByText(/must equal 100%/)).toBeInTheDocument();
  });

  it("saves targets and refreshes on Save", async () => {
    getNetworthTargets.mockResolvedValueOnce([
      { key: "equity", targetPct: 55 },
      { key: "gold", targetPct: 20 },
      { key: "bond", targetPct: 25 },
    ]);
    renderCard(DRIFT);
    fireEvent.click(screen.getByRole("button", { name: /Edit/ }));
    const saveButton = await screen.findByRole("button", { name: "Save targets" });
    fireEvent.click(saveButton);

    await waitFor(() =>
      expect(putNetworthTargets).toHaveBeenCalledWith("asset_class", [
        { key: "equity", targetPct: 55 },
        { key: "gold", targetPct: 20 },
        { key: "bond", targetPct: 25 },
      ]),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("keeps a saved target for a bucket that is not held and saves it unchanged", async () => {
    getNetworthTargets.mockResolvedValueOnce([
      { key: "equity", targetPct: 60 },
      { key: "bond", targetPct: 20 },
      { key: "gold", targetPct: 20 },
    ]);
    renderCard(undefined, undefined, UNHELD_SLICES);
    await openEditor();

    expect(screen.getByLabelText(/Gold/)).toHaveValue("20");
    fireEvent.click(screen.getByRole("button", { name: "Save targets" }));

    await waitFor(() =>
      expect(putNetworthTargets).toHaveBeenCalledWith("asset_class", [
        { key: "equity", targetPct: 60 },
        { key: "bond", targetPct: 20 },
        { key: "gold", targetPct: 20 },
      ]),
    );
  });

  it("adds an asset class at 0% and saves its entered target", async () => {
    renderCard(undefined, undefined, UNHELD_SLICES);
    await openEditor();

    fireEvent.change(screen.getByRole("combobox", { name: "Add asset class" }), {
      target: { value: "gold" },
    });
    expect(screen.getByLabelText(/Gold/)).toHaveValue("0");

    fireEvent.change(screen.getByLabelText(/Gold/), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText(/Bonds/), { target: { value: "30" } });
    expect(screen.getByRole("button", { name: "Save targets" })).not.toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Save targets" }));
    await waitFor(() =>
      expect(putNetworthTargets).toHaveBeenCalledWith("asset_class", [
        { key: "equity", targetPct: 60 },
        { key: "bond", targetPct: 30 },
        { key: "gold", targetPct: 10 },
      ]),
    );
  });

  it("keeps a typed decimal draft and sends the parsed value", async () => {
    const user = userEvent.setup();
    renderCard(undefined, undefined, UNHELD_SLICES);
    await openEditor();

    fireEvent.change(screen.getByRole("combobox", { name: "Add asset class" }), {
      target: { value: "gold" },
    });
    const goldInput = screen.getByLabelText(/Gold/);
    await user.clear(goldInput);
    await user.type(goldInput, "0");
    expect(goldInput).toHaveValue("0");
    await user.type(goldInput, ".");
    expect(goldInput).toHaveValue("0.");
    await user.clear(goldInput);
    await user.type(goldInput, "0.5");
    expect(goldInput).toHaveValue("0.5");

    fireEvent.change(screen.getByLabelText(/Bonds/), { target: { value: "39.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save targets" }));
    await waitFor(() =>
      expect(putNetworthTargets).toHaveBeenCalledWith("asset_class", [
        { key: "equity", targetPct: 60 },
        { key: "bond", targetPct: 39.5 },
        { key: "gold", targetPct: 0.5 },
      ]),
    );
  });

  it("leaves a row set to 0 out of the save body", async () => {
    getNetworthTargets.mockResolvedValueOnce([
      { key: "equity", targetPct: 60 },
      { key: "bond", targetPct: 20 },
      { key: "gold", targetPct: 20 },
    ]);
    renderCard(undefined, undefined, UNHELD_SLICES);
    await openEditor();

    fireEvent.change(screen.getByLabelText(/Gold/), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText(/Bonds/), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Save targets" }));

    await waitFor(() =>
      expect(putNetworthTargets).toHaveBeenCalledWith("asset_class", [
        { key: "equity", targetPct: 60 },
        { key: "bond", targetPct: 40 },
      ]),
    );
  });

  it("resets held rows to their rounded actual share and unheld rows to 0", async () => {
    getNetworthTargets.mockResolvedValueOnce([
      { key: "equity", targetPct: 60 },
      { key: "bond", targetPct: 20 },
      { key: "gold", targetPct: 20 },
    ]);
    renderCard(undefined, undefined, [
      { key: "equity", label: "Stocks", actualPct: 62.4 },
      { key: "bond", label: "Bonds", actualPct: 18.6 },
    ]);
    await openEditor();

    fireEvent.click(screen.getByRole("button", { name: "Reset to default" }));
    expect(screen.getByLabelText(/Stocks/)).toHaveValue("62");
    expect(screen.getByLabelText(/Bonds/)).toHaveValue("19");
    expect(screen.getByLabelText(/Gold/)).toHaveValue("0");
  });

  it("parses the locale decimal comma and a dot decimal in one save", async () => {
    getNetworthTargets.mockResolvedValueOnce([
      { key: "equity", targetPct: 60 },
      { key: "bond", targetPct: 20 },
      { key: "gold", targetPct: 20 },
    ]);
    renderCard(undefined, undefined, UNHELD_SLICES, "id");
    await openEditor();

    fireEvent.change(screen.getByLabelText(/Gold/), { target: { value: "0,5" } });
    fireEvent.change(screen.getByLabelText(/Bonds/), { target: { value: "39.5" } });
    expect(screen.getByRole("button", { name: "Save targets" })).not.toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Save targets" }));

    await waitFor(() =>
      expect(putNetworthTargets).toHaveBeenCalledWith("asset_class", [
        { key: "equity", targetPct: 60 },
        { key: "bond", targetPct: 39.5 },
        { key: "gold", targetPct: 0.5 },
      ]),
    );
  });

  it("asks for the split of the entered amount and renders it with a total", async () => {
    renderCard(DRIFT);
    fireEvent.change(screen.getByLabelText("New cash"), { target: { value: "2000" } });
    fireEvent.click(screen.getByRole("button", { name: "Show split" }));

    expect(getRebalancingPlan).toHaveBeenCalledWith("asset_class", "2000", undefined);
    expect(await screen.findByText("€1,500.50")).toBeInTheDocument();
    expect(screen.getByText("€499.50")).toBeInTheDocument();
    expect(screen.getByText("€2,000.00")).toBeInTheDocument();
    // A target class with nothing held has no slice; it is still named.
    expect(screen.getByText(messages.AssetClass.mutual_fund)).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();

    // Editing the amount drops the split for the old one.
    fireEvent.change(screen.getByLabelText("New cash"), { target: { value: "300" } });
    expect(screen.queryByText("€1,500.50")).not.toBeInTheDocument();
  });

  it("sends a plain decimal string and the portfolio id", () => {
    renderCard(DRIFT, "p1");
    enterAmount("1,234.");
    expect(getRebalancingPlan).toHaveBeenCalledWith("asset_class", "1234", "p1");
  });

  it("explains an empty split and names currencies without a rate", async () => {
    getRebalancingPlan.mockResolvedValue(plan({ trades: [], fxMissingCurrencies: ["CHF"] }));
    renderCard(DRIFT);
    enterAmount("2000");
    expect(await screen.findByText(/nothing to split/)).toBeInTheDocument();
    expect(screen.getByText(/CHF/)).toBeInTheDocument();
  });

  it.each(["", "0", "0.00", "-5", "abc"])("does not call the client for %j", (amount) => {
    renderCard(DRIFT);
    enterAmount(amount);
    expect(screen.getByRole("button", { name: "Show split" })).toBeDisabled();
    expect(getRebalancingPlan).not.toHaveBeenCalled();
  });

  it("does not call the client for an amount over 24 characters", () => {
    renderCard(DRIFT);
    enterAmount("9".repeat(25));
    expect(screen.getByRole("button", { name: "Show split" })).toBeDisabled();
    expect(getRebalancingPlan).not.toHaveBeenCalled();
  });

  it("shows the field error on a 400", async () => {
    getRebalancingPlan.mockRejectedValue(new ApiError(400, "invalid_new_cash"));
    renderCard(DRIFT);
    enterAmount("2000");
    expect(await screen.findByText("Enter an amount greater than zero.")).toBeInTheDocument();
  });

  it("shows the card's error line when the request fails", async () => {
    getRebalancingPlan.mockRejectedValue(new ApiError(500, "boom"));
    renderCard(DRIFT);
    enterAmount("2000");
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not calculate the split");
  });

  it("has no new-cash field without saved targets, or while editing", async () => {
    const { unmount } = renderCard(undefined);
    expect(screen.queryByLabelText("New cash")).not.toBeInTheDocument();
    unmount();
    renderCard(DRIFT);
    fireEvent.click(screen.getByRole("button", { name: /Edit/ }));
    await screen.findByRole("button", { name: "Save targets" });
    expect(screen.queryByLabelText("New cash")).not.toBeInTheDocument();
  });
});
