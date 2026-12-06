import { cn } from "@/lib/utils";

/** Heading for one settings panel: quieter than the page's "Finance settings". */
export function PanelHeader({
  title,
  description,
  action,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="min-w-0 space-y-1">
        <h3 className="font-heading text-lg font-bold text-foreground">{title}</h3>
        {description && <p className="max-w-2xl text-[15px] text-muted-foreground">{description}</p>}
      </div>
      {action && <div className="flex shrink-0 flex-wrap gap-3">{action}</div>}
    </div>
  );
}

/** A small heading above a group of rows ("Turned off", "Expenses"). */
export function GroupLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <h4 className={cn("px-1 text-[15px] font-semibold text-muted-foreground", className)}>{children}</h4>;
}
