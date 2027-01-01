"use client";

import * as React from "react";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

interface DismissClickGuard {
  /** Swallow the click that follows an outside pointerdown dismissal; null for modal menus. */
  swallow: (() => void) | null;
  /** The trigger node: its own click toggles the menu rather than activating the page. */
  triggerRef: React.RefObject<HTMLElement | null>;
}

const DismissClickGuardContext = React.createContext<DismissClickGuard>({
  swallow: null,
  triggerRef: { current: null },
});

/**
 * Wraps the Radix root. A non-modal menu lets an outside tap through to the page, so a tap
 * meant to dismiss it would also activate the row or button underneath. Swallow the click that
 * follows the dismiss pointerdown; the next pointerdown, pointercancel, keydown or a short
 * timeout clears the guard if that press never produces a click.
 */
function DropdownMenu({
  modal = true,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Root>) {
  const cancelRef = React.useRef<(() => void) | null>(null);
  const triggerRef = React.useRef<HTMLElement | null>(null);
  const swallow = React.useCallback(() => {
    cancelRef.current?.();
    const onClick = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };
    const onCancel = () => cancel();
    const timer = window.setTimeout(cancel, 1000);
    function cancel() {
      window.clearTimeout(timer);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("pointerdown", onCancel, true);
      document.removeEventListener("pointercancel", onCancel, true);
      document.removeEventListener("keydown", onCancel, true);
      cancelRef.current = null;
    }
    cancelRef.current = cancel;
    document.addEventListener("click", onClick, true);
    document.addEventListener("pointerdown", onCancel, true);
    document.addEventListener("pointercancel", onCancel, true);
    document.addEventListener("keydown", onCancel, true);
  }, []);
  React.useEffect(() => () => cancelRef.current?.(), []);
  const guard = React.useMemo(
    () => ({ swallow: modal ? null : swallow, triggerRef }),
    [modal, swallow],
  );
  return (
    <DismissClickGuardContext.Provider value={guard}>
      <DropdownMenuPrimitive.Root modal={modal} {...props} />
    </DismissClickGuardContext.Provider>
  );
}

const DropdownMenuTrigger = React.forwardRef<
  HTMLButtonElement,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Trigger>
>(function DropdownMenuTrigger(props, forwardedRef) {
  const { triggerRef } = React.useContext(DismissClickGuardContext);
  const setRef = React.useCallback(
    (node: HTMLButtonElement | null) => {
      triggerRef.current = node;
      if (typeof forwardedRef === "function") forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    },
    [triggerRef, forwardedRef],
  );
  return <DropdownMenuPrimitive.Trigger ref={setRef} {...props} />;
});

const DropdownMenuRadioGroup = DropdownMenuPrimitive.RadioGroup;

function DropdownMenuContent({
  className,
  sideOffset = 4,
  container,
  onPointerDownOutside,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Content> & {
  /** Where the portal mounts; defaults to `document.body`. */
  container?: React.ComponentProps<typeof DropdownMenuPrimitive.Portal>["container"];
}) {
  const guard = React.useContext(DismissClickGuardContext);
  return (
    <DropdownMenuPrimitive.Portal container={container}>
      <DropdownMenuPrimitive.Content
        sideOffset={sideOffset}
        className={cn(
          "z-50 min-w-[12rem] overflow-hidden rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-modal origin-(--radix-dropdown-menu-content-transform-origin) data-[state=open]:animate-pop-in data-[state=closed]:animate-pop-out data-[state=closed]:pointer-events-none",
          className,
        )}
        onPointerDownOutside={(event) => {
          onPointerDownOutside?.(event);
          if (event.defaultPrevented || !guard.swallow) return;
          if (event.target instanceof Node && guard.triggerRef.current?.contains(event.target)) {
            return;
          }
          guard.swallow();
        }}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  );
}

function DropdownMenuItem({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Item>) {
  return (
    <DropdownMenuPrimitive.Item
      className={cn(
        "relative flex cursor-pointer select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none transition-colors focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

/** One radio option: a check mark in the gutter marks the selected one. */
function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.RadioItem>) {
  return (
    <DropdownMenuPrimitive.RadioItem
      className={cn(
        "relative flex min-h-hit cursor-pointer select-none items-center rounded-sm py-1.5 pl-8 pr-3 text-body-sm outline-none transition-colors focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
        className,
      )}
      {...props}
    >
      <span className="absolute left-2 flex size-4 items-center justify-center">
        <DropdownMenuPrimitive.ItemIndicator>
          <Check aria-hidden className="size-4" />
        </DropdownMenuPrimitive.ItemIndicator>
      </span>
      {children}
    </DropdownMenuPrimitive.RadioItem>
  );
}

function DropdownMenuLabel({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Label>) {
  return (
    <DropdownMenuPrimitive.Label
      className={cn("px-2 py-1.5 text-xs font-medium text-muted-foreground", className)}
      {...props}
    />
  );
}

function DropdownMenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Separator>) {
  return (
    <DropdownMenuPrimitive.Separator
      className={cn("-mx-1 my-1 h-px bg-border", className)}
      {...props}
    />
  );
}

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
};
