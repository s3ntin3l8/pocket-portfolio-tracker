import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";

const replace = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/settings",
  useRouter: () => ({ replace }),
}));

const saved = vi.fn();
vi.mock("@/components/ui/save-toast", () => ({
  useSaveToast: () => ({ saved, failed: vi.fn(), done: vi.fn() }),
}));

import { LOCALE_SAVED_KEY, LocaleSwitcher } from "../src/components/locale-switcher";

describe("LocaleSwitcher", () => {
  it("exposes the languages as a radiogroup and switches locale on select", () => {
    replace.mockClear();
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <LocaleSwitcher />
      </NextIntlClientProvider>,
    );
    expect(
      screen.getByRole("radiogroup", { name: messages.Settings.language }),
    ).toBeInTheDocument();
    const en = screen.getByRole("radio", { name: messages.Settings.languageOptions.en });
    const id = screen.getByRole("radio", { name: messages.Settings.languageOptions.id });
    expect(en).toHaveAttribute("aria-checked", "true");
    expect(id).toHaveAttribute("aria-checked", "false");

    fireEvent.click(en);
    expect(replace).not.toHaveBeenCalled();
    fireEvent.click(id);
    expect(replace).toHaveBeenCalledWith("/settings", { locale: "id" });
  });

  it("keeps the section hash and confirms the switch with Undo on arrival", () => {
    replace.mockClear();
    saved.mockClear();
    window.history.replaceState(null, "", "/en/settings#preferences");
    const { unmount } = render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <LocaleSwitcher />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("radio", { name: messages.Settings.languageOptions.id }));
    expect(replace).toHaveBeenCalledWith("/settings#preferences", { locale: "id" });
    expect(sessionStorage.getItem(LOCALE_SAVED_KEY)).toBe("en");
    unmount();

    // The page in the new language draws the toast; Undo goes back without a second toast.
    render(
      <NextIntlClientProvider locale="id" messages={messages}>
        <LocaleSwitcher />
      </NextIntlClientProvider>,
    );
    expect(saved).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(LOCALE_SAVED_KEY)).toBeNull();
    saved.mock.calls[0]![0]();
    expect(replace).toHaveBeenLastCalledWith("/settings#preferences", { locale: "en" });
    expect(sessionStorage.getItem(LOCALE_SAVED_KEY)).toBeNull();
    window.history.replaceState(null, "", "/");
  });
});
