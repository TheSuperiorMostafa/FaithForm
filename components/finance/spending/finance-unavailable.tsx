import Link from "next/link";
import { Landmark, Lock } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

/** Shown in place of a Spending page before setup, or to someone without Finance access. */
export function FinanceUnavailable({ reason }: { reason: "setup" | "access" }) {
  if (reason === "access") {
    return (
      <EmptyState
        icon={Lock}
        title="You don't have access to Finance"
        description="Ask your church admin to give you access to Finance."
      />
    );
  }
  return (
    <EmptyState
      icon={Landmark}
      title="Set up Finance first"
      description="Setup takes about 15 minutes. Then you can record expenses and keep track of bills here."
      action={
        <Link href="/dashboard/finance" className={buttonVariants({ size: "lg" })}>
          Go to Finance setup
        </Link>
      }
    />
  );
}
