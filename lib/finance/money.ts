/**
 * Money in Finance is always integer cents. These are the only conversions
 * between cents and what a treasurer types or reads.
 */

const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const USD_WHOLE = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

/** $1,234.56 — negatives as ($1,234.56), the way statements show them. */
export function formatCents(cents: number, options: { whole?: boolean; parens?: boolean } = {}): string {
  const formatter = options.whole ? USD_WHOLE : USD;
  const text = formatter.format(Math.abs(cents) / 100);
  if (cents < 0) return options.parens === false ? `-${text}` : `(${text})`;
  return text;
}

/** "+$1,200" / "−$300" for differences. */
export function formatSignedCents(cents: number, options: { whole?: boolean } = {}): string {
  const text = formatCents(Math.abs(cents), options);
  if (cents > 0) return `+${text}`;
  if (cents < 0) return `−${text}`;
  return text;
}

/**
 * Reads "1,234.5", "$12", "12.345" (rejected), "-3" (rejected unless allowed).
 * Returns null for anything that is not a plain amount, so a typo never
 * becomes a number.
 */
export function parseDollarsToCents(input: string, options: { allowNegative?: boolean; allowZero?: boolean } = {}): number | null {
  const cleaned = input.replace(/[\s$,]/g, "");
  if (!cleaned) return null;
  const match = /^(-)?(\d{0,12})(?:\.(\d{0,2}))?$/.exec(cleaned);
  if (!match || (!match[2] && !match[3])) return null;
  const negative = Boolean(match[1]);
  if (negative && !options.allowNegative) return null;
  const whole = Number(match[2] || "0");
  const fraction = Number((match[3] ?? "").padEnd(2, "0") || "0");
  const cents = whole * 100 + fraction;
  if (!Number.isSafeInteger(cents)) return null;
  if (cents === 0 && !options.allowZero) return null;
  return negative ? -cents : cents;
}

/** 1234.5 dollars-as-text for an input's initial value. */
export function centsToInputValue(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const text = `${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
  return negative ? `-${text}` : text;
}

/** Percent change of actual against a baseline, or null when there is no baseline. */
export function percentOf(part: number, whole: number): number | null {
  if (!whole) return null;
  return (part / whole) * 100;
}

export function formatPercent(value: number | null, options: { signed?: boolean } = {}): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value);
  if (options.signed && rounded > 0) return `+${rounded}%`;
  if (options.signed && rounded < 0) return `−${Math.abs(rounded)}%`;
  return `${rounded}%`;
}

/**
 * Splits `total` cents into parts proportional to `weights`, exactly: the
 * parts always sum to `total` (largest-remainder rounding).
 */
export function allocateCents(total: number, weights: number[]): number[] {
  if (!weights.length) return [];
  const sum = weights.reduce((a, b) => a + Math.max(0, b), 0);
  if (sum <= 0) {
    const even = weights.map(() => 1);
    return allocateCents(total, even);
  }
  const raw = weights.map((w) => (Math.max(0, w) / sum) * total);
  const floors = raw.map((r) => Math.floor(r));
  let remainder = total - floors.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (remainder <= 0) break;
    floors[i] += 1;
    remainder -= 1;
  }
  return floors;
}
