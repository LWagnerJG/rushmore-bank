import type { PublicRoomState } from "../types";
import { phaseOmitsDraftJudgePayload } from "./public-state";

/**
 * Merge a server public snapshot onto the previous client snapshot.
 * Late-round phases omit heavy draft/judge fields (empty arrays / objects)
 * so WS payloads stay small — restore them from `prev`.
 */
/** Rematch rebuilds the room as LOBBY; never treat that as a stale replay. */
export function isRematchLobbyReset(
  prevPhase: string | null | undefined,
  nextPhase: string | null | undefined,
): boolean {
  return nextPhase === "LOBBY" && prevPhase === "GAME_RESULTS";
}

function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function sameNumberList(a: readonly number[], b: readonly number[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function mergePublicState(
  prev: PublicRoomState | null,
  next: PublicRoomState,
): PublicRoomState {
  if (!prev) return next;
  const prevV = prev.stateVersion ?? 0;
  const nextV = next.stateVersion ?? 0;
  const rematchReset = isRematchLobbyReset(prev.phase, next.phase);
  if (!rematchReset && nextV > 0 && prevV > 0 && nextV < prevV) return prev;
  if (!phaseOmitsDraftJudgePayload(next.phase)) {
    // Even on full snapshots, reuse seatOrder/draftOrder refs when equal so
    // memoized children can bail.
    if (prev.code !== next.code) return next;
    const seatOrder = sameStringList(prev.seatOrder, next.seatOrder)
      ? prev.seatOrder
      : next.seatOrder;
    const draftOrder = sameNumberList(prev.draftOrder, next.draftOrder)
      ? prev.draftOrder
      : next.draftOrder;
    if (seatOrder === next.seatOrder && draftOrder === next.draftOrder) {
      return next;
    }
    return { ...next, seatOrder, draftOrder };
  }
  // Only merge when we already had a richer snapshot from this room.
  if (prev.code !== next.code) return next;

  // Prefer prior refs when the slim wire omitted the heavy fields so memoized
  // children can bail on === when only dice/pots/version changed.
  const picks = next.picks.length > 0 ? next.picks : prev.picks;
  const takenNormalized =
    next.takenNormalized.length > 0
      ? next.takenNormalized
      : prev.takenNormalized;
  const topicOptions =
    next.topicOptions.length > 0 ? next.topicOptions : prev.topicOptions;
  const topicVoteCounts =
    Object.keys(next.topicVoteCounts).length > 0
      ? next.topicVoteCounts
      : prev.topicVoteCounts;
  const scores = next.scores.length > 0 ? next.scores : prev.scores;
  const rushmoreWhy =
    Object.keys(next.rushmoreWhy).length > 0
      ? next.rushmoreWhy
      : prev.rushmoreWhy;
  const humanVotedIds =
    next.humanVotedIds.length > 0 ? next.humanVotedIds : prev.humanVotedIds;
  const bankBeansReadyIds =
    next.bankBeansReadyIds.length > 0
      ? next.bankBeansReadyIds
      : prev.bankBeansReadyIds;
  const selectedTopic = next.selectedTopic ?? prev.selectedTopic;
  const seatOrder = sameStringList(prev.seatOrder, next.seatOrder)
    ? prev.seatOrder
    : next.seatOrder;
  const draftOrder = sameNumberList(prev.draftOrder, next.draftOrder)
    ? prev.draftOrder
    : next.draftOrder;

  return {
    ...next,
    picks,
    takenNormalized,
    topicOptions,
    topicVoteCounts,
    scores,
    rushmoreWhy,
    humanVotedIds,
    bankBeansReadyIds,
    selectedTopic,
    seatOrder,
    draftOrder,
  };
}
