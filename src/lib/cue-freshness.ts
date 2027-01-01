/**
 * Skip SFX/haptics for snapshots that were already in the past when this
 * client joined or remounted (reconnect / late join). Live events stay fresh.
 */

/** Rolls older than this when first observed are treated as historical. */
export const CUE_STALE_MS = 2500;

export function isCueFresh(
  startedAt: number,
  now = Date.now(),
  maxAgeMs = CUE_STALE_MS,
): boolean {
  if (!Number.isFinite(startedAt) || startedAt <= 0) return false;
  return now - startedAt <= maxAgeMs;
}

/**
 * On first paint of a rollId: if already revealed (or past settle), the cue
 * is historical — mark seen, do not play. Mid-tumble rolls stay live.
 */
export function shouldPlayRollCue(opts: {
  rollId: string | null | undefined;
  animStartedAt: number | null | undefined;
  animSettleAt?: number | null;
  revealed?: boolean;
  now?: number;
}): boolean {
  const { rollId, animStartedAt, revealed } = opts;
  if (!rollId || animStartedAt == null) return false;
  const now = opts.now ?? Date.now();
  if (revealed && !isCueFresh(animStartedAt, now)) return false;
  if (
    opts.animSettleAt != null &&
    opts.animSettleAt < now &&
    !isCueFresh(animStartedAt, now)
  ) {
    return false;
  }
  return isCueFresh(animStartedAt, now);
}
