"use client";

import * as React from "react";
import { TriangleAlert } from "lucide-react";
import { useFieldError, useIsFocusTarget } from "@/components/ui/form-field";
import { cn } from "@/lib/utils";

/**
 * The By hand form's one field style (STRUCTURE-add §B): every control is the same surface, a
 * muted fill with a 1px line, radius .8rem, at the full row width or an equal share of a grid
 * row. An invalid control thickens its outline in ink (never red: red is for losses).
 */
export const FIELD_SURFACE =
  "rounded-strip bg-muted shadow-[inset_0_0_0_1px_var(--line)] aria-invalid:shadow-[inset_0_0_0_2px_var(--foreground)]";

/** A one-line input or select on the field surface (44px). */
export const FIELD_INPUT = cn(FIELD_SURFACE, "px-3.5");

/** A worked-out value: no fill, only the line, so it reads as computed rather than typed. */
export const FIELD_WORKED_OUT = "bg-transparent shadow-[inset_0_0_0_1px_var(--line-strong)]";

/** The two-line picker row (depot, picked instrument, empty instrument search): 3.5rem. */
export const PICKER_ROW = cn(
  FIELD_SURFACE,
  "flex min-h-14 w-full items-center gap-3 py-1.5 pl-3.5 pr-1.5 text-left",
);

/** The quiet line under a picker ("From the scope you are looking at"). */
export const CONTEXT_LINE = "px-0.5 text-xs leading-5 text-muted-foreground";

/**
 * A labelled field of the By hand form. The message published for `id` (see
 * `publishFieldErrors`) renders under the control in ink with the alert icon, and the control
 * gets `aria-invalid` and `aria-describedby`; the first invalid field takes the focus after a
 * failed submit, as `FormField` does.
 */
export function AddField({
  id,
  label,
  optional,
  workedOut,
  hint,
  className,
  labelHidden = false,
  children,
}: {
  /** The id of the control inside `children` (the label is bound to it). */
  id: string;
  label: string;
  /** The quiet "optional" after the label. */
  optional?: string;
  /** The quiet "worked out" under the control (a value the form computed). */
  workedOut?: string;
  hint?: React.ReactNode;
  className?: string;
  /** Keep the label for assistive tech only (a control whose row says what it is). */
  labelHidden?: boolean;
  children: React.ReactNode;
}) {
  const message = useFieldError(id) ?? null;
  const isFocusTarget = useIsFocusTarget(id);
  const messageId = `${id}-error`;
  const hintId = `${id}-hint`;
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!message || !isFocusTarget) return;
    ref.current
      ?.querySelector<HTMLElement>(
        'input:not([type="hidden"]):not([disabled]):not([tabindex="-1"]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])',
      )
      ?.focus();
  }, [message, isFocusTarget]);

  const describedBy = [hint ? hintId : null, message ? messageId : null].filter(Boolean).join(" ");
  const control = withDescription(children, describedBy, Boolean(message));

  return (
    <div ref={ref} className={cn("grid min-w-0 content-start gap-1.5", className)}>
      {/* The label names the control; "optional" / "worked out" stay beside it. */}
      <span
        className={cn(
          "flex items-baseline gap-1 text-body-sm text-muted-foreground",
          labelHidden && "sr-only",
        )}
      >
        <label htmlFor={id}>{label}</label>
        {optional && <span className="text-xs opacity-85">{optional}</span>}
      </span>
      {control}
      {/* Under the field, not beside the label: a narrow column keeps its label on one line. */}
      {workedOut && <p className="px-0.5 text-xs leading-5 text-muted-foreground">{workedOut}</p>}
      {message && (
        <p
          id={messageId}
          role="alert"
          className="flex items-start gap-1.5 text-xs font-medium leading-5 text-foreground"
        >
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          {message}
        </p>
      )}
      {hint && (
        <p id={hintId} className="text-xs leading-5 text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

/** The first element child gets `aria-describedby` (hint, message) and `aria-invalid`.
 *  Always through `Children.map`, valid or not: returning the bare children in one state and
 *  mapped (re-keyed) ones in the other would remount the control, and lose its focus, the
 *  moment it turns invalid. */
function withDescription(children: React.ReactNode, describedBy: string, invalid: boolean) {
  let done = false;
  return React.Children.map(children, (child) => {
    if (done || !React.isValidElement(child)) return child;
    done = true;
    if (!describedBy && !invalid) return child;
    const props = child.props as { "aria-describedby"?: string };
    return React.cloneElement(child as React.ReactElement<Record<string, unknown>>, {
      ...(invalid ? { "aria-invalid": true } : {}),
      ...(describedBy
        ? {
            "aria-describedby": [props["aria-describedby"], describedBy].filter(Boolean).join(" "),
          }
        : {}),
    });
  });
}
