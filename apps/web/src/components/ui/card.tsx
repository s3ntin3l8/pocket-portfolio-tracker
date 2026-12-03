import * as React from "react";
import { cn } from "@/lib/utils";

/** A box (DESIGN.md "Boxes"): surface background, box radius, flat — no border, no shadow. */
function Card({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("rounded-box bg-card text-card-foreground", className)} {...props} />;
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-1.5 p-5", className)} {...props} />;
}

function CardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("text-body font-semibold leading-none", className)} {...props} />;
}

/** Small muted label above a figure or section — the one label style for stat/rail cards. */
function CardLabel({ className, ...props }: React.ComponentProps<"p">) {
  return <p className={cn("text-xs font-medium text-muted-foreground", className)} {...props} />;
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("text-sm text-muted-foreground", className)} {...props} />;
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("p-5 pt-0", className)} {...props} />;
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex items-center p-5 pt-0", className)} {...props} />;
}

export { Card, CardHeader, CardTitle, CardLabel, CardDescription, CardContent, CardFooter };
