import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";

const refresh = vi.fn();
const putPreferences = vi.fn(async (_body: unknown) => ({}));
const saved = vi.fn();
const failed = vi.fn();

vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/api", () => ({ useApiClient: () => ({ putPreferences }) }));
vi.mock("@/components/ui/save-toast", () => ({
  useSaveToast: () => ({ saved, failed, done: vi.fn() }),
}));

import {
  BenchmarksField,
  CostBasisCards,
  RetirementAgeField,
  RiskFreeRateField,
  TaxCodeCards,
} from "../src/components/settings-page/investing";

const S = messages.Settings;
const P = messages.SettingsPage;

function wrap(node: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {node}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  refresh.mockClear();
  putPreferences.mockReset();
  putPreferences.mockImplementation(async () => ({}));
  saved.mockClear();
  failed.mockClear();
});

describe("Tax code and cost basis cards", () => {
  it("marks the stored choice and saves a new one at once, with Undo", async () => {
    wrap(<TaxCodeCards value="DE" />);
    const germany = screen.getByRole("radio", { name: /Germany/ });
    expect(germany).toHaveAttribute("aria-checked", "true");
    // Short effect from 760px, the fuller one on phones.
    expect(screen.getByText(P.taxGermanyShort)).toBeInTheDocument();
    expect(screen.getByText(S.investingTaxNoteDe)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: /Indonesia/ }));
    await waitFor(() => expect(putPreferences).toHaveBeenCalledWith({ taxRegime: "ID" }));
    await waitFor(() => expect(saved).toHaveBeenCalled());
    expect(refresh).toHaveBeenCalled();

    // Undo sends the previous value back.
    saved.mock.calls[0]![0]();
    await waitFor(() => expect(putPreferences).toHaveBeenLastCalledWith({ taxRegime: "DE" }));
  });

  it("puts the card back and offers Retry when the save fails", async () => {
    putPreferences.mockRejectedValueOnce(new Error("boom"));
    wrap(<CostBasisCards value="purchase_price" />);
    fireEvent.click(screen.getByRole("radio", { name: /Total paid/ }));
    await waitFor(() => expect(failed).toHaveBeenCalled());
    expect(screen.getByRole("radio", { name: /Purchase price/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });
});

describe("number fields", () => {
  it("saves the retirement age on Enter, only when changed and valid", async () => {
    wrap(<RetirementAgeField age={67} />);
    const input = screen.getByLabelText(S.retirementAge);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(putPreferences).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "90" } });
    fireEvent.blur(input);
    expect(await screen.findByText(P.retirementAgeInvalid)).toBeInTheDocument();
    expect(putPreferences).not.toHaveBeenCalled();
    expect(input).toHaveAttribute("aria-invalid", "true");

    fireEvent.change(input, { target: { value: "65" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(putPreferences).toHaveBeenCalledWith({ retirementAge: 65 }));
  });

  it("clears the retirement age with an empty field", async () => {
    wrap(<RetirementAgeField age={67} />);
    const input = screen.getByLabelText(S.retirementAge);
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    await waitFor(() => expect(putPreferences).toHaveBeenCalledWith({ retirementAge: null }));
  });

  it("saves the risk-free rate on blur and refuses a rate above 1", async () => {
    wrap(<RiskFreeRateField rate={null} />);
    const input = screen.getByLabelText(S.riskFreeRateLabel);
    fireEvent.change(input, { target: { value: "3" } });
    fireEvent.blur(input);
    expect(await screen.findByText(P.riskFreeRateInvalid)).toBeInTheDocument();
    fireEvent.change(input, { target: { value: "0.025" } });
    fireEvent.blur(input);
    await waitFor(() => expect(putPreferences).toHaveBeenCalledWith({ riskFreeRate: 0.025 }));
  });
});

describe("BenchmarksField", () => {
  const sp = { symbol: "^GSPC", displayName: "S&P 500", displayOrder: 0 };

  it("adds a symbol at once and ignores a duplicate", async () => {
    wrap(<BenchmarksField symbols={[sp]} />);
    const input = screen.getByLabelText(S.benchmarkSymbolLabel);
    fireEvent.change(input, { target: { value: "^GSPC" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(putPreferences).not.toHaveBeenCalled();
    // A duplicate is not added, what was typed stays, and the field says why.
    expect(input).toHaveValue("^GSPC");
    expect(screen.getByRole("status")).toHaveTextContent(P.benchmarkDuplicate);

    fireEvent.change(input, { target: { value: "URTH" } });
    fireEvent.click(screen.getByRole("button", { name: S.addBenchmark }));
    await waitFor(() =>
      expect(putPreferences).toHaveBeenCalledWith({
        benchmarkSymbols: [
          { symbol: "^GSPC", displayName: "S&P 500" },
          { symbol: "URTH", displayName: expect.any(String) },
        ],
      }),
    );
  });

  it("removes a symbol at once and hides the input at three", async () => {
    wrap(
      <BenchmarksField
        symbols={[
          sp,
          { symbol: "A", displayName: "A", displayOrder: 1 },
          { symbol: "B", displayName: "B", displayOrder: 2 },
        ]}
      />,
    );
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: `${S.removeBenchmark} A` }));
    await waitFor(() =>
      expect(putPreferences).toHaveBeenCalledWith({
        benchmarkSymbols: [
          { symbol: "^GSPC", displayName: "S&P 500" },
          { symbol: "B", displayName: "B" },
        ],
      }),
    );
    expect(screen.getByRole("textbox")).toBeInTheDocument();
  });
});
