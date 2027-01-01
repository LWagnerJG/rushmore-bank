/**
 * Player name in the left column of the row-per-player draft board.
 * Local seat stays "You". At high seat counts, shorten so the name
 * column stays readable beside the avatar.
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
    (seats >= 10 ? 6 : seats >= 8 ? 8 : Number.POSITIVE_INFINITY);
  if (!Number.isFinite(max) || n.length <= max) return n;
  return n.slice(0, max);
}

/** Short pick-slot / category header labels: 1…N */
export function draftCategoryLabel(passIndex: number): string {
  return String(Math.max(0, Math.floor(passIndex)) + 1);
}
