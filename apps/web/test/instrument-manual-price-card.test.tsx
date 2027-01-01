import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Instrument } from "@portfolio/api-client";
import { InstrumentManualPriceCard } from "@/components/instrument-manual-price-card";
import messages from "../messages/id.json";

const setManualPrice = vi.fn(async () => undefined);
vi.mock("@/lib/api", () => ({ useApiClient: () => ({ setManualPrice }) }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const t = messages.Instrument;

function renderCard(manualPrice: string | null = null, faceValue = "1000000") {
  const instrument = { id: "b1", faceValue, currency: "IDR", manualPrice } as Instrument;
  render(
    <NextIntlClientProvider locale="id" messages={messages}>
      <InstrumentManualPriceCard instrument={instrument} />
    </NextIntlClientProvider>,
  );
}

describe("InstrumentManualPriceCard", () => {
  beforeEach(() => setManualPrice.mockClear());

  it("converts an Indonesian percent of face value into the absolute price", async () => {
    renderCard();
    fireEvent.change(screen.getByLabelText(t.manualPricePercentLabel), {
      target: { value: "101,35" },
    });
    expect(screen.getByText(/1\.013\.500/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    await waitFor(() => expect(setManualPrice).toHaveBeenCalledWith("b1", "1013500"));
  });

  it("keeps the absolute price exact beyond JavaScript number precision", async () => {
    renderCard(null, "123456789012345678.90");
    fireEvent.change(screen.getByLabelText(t.manualPricePercentLabel), {
      target: { value: "100,01" },
    });
    expect(screen.getByText(/123\.469\.134\.691\.246\.913/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    await waitFor(() =>
      expect(setManualPrice).toHaveBeenCalledWith("b1", "123469134691246913.46789"),
    );
  });

  it("submits a stored price unchanged when the displayed percent is untouched", async () => {
    const price = "10135000.123456780";
    renderCard(price);
    expect(screen.getByLabelText(t.manualPricePercentLabel)).toHaveValue("1.013,500012345678");
    fireEvent.click(screen.getByRole("button", { name: t.save }));
    await waitFor(() => expect(setManualPrice).toHaveBeenCalledWith("b1", price));
  });
});
