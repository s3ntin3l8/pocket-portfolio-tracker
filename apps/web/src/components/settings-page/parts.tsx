import { cn } from "@/lib/utils";
import { HintButton } from "@/components/settings-page/hint-button";

/**
 * The building blocks of the Settings page (round 5h). One section is one box from 760px (the
 * Investing lead filled, the others the quiet hairline box); on phones the section is a sub-page
 * of its own, so its box dissolves and each group inside becomes a filled box (the first one the
 * lead, with a sentence-case title).
 */
export function SectionBox({
  title,
  lead = false,
  className,
  children,
}: {
  title: string;
  lead?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "grid min-w-0 gap-3 tab:gap-4 tab:rounded-box tab:p-[1.125rem]",
        lead ? "tab:bg-card tab:text-card-foreground" : "tab:shadow-[inset_0_0_0_1px_var(--line)]",
        className,
      )}
    >
      {/* Phones name the section in the page header (h1); the h2 stays for the outline. */}
      <h2
        className={cn(
          "max-tab:sr-only",
          lead
            ? "text-heading font-medium"
            : "text-body-sm font-semibold uppercase tracking-label text-muted-foreground",
        )}
      >
        {title}
      </h2>
      {children}
    </div>
  );
}

/** Groups side by side from 1200px (`cols`), stacked below. */
export function GroupGrid({
  cols = false,
  className,
  children,
}: {
  cols?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "grid min-w-0 gap-3 tab:gap-x-8 tab:gap-y-5",
        cols && "desk:grid-cols-2",
        className,
      )}
    >
      {children}
    </div>
  );
}

/**
 * One group of settings. From 760px a plain heading row (base size, medium weight) with an
 * optional action at its right edge; on phones a filled box, `lead` titled in sentence case and
 * the others in the small uppercase label style.
 */
export function SettingsGroup({
  title,
  lead = false,
  action,
  wrapAction = false,
  className,
  children,
}: {
  title: string;
  lead?: boolean;
  action?: React.ReactNode;
  /** Let the action wrap under the heading on phones (a checkbox plus a button). */
  wrapAction?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "grid min-w-0 content-start gap-1 max-tab:rounded-box max-tab:bg-card max-tab:p-3.5 max-tab:text-card-foreground",
        className,
      )}
    >
      <div
        className={cn(
          "flex min-h-hit min-w-0 items-center justify-between gap-x-3 gap-y-2",
          wrapAction && "max-tab:flex-wrap",
        )}
      >
        <h3
          className={cn(
            "min-w-0 tab:text-body tab:font-medium tab:normal-case tab:tracking-normal tab:text-foreground",
            lead
              ? "text-heading font-medium"
              : "text-body-sm font-semibold uppercase tracking-label text-muted-foreground",
            wrapAction && "max-tab:basis-full",
          )}
        >
          {title}
        </h3>
        {action}
      </div>
      {children}
    </div>
  );
}

/** Rows divided by the box's 1px line. */
export function Rows({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("grid min-w-0 divide-y divide-line", className)}>{children}</div>;
}

/**
 * One setting: the label left, the control at the right edge. `stack`: on phones the control
 * goes under the label at full width (segmented choices). Hints show on phones only; from
 * 760px the side column's About box explains the section. A one-line hint is `hint` (under the
 * label); a longer one is `longHint` (behind a "?" beside the label). A row has one or neither.
 */
export function SettingRow({
  label,
  labelId,
  htmlFor,
  hint,
  longHint,
  hintAlways = false,
  stack = false,
  className,
  children,
}: {
  label: string;
  labelId?: string;
  /** The control's id when it is a native field (a `label` element names it). */
  htmlFor?: string;
  /** Show the hint from 760px too (a state the side column cannot explain, e.g. unsupported). */
  hintAlways?: boolean;
  stack?: boolean;
  className?: string;
  children: React.ReactNode;
} & ({ hint?: React.ReactNode; longHint?: never } | { hint?: never; longHint?: string })) {
  const Label = htmlFor ? "label" : "span";
  const name = (
    <Label id={labelId} htmlFor={htmlFor} className="block text-body font-medium">
      {label}
    </Label>
  );
  return (
    <div
      className={cn(
        "flex min-h-hit min-w-0 justify-between gap-x-4 gap-y-2 py-2.5",
        stack ? "flex-col tab:flex-row tab:items-center" : "items-center",
        className,
      )}
    >
      <div className="min-w-0">
        {longHint ? (
          <div className="flex min-w-0 items-center">
            {name}
            <HintButton setting={label} hint={longHint} />
          </div>
        ) : (
          name
        )}
        {hint && (
          <p className={cn("text-body-sm text-muted-foreground", !hintAlways && "tab:hidden")}>
            {hint}
          </p>
        )}
      </div>
      <div className={cn("flex min-w-0 items-center gap-2", stack ? "max-tab:w-full" : "shrink-0")}>
        {children}
      </div>
    </div>
  );
}

/** A side-column box: the quiet secondary style, never taller than it needs to be. */
export function SideBox({
  title,
  className,
  children,
}: {
  title?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "grid min-w-0 content-start gap-2 rounded-box p-3.5 text-card-foreground shadow-[inset_0_0_0_1px_var(--line)] tab:p-[1.125rem]",
        className,
      )}
    >
      {title && (
        <h2 className="text-body-sm font-semibold uppercase tracking-label text-muted-foreground">
          {title}
        </h2>
      )}
      {children}
    </div>
  );
}
