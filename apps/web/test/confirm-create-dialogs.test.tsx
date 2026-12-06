import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import { ConfirmActionDialog } from "../src/components/ui/confirm-action-dialog";
import { CreateDialog } from "../src/components/ui/create-dialog";

function withIntl(ui: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>,
  );
}

const realMatchMedia = window.matchMedia;
function setPhone(phone: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: phone && query.includes("47.5rem"),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

afterEach(() => {
  window.matchMedia = realMatchMedia;
});

describe("ConfirmActionDialog", () => {
  it("names the object in a chip, then Cancel / the destructive action", () => {
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    withIntl(
      <ConfirmActionDialog
        open
        onOpenChange={onOpenChange}
        title="Revoke token?"
        subject="Laptop CLI"
        description="Anything that uses it stops working."
        confirmLabel="Revoke"
        onConfirm={onConfirm}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: "Revoke token?" });
    expect(dialog.querySelector("[data-slot=confirm-subject]")?.textContent).toBe("Laptop CLI");
    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("stays the centred card without a chip by default (unchanged for existing callers)", () => {
    setPhone(true);
    withIntl(
      <ConfirmActionDialog
        open
        onOpenChange={() => {}}
        title="Delete?"
        description="Gone for good."
        onConfirm={() => {}}
      />,
    );
    const dialog = screen.getByRole("dialog", { name: "Delete?" });
    expect(dialog.querySelector("[data-slot=confirm-subject]")).toBeNull();
    expect(dialog.hasAttribute("data-vaul-drawer")).toBe(false);
  });

  it("is a bottom sheet on phones when asked", () => {
    setPhone(true);
    const onConfirm = vi.fn();
    withIntl(
      <ConfirmActionDialog
        open
        sheetOnMobile
        onOpenChange={() => {}}
        title="Delete depot?"
        subject="Sample depot"
        description="Its transactions are deleted too."
        confirmLabel="Delete"
        onConfirm={onConfirm}
        busy
      />,
    );
    const sheet = screen.getByRole("dialog", { name: "Delete depot?" });
    expect(sheet.hasAttribute("data-vaul-drawer")).toBe(true);
    expect(sheet.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.getElementById(sheet.getAttribute("aria-describedby")!)?.textContent).toBe(
      "Its transactions are deleted too.",
    );
    expect(sheet.querySelector("[data-slot=confirm-subject]")?.textContent).toBe("Sample depot");
    // busy disables the action.
    expect((screen.getByRole("button", { name: /Delete$/ }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("stays a dialog from 760px even when asked for a sheet", () => {
    setPhone(false);
    withIntl(
      <ConfirmActionDialog
        open
        sheetOnMobile
        onOpenChange={() => {}}
        title="Delete depot?"
        description="x"
        onConfirm={() => {}}
      />,
    );
    expect(
      screen.getByRole("dialog", { name: "Delete depot?" }).hasAttribute("data-vaul-drawer"),
    ).toBe(false);
  });
});

describe("CreateDialog", () => {
  it("submits the form with the primary button and Enter, and Cancel closes it", () => {
    const onSubmit = vi.fn();
    const onOpenChange = vi.fn();
    withIntl(
      <CreateDialog
        open
        onOpenChange={onOpenChange}
        title="Create token"
        submitLabel="Create token"
        onSubmit={onSubmit}
      >
        <label>
          Name
          <input name="name" />
        </label>
      </CreateDialog>,
    );
    expect(screen.getByRole("dialog", { name: "Create token" })).toBeTruthy();
    // The mobile header carries the title and a back button that closes.
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Create token" }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    fireEvent.submit(screen.getByLabelText("Name").closest("form")!);
    expect(onSubmit).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("does not submit while busy or disabled", () => {
    const onSubmit = vi.fn();
    const { rerender } = withIntl(
      <CreateDialog
        open
        onOpenChange={() => {}}
        title="Add depot"
        submitLabel="Create depot"
        onSubmit={onSubmit}
        busy
      >
        <input aria-label="Name" />
      </CreateDialog>,
    );
    expect(
      (screen.getByRole("button", { name: /Create depot$/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.submit(screen.getByLabelText("Name").closest("form")!);
    rerender(
      <NextIntlClientProvider locale="en" messages={messages}>
        <CreateDialog
          open
          onOpenChange={() => {}}
          title="Add depot"
          submitLabel="Create depot"
          onSubmit={onSubmit}
          submitDisabled
        >
          <input aria-label="Name" />
        </CreateDialog>
      </NextIntlClientProvider>,
    );
    fireEvent.submit(screen.getByLabelText("Name").closest("form")!);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
