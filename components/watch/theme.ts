import type { CSSProperties } from "react";

import { readableColorText } from "@/lib/branding/color-contrast";
import { isValidHexColor } from "@/lib/giving/branding";

const FALLBACK_ACCENT = "#002D5F";

/**
 * The church's own colour as the watch page's accent, with a readable text
 * colour to sit on it. Falls back to FaithForm navy.
 */
export function watchThemeStyle(church: {
  primaryColor: string | null;
  accentColor: string | null;
}): CSSProperties {
  const accent = isValidHexColor(church.primaryColor) ? church.primaryColor : FALLBACK_ACCENT;
  return {
    "--watch-accent": accent,
    "--watch-accent-fg": readableColorText(accent),
  } as CSSProperties;
}
