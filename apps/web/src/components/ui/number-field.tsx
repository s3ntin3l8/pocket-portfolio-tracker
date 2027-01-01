"use client";

import { useId, useLayoutEffect, useRef } from "react";
import { useLocale } from "next-intl";
import { Input } from "@/components/ui/input";
import {
  caretForDigits,
  digitsBefore,
  formatGrouped,
  localeSeparators,
  sanitizeNumericInput,
} from "@/lib/number-format";

interface NumberFieldProps extends Omit<
  React.ComponentProps<typeof Input>,
  "value" | "onChange" | "type"
> {
  /** Raw, comma-free value (what's stored in form state / submitted). */
  value: string;
  /** The second argument reports a minus even when sanitization drops it. */
  onValueChange: (raw: string, hadMinus: boolean) => void;
}

/** `Input` with live thousands-grouping (quantity/price/fees/tax) — see `number-format.ts`.
 *  Preserves caret position across reformatting so typing into the middle of a long number
 *  doesn't jump the cursor to the end. */
export function NumberField({ value, onValueChange, ...props }: NumberFieldProps) {
  const locale = useLocale();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pendingCaret = useRef<number | null>(null);
  const fallbackId = useId();
  const controlId = props.id ?? fallbackId;

  useLayoutEffect(() => {
    if (pendingCaret.current != null && inputRef.current) {
      inputRef.current.setSelectionRange(pendingCaret.current, pendingCaret.current);
      pendingCaret.current = null;
    }
  });

  return (
    <Input
      {...props}
      ref={inputRef}
      id={controlId}
      inputMode="decimal"
      value={formatGrouped(value, locale)}
      onChange={(e) => {
        const el = e.target;
        const caret = el.selectionStart ?? el.value.length;
        const beforeCaret = el.value.slice(0, caret);
        const raw = sanitizeNumericInput(el.value, locale);
        const formatted = formatGrouped(raw, locale);
        const { decimal } = localeSeparators(locale);
        const afterFirstDecimal =
          beforeCaret.endsWith(decimal) && beforeCaret.indexOf(decimal) === caret - decimal.length;
        // The digit anchor alone puts the caret before a newly typed decimal separator.
        const formattedDecimal = formatted.indexOf(decimal);
        pendingCaret.current =
          formattedDecimal !== -1 && afterFirstDecimal
            ? formattedDecimal + decimal.length
            : caretForDigits(formatted, digitsBefore(el.value, caret));
        onValueChange(raw, el.value.includes("-"));
      }}
    />
  );
}
