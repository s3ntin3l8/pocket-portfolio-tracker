import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";

const putPreferences = vi.fn(async (_p: unknown) => ({}));
const saved = vi.fn();
const done = vi.fn();
vi.mock("@/lib/api", () => ({ useApiClient: () => ({ putPreferences }) }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/components/ui/save-toast", () => ({
  useSaveToast: () => ({ saved, failed: vi.fn(), done }),
}));

import { AssistantHistoryToggle } from "../src/components/settings-sections/assistant-history-toggle";

const S = messages.Settings;

describe("AssistantHistoryToggle Undo", () => {
  it("asks before undoing 'on', since turning it off deletes what was stored", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AssistantHistoryToggle enabled={false} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByRole("switch", { name: S.assistantHistoryLabel }));
    await waitFor(() => expect(saved).toHaveBeenCalled());
    putPreferences.mockClear();

    act(() => saved.mock.calls[0]![0]());
    const dialog = await screen.findByRole("dialog");
    expect(putPreferences).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: S.assistantHistoryOffConfirm }));
    await waitFor(() =>
      expect(putPreferences).toHaveBeenCalledWith({ assistantSaveHistory: false }),
    );
    expect(done).toHaveBeenCalledWith(messages.SettingsPage.conversationsDeleted);
    await waitFor(() => expect(screen.getByRole("switch")).not.toBeChecked());
  });
});
