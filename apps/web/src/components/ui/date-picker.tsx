"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import { Calendar, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

type DatePickerProps = Omit<
  React.ComponentProps<"input">,
  "type" | "value" | "onChange" | "aria-label"
> & {
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  /** Field label, announced as the button's accessible name prefix (e.g. "Ex-date, Feb 3, 2026"). */
  label?: string;
  /** What the button shows instead of the formatted date (e.g. "Today · Dec 10, 2026"). The
   *  accessible name follows it, so name and visible text always match. */
  display?: string;
};

/**
 * App-styled date picker. Renders a button trigger that opens the OS's native
 * <input type="date"> picker via showPicker() (Chrome/Edge/Safari 16+), falling
 * back to focus() for older browsers. The hidden input is the real form field,
 * so existing getByLabelText + fireEvent.change tests keep working unchanged.
 */
export const DatePicker = React.forwardRef<HTMLInputElement, DatePickerProps>(function DatePicker(
  {
    value,
    onChange,
    className,
    id,
    disabled,
    label,
    display,
    // The description belongs to the control the user actually reaches — the button. The
    // hidden input behind it is out of the tab order, so a message that points only
    // there is never announced. `aria-invalid` stays on the input: it is the real form
    // field, and the attribute is not supported on a button.
    "aria-invalid": ariaInvalid,
    "aria-describedby": ariaDescribedBy,
    ...rest
  },
  ref,
) {
  const t = useTranslations("Common");
  const locale = useLocale();
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const setRefs = React.useCallback(
    (node: HTMLInputElement | null) => {
      inputRef.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );

  const formatted = React.useMemo(() => {
    if (!value) return null;
    const d = new Date(`${value}T00:00:00`);
    if (Number.isNaN(d.getTime())) return null;
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(d);
  }, [value, locale]);

  const open = React.useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    if (typeof el.showPicker === "function") {
      el.showPicker();
    } else {
      el.focus();
    }
  }, []);

  // The button is the sole tabbable element; its accessible name carries the
  // field label (when provided) followed by the current value or placeholder,
  // so screen-reader users hear the field name — not just the date.
  // The visible text is always part of the name (WCAG 2.5.3): "Ex-date, Pick a date" when empty.
  // `display` (e.g. "Today · Oct 15, 2026") replaces the formatted date, never the placeholder.
  const shown = (formatted && display) || formatted || t("pickDate");
  const buttonAriaLabel = label ? `${label}, ${shown}` : shown;

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={buttonAriaLabel}
        aria-describedby={ariaDescribedBy}
        disabled={disabled}
        onClick={open}
        className={cn(
          // text-base (16px) on mobile avoids iOS/Android zoom-on-focus; text-sm from sm: up.
          "flex w-full items-center justify-between gap-2 rounded-pill border border-transparent bg-card px-4 min-h-hit text-base font-medium shadow-[inset_0_0_0_1px_var(--line-strong)] aria-invalid:shadow-[inset_0_0_0_2px_var(--destructive)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm",
          !formatted && "text-text-2",
          className,
        )}
      >
        <span className="flex min-w-0 items-center gap-2 truncate">
          <Calendar className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="truncate">{shown}</span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {/* Real form field, intentionally out of the tab order but kept in the
            a11y tree so a caller's <label htmlFor=id> (or implicit label
            association) still announces the field name if this input is
            focused programmatically (e.g. via the showPicker fallback). */}
      <input
        ref={setRefs}
        id={id}
        type="date"
        value={value}
        onChange={onChange}
        disabled={disabled}
        tabIndex={-1}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-base pointer-events-auto [@media(pointer:fine)]:sr-only [@media(pointer:fine)]:pointer-events-none"
        {...rest}
      />
    </div>
  );
});
