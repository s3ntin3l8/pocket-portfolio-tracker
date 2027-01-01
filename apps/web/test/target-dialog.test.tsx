import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import type { TargetWeight } from "@portfolio/api-client";

const refresh = vi.fn();
const getNetworthTargets = vi.fn<() => Promise<TargetWeight[]>>(async () => []);
const putNetworthTargets = vi.fn<() => Promise<TargetWeight[]>>(async () => []);
const getPortfolioTargets = vi.fn<() => Promise<TargetWeight[]>>(async () => []);
const putPortfolioTargets = vi.fn<() => Promise<TargetWeight[]>>(async () => []);

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ refresh }),
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("@/lib/api", () => ({
  useApiClient: () => ({
    getNetworthTargets,
    putNetworthTargets,
    getPortfolioTargets,
    putPortfolioTargets,
  }),
}));

import { TargetDialog, type TargetSlice } from "../src/components/allocation/target-dialog";

const SLICES: TargetSlice[] = [
  { key: "equity", label: "Stocks", actualPct: 60 },
  { key: "bond", label: "Bonds", actualPct: 40 },
];

function renderDialog({
  dimension = "asset_class",
  slices = SLICES,
}: {
  dimension?: string;
  slices?: TargetSlice[];
} = {}) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <TargetDialog
        dimension={dimension}
        dimensionLabel="By Class"
        slices={slices}
        trigger={<button type="button">Open targets</button>}
      />
    </NextIntlClientProvider>,
  );
}

async function openDialog() {
  fireEvent.click(screen.getByRole("button", { name: "Open targets" }));
  await screen.findByRole("button", { name: "Save targets" });
  return screen.findByLabelText("Stocks");
}

describe("TargetDialog", () => {
  beforeEach(() => {
    refresh.mockClear();
    getNetworthTargets.mockClear();
    putNetworthTargets.mockClear();
    getPortfolioTargets.mockClear();
    putPortfolioTargets.mockClear();
  });

  it("keeps a saved target for a bucket that is not held and saves it unchanged", async () => {
    getNetworthTargets.mockResolvedValueOnce([
      { key: "equity", targetPct: 60 },
      { key: "bond", targetPct: 20 },
      { key: "gold", targetPct: 20 },
    ]);
    renderDialog();
    await openDialog();

    expect(screen.getByLabelText("Gold")).toHaveValue("20");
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
    renderDialog();
    await openDialog();

    fireEvent.change(screen.getByRole("combobox", { name: "Add asset class" }), {
      target: { value: "gold" },
    });
    expect(screen.getByLabelText("Gold")).toHaveValue("0");

    fireEvent.change(screen.getByLabelText("Gold"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Bonds"), { target: { value: "30" } });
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
    renderDialog();
    await openDialog();

    fireEvent.change(screen.getByRole("combobox", { name: "Add asset class" }), {
      target: { value: "gold" },
    });
    const goldInput = screen.getByLabelText("Gold");
    await user.clear(goldInput);
    await user.type(goldInput, "0");
    expect(goldInput).toHaveValue("0");
    await user.type(goldInput, ".");
    expect(goldInput).toHaveValue("0.");
    await user.clear(goldInput);
    await user.type(goldInput, "0.5");
    expect(goldInput).toHaveValue("0.5");

    fireEvent.change(screen.getByLabelText("Bonds"), { target: { value: "39.5" } });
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
    renderDialog();
    await openDialog();

    fireEvent.change(screen.getByLabelText("Gold"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Bonds"), { target: { value: "40" } });
    fireEvent.click(screen.getByRole("button", { name: "Save targets" }));

    await waitFor(() =>
      expect(putNetworthTargets).toHaveBeenCalledWith("asset_class", [
        { key: "equity", targetPct: 60 },
        { key: "bond", targetPct: 40 },
      ]),
    );
  });

  it("shows an unheld saved target under its key and no add control for other dimensions", async () => {
    getNetworthTargets.mockResolvedValueOnce([{ key: "EUR", targetPct: 100 }]);
    renderDialog({ dimension: "currency", slices: [] });
    fireEvent.click(screen.getByRole("button", { name: "Open targets" }));
    await screen.findByRole("button", { name: "Save targets" });

    expect(await screen.findByLabelText("EUR")).toHaveValue("100");
    expect(screen.queryByRole("combobox", { name: "Add asset class" })).not.toBeInTheDocument();
  });
});
