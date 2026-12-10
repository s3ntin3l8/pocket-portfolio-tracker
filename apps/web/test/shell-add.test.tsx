import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  ShellAddProvider,
  useOpenShellAdd,
  useRegisterShellAdd,
} from "../src/components/shell-add";

function Owner({
  open,
  enabled = true,
}: {
  open: ((trigger?: HTMLElement | null) => void) | null;
  enabled?: boolean;
}) {
  useRegisterShellAdd(open, enabled);
  return null;
}

function BottomAdd() {
  const open = useOpenShellAdd();
  return (
    <button type="button" onClick={(e) => open(e.currentTarget)}>
      add
    </button>
  );
}

const click = () => fireEvent.click(screen.getByRole("button", { name: "add" }));

describe("shell add registration", () => {
  it("reaches an opener that arrives after mount", () => {
    const open = vi.fn();
    const { rerender } = render(
      <ShellAddProvider>
        <Owner open={null} />
        <BottomAdd />
      </ShellAddProvider>,
    );
    click(); // nothing to call yet, and no throw
    expect(open).not.toHaveBeenCalled();
    rerender(
      <ShellAddProvider>
        <Owner open={open} />
        <BottomAdd />
      </ShellAddProvider>,
    );
    click();
    expect(open).toHaveBeenCalledTimes(1);
    // The trigger travels along, so the menu can anchor to it and return focus there.
    expect(open).toHaveBeenCalledWith(screen.getByRole("button", { name: "add" }));
  });

  it("always calls the latest opener", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(
      <ShellAddProvider>
        <Owner open={first} />
        <BottomAdd />
      </ShellAddProvider>,
    );
    rerender(
      <ShellAddProvider>
        <Owner open={second} />
        <BottomAdd />
      </ShellAddProvider>,
    );
    click();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("is not overwritten or cleared by a disabled (page-local) caller", () => {
    const shell = vi.fn();
    const local = vi.fn();
    const { rerender } = render(
      <ShellAddProvider>
        <Owner open={shell} />
        <Owner open={local} enabled={false} />
        <BottomAdd />
      </ShellAddProvider>,
    );
    click();
    expect(shell).toHaveBeenCalledTimes(1);
    expect(local).not.toHaveBeenCalled();
    // The page-local one unmounting leaves the shell's registration in place.
    rerender(
      <ShellAddProvider>
        <Owner open={shell} />
        <BottomAdd />
      </ShellAddProvider>,
    );
    click();
    expect(shell).toHaveBeenCalledTimes(2);
  });

  it("clears the registration when the owner unmounts", () => {
    const open = vi.fn();
    const { rerender } = render(
      <ShellAddProvider>
        <Owner open={open} />
        <BottomAdd />
      </ShellAddProvider>,
    );
    rerender(
      <ShellAddProvider>
        <BottomAdd />
      </ShellAddProvider>,
    );
    click();
    expect(open).not.toHaveBeenCalled();
  });
});
