"use client";

import Link from "next/link";
import { ChevronDown, LogIn, LogOut, Menu, NotebookPen } from "lucide-react";

import type { WatchPageData } from "@/lib/watch/types";
import { cn } from "@/lib/utils";

import { ExternalLink } from "./external-link";
import { initials } from "./format";
import { WatchMenu, watchMenuItemClass } from "./menu";

const navLinkClass =
  "inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none";

export function WatchHeader({
  data,
  inApp,
  onSignIn,
  onSignOut,
}: {
  data: WatchPageData;
  inApp: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}) {
  const { church, links, member, basePath } = data;
  const notesHref = `${basePath}/notes`;
  const memberName = member?.displayName?.trim() || member?.email || "Your account";

  return (
    <header className="flex min-w-0 items-center justify-between gap-3 border-b border-border bg-card px-3 sm:px-5">
      <div className="flex min-w-0 items-center gap-3">
        {church.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={church.logoUrl}
            alt=""
            className="size-8 shrink-0 rounded-lg object-contain lg:size-9"
          />
        ) : (
          <span
            aria-hidden
            className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[var(--watch-accent)] font-heading text-sm font-bold text-[var(--watch-accent-fg)] lg:size-9"
          >
            {church.name.slice(0, 1).toUpperCase()}
          </span>
        )}
        <span className="truncate font-heading text-base font-semibold tracking-tight lg:text-lg">
          {church.name}
        </span>
      </div>

      {/* Wide screens: the links inline. */}
      <nav aria-label="Church" className="hidden items-center gap-1 lg:flex">
        {links.newHereHref ? (
          <ExternalLink href={links.newHereHref} inApp={inApp} className={navLinkClass}>
            New here?
          </ExternalLink>
        ) : null}
        {links.websiteHref ? (
          <ExternalLink href={links.websiteHref} inApp={inApp} className={navLinkClass}>
            Website
          </ExternalLink>
        ) : null}
        <Link href={links.pastMessagesHref} className={navLinkClass}>
          Past messages
        </Link>
        <span aria-hidden className="mx-2 h-6 w-px bg-border" />
        {member ? (
          <WatchMenu
            label={`Account: ${memberName}`}
            triggerClassName="inline-flex min-h-11 items-center gap-2 rounded-full py-1 pl-1 pr-3 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            trigger={
              <>
                <span
                  aria-hidden
                  className="flex size-8 items-center justify-center rounded-full bg-[var(--watch-accent)] text-xs font-bold text-[var(--watch-accent-fg)]"
                >
                  {initials(member.displayName, member.email)}
                </span>
                <span className="max-w-[140px] truncate">{member.displayName?.trim() || "Account"}</span>
                <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
              </>
            }
          >
            {(close) => (
              <>
                {member.email ? (
                  <p className="truncate px-3 pb-1.5 pt-2 text-xs text-muted-foreground">{member.email}</p>
                ) : null}
                <Link href={notesHref} role="menuitem" className={watchMenuItemClass} onClick={close}>
                  <NotebookPen className="size-4 text-muted-foreground" aria-hidden />
                  My notes
                </Link>
                <button
                  type="button"
                  role="menuitem"
                  className={watchMenuItemClass}
                  onClick={() => {
                    close();
                    onSignOut();
                  }}
                >
                  <LogOut className="size-4 text-muted-foreground" aria-hidden />
                  Log out
                </button>
              </>
            )}
          </WatchMenu>
        ) : (
          <button
            type="button"
            onClick={onSignIn}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-4 text-sm font-semibold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
          >
            <LogIn className="size-4" aria-hidden />
            Log in
          </button>
        )}
      </nav>

      {/* Narrow screens: one menu. */}
      <div className="flex items-center lg:hidden">
        <WatchMenu
          label="Menu"
          triggerClassName={cn(
            "inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          )}
          trigger={
            <>
              {member ? (
                <span
                  aria-hidden
                  className="flex size-7 items-center justify-center rounded-full bg-[var(--watch-accent)] text-[11px] font-bold text-[var(--watch-accent-fg)]"
                >
                  {initials(member.displayName, member.email)}
                </span>
              ) : null}
              <Menu className="size-5" aria-hidden />
              <span>Menu</span>
            </>
          }
        >
          {(close) => (
            <>
              {links.newHereHref ? (
                <ExternalLink
                  href={links.newHereHref}
                  inApp={inApp}
                  role="menuitem"
                  className={watchMenuItemClass}
                  onClick={close}
                >
                  New here?
                </ExternalLink>
              ) : null}
              {links.websiteHref ? (
                <ExternalLink
                  href={links.websiteHref}
                  inApp={inApp}
                  role="menuitem"
                  className={watchMenuItemClass}
                  onClick={close}
                >
                  Website
                </ExternalLink>
              ) : null}
              <Link href={links.pastMessagesHref} role="menuitem" className={watchMenuItemClass} onClick={close}>
                Past messages
              </Link>
              <div role="separator" className="my-1 h-px bg-border" />
              {member ? (
                <>
                  <Link href={notesHref} role="menuitem" className={watchMenuItemClass} onClick={close}>
                    My notes
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    className={watchMenuItemClass}
                    onClick={() => {
                      close();
                      onSignOut();
                    }}
                  >
                    Log out
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  className={watchMenuItemClass}
                  onClick={() => {
                    close();
                    onSignIn();
                  }}
                >
                  Log in
                </button>
              )}
            </>
          )}
        </WatchMenu>
      </div>
    </header>
  );
}
