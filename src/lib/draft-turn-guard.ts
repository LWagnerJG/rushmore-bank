import { RULES } from "@/shared/rules";

/**
 * After a draft seat becomes current, briefly treat Lock-in taps as stash.
 * Server stamps `draftTurnStartedAt`; clients use the same window so a late
 * finger that meant “Stash it” cannot race into lock_in.
 */
export function draftEntryGuardActive(
  turnStartedAt: number | null | undefined,
  now: number,
  guardMs: number = RULES.draftTurnEntryGuardMs,
): boolean {
  if (turnStartedAt == null || !Number.isFinite(turnStartedAt)) return false;
  if (guardMs <= 0) return false;
  return now - turnStartedAt < guardMs;
}

/** Remaining ms in the entry guard (0 when open). */
export function draftEntryGuardRemainingMs(
  turnStartedAt: number | null | undefined,
  now: number,
  guardMs: number = RULES.draftTurnEntryGuardMs,
): number {
  if (!draftEntryGuardActive(turnStartedAt, now, guardMs)) return 0;
  return Math.max(0, turnStartedAt! + guardMs - now);
}
