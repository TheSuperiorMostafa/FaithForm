"use client";

import type { WatchAppBridgeMessage } from "@/lib/watch/types";

/**
 * Talks to the FaithForm app around the watch page's web view.
 *
 * iOS registers a WKScriptMessageHandler named `faithformWatch`; Android adds
 * a web message listener named `FaithFormWatch` (only in frames on FaithForm's
 * origin) whose `postMessage` takes a JSON string. Both apps act only on
 * messages from FaithForm's own top-level page.
 * Returns false in an ordinary browser, so callers fall back to the web.
 */
type BridgeWindow = Window & {
  webkit?: { messageHandlers?: { faithformWatch?: { postMessage: (message: unknown) => void } } };
  FaithFormWatch?: { postMessage: (message: string) => void };
};

export function isInFaithFormApp(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as BridgeWindow;
  return Boolean(w.webkit?.messageHandlers?.faithformWatch || w.FaithFormWatch);
}

export function postToApp(message: WatchAppBridgeMessage): boolean {
  if (typeof window === "undefined") return false;
  const w = window as BridgeWindow;
  try {
    if (w.webkit?.messageHandlers?.faithformWatch) {
      w.webkit.messageHandlers.faithformWatch.postMessage(message);
      return true;
    }
    if (w.FaithFormWatch?.postMessage) {
      w.FaithFormWatch.postMessage(JSON.stringify(message));
      return true;
    }
  } catch {
    // A bridge that throws is treated as absent.
  }
  return false;
}
