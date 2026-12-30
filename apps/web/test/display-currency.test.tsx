import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { choose, pickerTrigger } from "./picker-helpers";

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
}

describe("DisplayCurrency", () => {
  beforeEach(() => {
    refresh.mockClear();
    updateMe.mockClear();
    document.cookie = "display_currency=; max-age=0; path=/";
  });

  it("marks the current currency as pressed and names the picker", () => {
    renderCurrency("EUR");
    expect(
      screen.getByRole("radiogroup", { name: messages.Settings.displayCurrency }),
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "EUR" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "USD" })).toHaveAttribute("aria-checked", "false");
    expect(pickerTrigger(messages.Settings.displayCurrency)).toHaveAccessibleName(
      `${messages.Settings.displayCurrency}: EUR`,
    );
  });

  it("persists a new currency immediately from the segmented switch and refreshes", async () => {
    renderCurrency("IDR");
    fireEvent.click(screen.getByRole("radio", { name: "USD" }));
    await waitFor(() => expect(updateMe).toHaveBeenCalledWith({ displayCurrency: "USD" }));
    // The selection only flips after updateMe resolves and React re-renders; under load
    // that lands after the call itself is visible, so wait for it rather than assume it.
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "USD" })).toHaveAttribute("aria-checked", "true"),
    );
    await waitFor(() =>
      expect(pickerTrigger(messages.Settings.displayCurrency)).toHaveAccessibleName(
        `${messages.Settings.displayCurrency}: USD`,
      ),
    );
    expect(document.cookie).toContain("display_currency=USD");
    expect(refresh).toHaveBeenCalled();
  });

  it("persists a new currency immediately from the picker and refreshes", async () => {
    renderCurrency("IDR");
    choose(messages.Settings.displayCurrency, "USD");
    await waitFor(() => expect(updateMe).toHaveBeenCalledWith({ displayCurrency: "USD" }));
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "USD" })).toHaveAttribute("aria-checked", "true"),
    );
    await waitFor(() =>
      expect(pickerTrigger(messages.Settings.displayCurrency)).toHaveAccessibleName(
        `${messages.Settings.displayCurrency}: USD`,
      ),
    );
    expect(document.cookie).toContain("display_currency=USD");
    expect(refresh).toHaveBeenCalled();
  });

  it("does nothing when the current currency is clicked again", () => {
    renderCurrency("IDR");
    fireEvent.click(screen.getByRole("radio", { name: "IDR" }));
    choose(messages.Settings.displayCurrency, "IDR");
    expect(updateMe).not.toHaveBeenCalled();
  });
});
