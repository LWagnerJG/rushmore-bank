/**
 * Who opens the dice table this topic.
 *
 * Seat order is shuffled once at game start (fair join/host bias). Each topic
 * rotates the first roller via `starterOffset` (same offset as draft starter)
 * so round 1 → seat 0, round 2 → seat 1, … cycling through the room.
 * Empty-pot seats are skipped; walk forward until a dice-active id is found.
 */
export function diceStarterSeatIndex(
  seatOrder: readonly string[],
  diceActiveIds: readonly string[],
  starterOffset: number,
): number {
  const n = seatOrder.length;
  if (n === 0) return 0;
  const active = new Set(diceActiveIds);
  const start = ((starterOffset % n) + n) % n;
  for (let i = 0; i < n; i++) {
    const idx = (start + i) % n;
    const id = seatOrder[idx];
    if (id && active.has(id)) return idx;
  }
  return start;
}
