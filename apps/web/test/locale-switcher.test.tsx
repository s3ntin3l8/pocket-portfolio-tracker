import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { choose, pickerTrigger } from "./picker-helpers";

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

function renderSwitcher(locale = "en") {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <LocaleSwitcher />
    </NextIntlClientProvider>,
  );
}

describe("LocaleSwitcher", () => {
  it("exposes the languages as a radiogroup and a picker, and switches locale on select", () => {
    replace.mockClear();
    renderSwitcher();
    expect(
      screen.getByRole("radiogroup", { name: messages.Settings.language }),
    ).toBeInTheDocument();
    const en = screen.getByRole("radio", { name: messages.Settings.languageOptions.en });
    const id = screen.getByRole("radio", { name: messages.Settings.languageOptions.id });
    expect(en).toHaveAttribute("aria-checked", "true");
    expect(id).toHaveAttribute("aria-checked", "false");
    expect(pickerTrigger(messages.Settings.language)).toHaveAccessibleName(
      `${messages.Settings.language}: ${messages.Settings.languageOptions.en}`,
    );

    fireEvent.click(en);
    expect(replace).not.toHaveBeenCalled();
    fireEvent.click(id);
    expect(replace).toHaveBeenCalledWith("/settings", { locale: "id" });
  });

  it("switches locale from the picker", () => {
    replace.mockClear();
    renderSwitcher();
    expect(pickerTrigger(messages.Settings.language)).toHaveAccessibleName(
      `${messages.Settings.language}: ${messages.Settings.languageOptions.en}`,
    );
    choose(messages.Settings.language, messages.Settings.languageOptions.id);
    expect(replace).toHaveBeenCalledWith("/settings", { locale: "id" });
  });

  it("keeps the section hash and confirms the switch with Undo on arrival", () => {
    replace.mockClear();
    saved.mockClear();
    window.history.replaceState(null, "", "/en/settings#preferences");
    const { unmount } = renderSwitcher();
    fireEvent.click(screen.getByRole("radio", { name: messages.Settings.languageOptions.id }));
    expect(replace).toHaveBeenCalledWith("/settings#preferences", { locale: "id" });
    expect(sessionStorage.getItem(LOCALE_SAVED_KEY)).toBe("en");
    unmount();

    // The page in the new language draws the toast; Undo goes back without a second toast.
    renderSwitcher("id");
    expect(saved).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(LOCALE_SAVED_KEY)).toBeNull();
    saved.mock.calls[0]![0]();
    expect(replace).toHaveBeenLastCalledWith("/settings#preferences", { locale: "en" });
    expect(sessionStorage.getItem(LOCALE_SAVED_KEY)).toBeNull();
    window.history.replaceState(null, "", "/");
  });
});
