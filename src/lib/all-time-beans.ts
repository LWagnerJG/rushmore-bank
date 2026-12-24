/**
 * Weighted All-Time Beans from finishing place.
 * 1st → points/1, 2nd → points/2, 3rd → points/3, nth → points/n.
 * Competition ranks (ties share a place) are fair: tied for 2nd both get /2.
 */

/** Beans earned for one finished game — one decimal place. */
export function weightedBeansForPlace(points: number, rank: number): number {
  const score = Math.max(0, Number(points) || 0);
  const place = Math.max(1, Math.floor(Number(rank) || 1));
  return Math.round((score / place) * 10) / 10;
}

/** Format for Settings — one decimal when needed. */
export function formatAllTimeBeans(beans: number): string {
  const n = Math.max(0, Number(beans) || 0);
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}
