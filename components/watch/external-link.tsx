"use client";

import { forwardRef } from "react";

import { postToApp } from "@/lib/watch/app-bridge";

/**
 * A link that leaves the watch page. In the FaithForm app it asks the app to
 * open the address in the system browser; elsewhere it opens a new tab.
 */
export const ExternalLink = forwardRef<
  HTMLAnchorElement,
  React.ComponentProps<"a"> & { href: string; inApp: boolean }
>(function ExternalLink({ href, inApp, onClick, children, ...props }, ref) {
  return (
    <a
      ref={ref}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || !inApp) return;
        const absolute = new URL(href, window.location.href).toString();
        if (postToApp({ type: "openExternal", url: absolute })) event.preventDefault();
      }}
      {...props}
    >
      {children}
    </a>
  );
});
