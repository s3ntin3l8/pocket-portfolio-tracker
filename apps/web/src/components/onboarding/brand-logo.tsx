import { cn } from "@/lib/utils";
import { Icon, ICONS } from "./icon";

/** The Pocket mark + wordmark used on the brand panel, the mobile intro and the mobile
 *  header. The mark is ink with the glyph in the ground colour (no brand accent). On the
 *  always-dark brand surfaces (`tone="dark"`) that is the fixed light ink; on a themed surface
 *  (`tone="theme"`, the mobile header) it follows the theme's ink. Wordmark colour is
 *  inherited, so callers set it (white on the dark brand surfaces, foreground elsewhere). */
export function BrandLogo({
  size = "lg",
  tone = "dark",
  className,
}: {
  size?: "sm" | "lg";
  tone?: "dark" | "theme";
  className?: string;
}) {
  const large = size === "lg";
  return (
    <div className={cn("flex items-center", large ? "gap-3" : "gap-2", className)}>
      <span
        className={cn(
          "flex items-center justify-center",
          tone === "dark" ? "bg-mint text-mint-foreground" : "bg-primary text-primary-foreground",
          large ? "size-10 rounded-lg" : "size-8 rounded-sm",
        )}
      >
        <Icon d={ICONS.wallet} size={large ? 22 : 17} />
      </span>
      <span className={cn("font-medium", large ? "text-xl" : "text-base")}>Pocket</span>
    </div>
  );
}
