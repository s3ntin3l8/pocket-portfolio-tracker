import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { ApiError } from "@portfolio/api-client";
import {
  DeleteAccountPanel,
  type DeleteAccountClient,
} from "../src/components/delete-account-panel";
import { signOutAndClearCaches } from "../src/components/sign-out-button";
import messages from "../messages/en.json";

vi.mock("@/components/sign-out-button", () => ({ signOutAndClearCaches: vi.fn() }));

const m = messages.Settings;

function renderDialog(deleteMe: DeleteAccountClient["deleteMe"], local = true) {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <DeleteAccountPanel client={{ deleteMe }} email="me@example.com" local={local} />
    </NextIntlClientProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: m.deleteAccountOpen }));
}

const confirmButton = () =>
  screen.getByRole("button", { name: m.deleteAccountConfirm }) as HTMLButtonElement;

const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("DeleteAccountPanel", () => {
  beforeEach(() => vi.mocked(signOutAndClearCaches).mockClear());

  it("keeps confirm disabled until the password is filled, then deletes and signs out", async () => {
    const fn = vi.fn().mockResolvedValue({ deleted: true });
    renderDialog(fn);
    expect(confirmButton().disabled).toBe(true);
    expect(screen.queryByText(m.deleteAccountRecreated)).toBeNull();

    fill(m.currentPasswordLabel, "hunter2hunter2");
    expect(confirmButton().disabled).toBe(false);
    fireEvent.click(confirmButton());

    await waitFor(() => expect(signOutAndClearCaches).toHaveBeenCalledTimes(1));
    expect(fn).toHaveBeenCalledWith({ password: "hunter2hunter2" }); // pragma: allowlist secret
  });

  it("asks a single sign-on account for its e-mail and says it is created again", async () => {
    const fn = vi.fn().mockResolvedValue({ deleted: true });
    renderDialog(fn, false);
    expect(screen.getByText(m.deleteAccountRecreated)).toBeTruthy();
    fill(m.deleteAccountEmailLabel, "   ");
    expect(confirmButton().disabled).toBe(true);

    fill(m.deleteAccountEmailLabel, " Me@Example.com ");
    fireEvent.click(confirmButton());

    await waitFor(() => expect(signOutAndClearCaches).toHaveBeenCalled());
    expect(fn).toHaveBeenCalledWith({ email: "Me@Example.com" });
  });

  it.each([
    [400, "confirmation_mismatch", m.deleteAccountWrongPassword],
    [409, "last_admin", m.deleteAccountLastAdmin],
    [429, "Too Many Requests", m.deleteAccountRateLimited],
    [403, "interactive_session_required", m.deleteAccountSessionRequired],
    [500, "internal", m.deleteAccountError],
  ])("shows a message for %i %s and stays signed in", async (status, code, text) => {
    const fn = vi.fn().mockRejectedValue(new ApiError(status, JSON.stringify({ error: code })));
    renderDialog(fn);
    fill(m.currentPasswordLabel, "nope");
    fireEvent.click(confirmButton());

    await waitFor(() => expect(screen.getByText(text)).toBeTruthy());
    expect(signOutAndClearCaches).not.toHaveBeenCalled();
  });
});
