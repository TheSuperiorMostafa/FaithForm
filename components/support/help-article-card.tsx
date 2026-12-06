import Link from "next/link";
import { ArrowRight } from "lucide-react";

import type { HelpArticle } from "@/app/dashboard/support/help-content";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

/**
 * One answer: the question, the answer, and where to go next (the feature it
 * is about, or a message to us when there is nowhere better).
 */
export function HelpArticleCard({
  article,
  sectionLabel,
  messageHref = "#message",
}: {
  article: HelpArticle;
  /** Shown above the question in search results, where sections are mixed. */
  sectionLabel?: string;
  /** Where "Send us a message" goes: the form on this page, or on main Help. */
  messageHref?: string;
}) {
  const href = article.href && article.linkLabel ? article.href : messageHref;
  const label = article.href && article.linkLabel ? article.linkLabel : "Send us a message";
  return (
    <Card>
      <CardContent className="flex h-full flex-col gap-3 p-6">
        {sectionLabel && (
          <p className="text-sm font-semibold text-muted-foreground">{sectionLabel}</p>
        )}
        <h3 className="font-heading text-lg font-bold text-foreground">{article.question}</h3>
        <p className="flex-1 text-[15px] leading-relaxed text-muted-foreground">{article.answer}</p>
        <Link
          href={href}
          className={buttonVariants({ variant: "outline", className: "self-start whitespace-normal text-left" })}
        >
          {label}
          <ArrowRight aria-hidden />
        </Link>
      </CardContent>
    </Card>
  );
}
