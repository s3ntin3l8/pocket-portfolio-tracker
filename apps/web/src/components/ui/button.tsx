import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

// Pill controls (DESIGN.md Buttons): every size is at least the 44px `--hit` height, on desktop
// too; labels are the uppercase, letter-spaced label style; focus is a 2px ink outline at a 2px
// offset. Outlines are inset rings (`line-strong`), never borders that change the size.
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

const buttonVariants = cva(
  // active: + touch-manipulation give touch a press cue (no :hover on touch) and drop the
  // legacy tap delay / double-tap-zoom.
  `inline-flex cursor-pointer touch-manipulation items-center justify-center gap-2 whitespace-nowrap rounded-pill text-body-sm font-semibold uppercase tracking-label transition-colors active:scale-[.98] ${FOCUS} disabled:pointer-events-none disabled:opacity-50 disabled:active:scale-100 [&_svg]:size-4 [&_svg]:shrink-0`,
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:bg-primary-deep dark:hover:bg-primary/90",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        outline:
          "bg-transparent shadow-[inset_0_0_0_1px_var(--line-strong)] hover:bg-accent hover:text-accent-foreground",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        destructive: "bg-destructive-fill text-destructive-foreground hover:bg-destructive-fill/95",
        // Inline text, not a control: sentence case, ink, underlined at rest (ink alone does
        // not mark a link once there is no accent colour).
        link: "normal-case tracking-normal text-sm font-medium text-primary underline underline-offset-4 hover:decoration-2",
      },
      size: {
        default: "min-h-hit px-[1.1rem] py-2",
        sm: "min-h-hit px-3.5",
        lg: "min-h-hit px-6",
        // Square and round: the add button, header/toolbar affordances.
        icon: "size-hit",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps
  extends React.ComponentProps<"button">, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return <Comp className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export { Button, buttonVariants };
