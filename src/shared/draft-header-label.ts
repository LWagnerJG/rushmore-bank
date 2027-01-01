/**
 * Draft board column header label.
 * At 7+ seats, keep a short, consistent readable form instead of FitName
 * shrinking long nicknames into tiny ellipsized fragments.
 *
 * Empirically ~6 chars still overflow a 7-wide phone column at readable
 * type, so we use 4 (7–9 seats) / 3 (10 seats). Local seat stays "You".
 */
export function draftHeaderLabel(
  name: string,
  opts: { mine: boolean; seatCount: number; maxChars?: number },
): string {
  if (opts.mine) return "You";
  const n = name.trim();
  if (!n) return "";
  const seats = Math.max(1, Math.floor(opts.seatCount));
  const max =
    opts.maxChars ??
    (seats >= 10 ? 3 : seats >= 7 ? 4 : Number.POSITIVE_INFINITY);
  if (!Number.isFinite(max) || n.length <= max) return n;
  return n.slice(0, max);
}
