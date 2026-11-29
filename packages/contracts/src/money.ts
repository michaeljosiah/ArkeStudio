/**
 * The money type (SPEC-008 §2.6, R-14, D3): integer micro-dollars everywhere, formatting once,
 * at the edge. There is deliberately no float anywhere in the arithmetic.
 */

/** Exact integer sum — the scene-estimate pattern floats accumulate error on. */
export function sumMicroUsd(values: Iterable<number>): number {
  let total = 0;
  for (const v of values) {
    if (!Number.isInteger(v)) throw new Error(`non-integer micro-dollar amount: ${v}`);
    total += v;
  }
  return total;
}

/**
 * The single formatting point (R-14). Rounds exactly once, here: to cents for amounts at or
 * above a cent, to the leading significant figure below it so sub-cent prices don't read $0.00.
 */
export function formatMicroUsd(micro: number): string {
  const sign = micro < 0 ? "-" : "";
  const abs = Math.abs(micro);
  if (abs === 0) return "$0.00";
  if (abs >= 10_000) {
    // ≥ 1¢ → dollars with two decimals, rounded half-up at the cent.
    const cents = Math.round(abs / 10_000);
    const dollars = Math.floor(cents / 100);
    const rem = cents % 100;
    return `${sign}$${dollars.toLocaleString("en-US")}.${String(rem).padStart(2, "0")}`;
  }
  // Sub-cent → four decimal places, trimmed of trailing zeros past two.
  const tenThousandths = Math.round(abs / 100);
  const text = (tenThousandths / 10_000).toFixed(4).replace(/0+$/, "").replace(/\.$/, ".00");
  return `${sign}$${text}`;
}

/**
 * What one Higgsfield credit is taken to cost, in micro-dollars (issue 3348). Higgsfield bills in
 * credits and its CLI reports nothing in money. Its own pricing page put its Plus plan at $49 for
 * 1,000 credits ($0.049 each) on 2026-11-29, and other plans and regions land between about $0.04
 * and $0.05, so an estimate takes $0.05: a figure that can come in under is honest where one that
 * can come in over is not. The credits themselves are Higgsfield's quote, checked before each job.
 */
export const HIGGSFIELD_MICRO_USD_PER_CREDIT = 50_000;

/**
 * A price in the provider's own currency where it bills in one, for showing beside the dollars:
 * a Higgsfield account holder reads their balance in credits, and "$0.90" alone does not say
 * whether a board fits in what is left. Null for a provider that bills in money.
 */
export function providerCreditsLabel(provider: string, micro: number): string | null {
  if (provider !== "higgsfield") return null;
  const credits = Math.round((micro / HIGGSFIELD_MICRO_USD_PER_CREDIT) * 100) / 100;
  return `${credits} credit${credits === 1 ? "" : "s"}`;
}
