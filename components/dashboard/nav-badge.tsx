import { formatNavBadge } from "@/lib/dashboard/nav-badges";
import { cn } from "@/lib/utils";

/**
 * The red count on a nav row: how many things are waiting there. Same look as
 * the counts on section tabs (`SectionLinkTabs`). Decorative: the row's own
 * accessible name carries the count ("Groups, 2 waiting").
 *
 * `corner` pins it to the top-right of the row's icon, for the collapsed rail
 * and the phone bar, where there is no room beside the label.
 */
export function NavBadge({
  count,
  corner = false,
  className,
}: {
  count: number;
  corner?: boolean;
  className?: string;
}) {
  if (count <= 0) return null;
  return (
    <span
      aria-hidden
      data-nav-badge={count}
      className={cn(
        "inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-xs font-bold leading-5 text-white",
        corner && "pointer-events-none absolute -right-1.5 -top-1.5 ring-2 ring-sidebar",
        className,
      )}
    >
      {formatNavBadge(count)}
    </span>
  );
}
