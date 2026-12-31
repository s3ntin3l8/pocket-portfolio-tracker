import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";

const refresh = vi.fn();
const updateMe = vi.fn(async () => ({}));

vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ({ refresh }),
}));
vi.mock("@/lib/api", () => ({
  useApiClient: () => ({ updateMe }),
}));

import { DisplayCurrency } from "../src/components/display-currency";

function renderCurrency(current = "IDR") {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <DisplayCurrency current={current} />
    </NextIntlClientProvider>,
  );
  return screen.getByLabelText(messages.Settings.displayCurrency) as HTMLSelectElement;
}

describe("DisplayCurrency", () => {
  beforeEach(() => {
    refresh.mockClear();
    updateMe.mockClear();
    document.cookie = "display_currency=; max-age=0; path=/";
  });

  it("shows the current currency as a select", () => {
    const select = renderCurrency("EUR");
    expect(select).toHaveValue("EUR");
    expect(select.tagName).toBe("SELECT");
  });

  it("offers CHF beyond the pinned four", () => {
    const select = renderCurrency("IDR");
    expect(within(select).getByRole("option", { name: "CHF" })).toBeInTheDocument();
  });

  it("persists a new currency immediately and refreshes", async () => {
    const select = renderCurrency("IDR");
    fireEvent.change(select, { target: { value: "USD" } });
    await waitFor(() => expect(updateMe).toHaveBeenCalledWith({ displayCurrency: "USD" }));
    // The selection only flips after updateMe resolves and React re-renders; under load
    // that lands after the call itself is visible, so wait for it rather than assume it.
    await waitFor(() => expect(select).toHaveValue("USD"));
    expect(refresh).toHaveBeenCalled();
  });

  it("picking CHF saves it and writes the display_currency cookie", async () => {
    const select = renderCurrency("IDR");
    fireEvent.change(select, { target: { value: "CHF" } });
    await waitFor(() => expect(updateMe).toHaveBeenCalledWith({ displayCurrency: "CHF" }));
    expect(document.cookie).toContain("display_currency=CHF");
    await waitFor(() => expect(select).toHaveValue("CHF"));
    expect(refresh).toHaveBeenCalled();
  });

  it("does nothing when the current currency is picked again", () => {
    const select = renderCurrency("IDR");
    fireEvent.change(select, { target: { value: "IDR" } });
    expect(updateMe).not.toHaveBeenCalled();
  });
});
