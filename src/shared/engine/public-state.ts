/**
 * Explicit public-state projection — never broadcast internal ballot maps.
 */
import type {
  DiceBroadcast,
  HostAiJudgeHealth,
  Phase,
  PublicDiceBroadcast,
  PublicRoomState,
  RoomState,
} from "../types";
import { RULES } from "../rules";
import { presenceFor } from "../presence";
import { filterHonorableMentions } from "../honorable-mentions";
import { sanitizeScopeBoundary } from "../scope-boundary";

/**
 * Phases whose UI never reads draft picks / judge scores / topic cards.
 * Server omits those arrays; clients merge from the prior snapshot.
 */
export function phaseOmitsDraftJudgePayload(phase: Phase): boolean {
  return (
    phase === "DICE" ||
    phase === "WAGER_SELECTION" ||
    phase === "ROUND_RESULTS" ||
    phase === "GAME_RESULTS"
  );
}

function stripDiceForPublic(dice: DiceBroadcast | null): PublicDiceBroadcast | null {
  if (!dice) return null;
  // Faces / bust / potAfter only after the server applies the roll (revealed).
  // Never clock-reveal early — that desynced tray faces from SETTLED + pots and
  // let sticky readouts attribute BEAN BUSTER to the previous roll's total.
  if (!dice.revealed) {
    return {
      rollId: dice.rollId,
      rollerId: dice.rollerId,
      personalRollNumber: dice.personalRollNumber,
      animStartedAt: dice.animStartedAt,
      animSettleAt: dice.animSettleAt,
      animSeed: dice.animSeed,
      revealed: false,
      potBefore: dice.potBefore,
    };
  }
  return {
    rollId: dice.rollId,
    rollerId: dice.rollerId,
    personalRollNumber: dice.personalRollNumber,
    animStartedAt: dice.animStartedAt,
    animSettleAt: dice.animSettleAt,
    animSeed: dice.animSeed,
    revealed: true,
    potBefore: dice.potBefore,
    d1: dice.d1,
    d2: dice.d2,
    potAfter: dice.potAfter,
    busted: dice.busted,
    note: dice.note,
    outcomeKind: dice.outcomeKind,
  };
}

/** Host-only cue — always a concrete value (never null/blank). */
export function hostAiJudgeHealth(
  state: RoomState,
  opts?: { judgeConfigured?: boolean },
): HostAiJudgeHealth {
  const available = opts?.judgeConfigured ?? true;
  if (
    state.phase === "VOTING_AND_JUDGING" &&
    !state.scoresLocked &&
    state.judgeStatus === "pending"
  ) {
    return { status: "pending", available };
  }
  const status = state.lastJudgeOutcome ?? "ready";
  if (status === "fallback") {
    return {
      status,
      available,
      fallbackReason: state.lastJudgeFallbackReason ?? null,
      model: state.lastJudgeModel ?? null,
      provider: state.lastJudgeProvider ?? null,
      latencyMs: state.lastJudgeLatencyMs ?? null,
    };
  }
  if (status === "ok") {
    return {
      status,
      available,
      model: state.lastJudgeModel ?? null,
      provider: state.lastJudgeProvider ?? null,
      latencyMs: state.lastJudgeLatencyMs ?? null,
    };
  }
  return { status: "ready", available };
}

/**
 * Shared fields identical for every recipient. Clone + overlay private
 * fields in `projectPublicState` so broadcast stays O(shared + N overlays).
 */
export function projectPublicStateShared(
  state: RoomState,
  opts?: { gracePlayerIds?: Iterable<string> },
): Omit<
  PublicRoomState,
  | "myTopicVote"
  | "myHumanVote"
  | "myBankBeansReady"
  | "myRematchReady"
  | "hostAiJudge"
> {
  const grace = new Set(opts?.gracePlayerIds ?? []);
  const inQuorum = (pid: string) => {
    const p = state.players.find((x) => x.id === pid);
    if (!p || p.role !== "player" || !state.seatOrder.includes(pid)) return false;
    return p.connected || grace.has(pid);
  };
  const withPresence = state.players.map((p) => ({
    ...p,
    presence: presenceFor(p.connected, grace.has(p.id)),
  }));

  const topicVoteCounts: Record<string, number> = {};
  for (const tid of Object.values(state.topicVotes)) {
    topicVoteCounts[tid] = (topicVoteCounts[tid] ?? 0) + 1;
  }

  // Two-player games: AI-only scoring (no forced human votes).
  // Quorum includes soft-disconnect grace seats when provided by the server.
  const humanVotesNeeded =
    state.seatOrder.length === 2
      ? 0
      : state.seatOrder.filter((pid) => inQuorum(pid)).length;
  const humanVotesCast = Object.keys(state.humanVotes).filter((pid) =>
    inQuorum(pid),
  ).length;

  const scores = state.scoresLocked
    ? state.scores.map((s) => ({ ...s }))
    : [];

  const rushmoreWhy: Record<string, string> = {};
  for (const s of state.scores) {
    if (
      s.explanation &&
      s.explanation !== RULES.aiFallbackLabel
    ) {
      rushmoreWhy[s.playerId] = s.explanation;
    }
  }

  // Match server advance: quorum seats (connected + grace) block "Ready to wager".
  const bankNeeded = state.seatOrder.filter((pid) => inQuorum(pid)).length;
  const bankBeansReadyIds = Object.keys(state.bankBeansReady ?? {}).filter(
    (pid) => inQuorum(pid),
  );
  const bankCast = bankBeansReadyIds.length;
  const humanVotedIds = Object.keys(state.humanVotes).filter((pid) =>
    inQuorum(pid),
  );
  // Rematch: connected players + soft-disconnect grace (same as vote/wager).
  // Do not require seatOrder — GAME_RESULTS / post-reset lobbies still count.
  const rematchPool = state.players.filter(
    (p) => p.role === "player" && (p.connected || grace.has(p.id)),
  );
  const rematchReadyIds = rematchPool
    .filter((p) => !!state.rematchReady?.[p.id])
    .map((p) => p.id);

  // Late-round phases rebroadcast often (wager locks, dice ticks, rematch).
  // Strip heavy draft+judge payloads — clients merge from the prior snapshot.
  const payloadSlim = phaseOmitsDraftJudgePayload(state.phase);
  // Topic cards are only rendered during TOPIC_SELECTION.
  const topicSlim = state.phase !== "TOPIC_SELECTION";
  // selectedTopic hero is draft-only in the UI; slim phases restore via merge.
  const selectedTopic =
    payloadSlim || !state.selectedTopic
      ? null
      : {
          ...state.selectedTopic,
          scopeBoundary: sanitizeScopeBoundary(
            state.selectedTopic.text,
            state.selectedTopic.scopeBoundary,
          ),
        };

  // Honorable mentions stay server-private until voting ends (scoresLocked).
  // Never leak the ranked list during DRAFT / REVIEW / VOTING_AND_JUDGING.
  const honorableMentions =
    state.scoresLocked && state.phase !== "VOTING_AND_JUDGING"
      ? filterHonorableMentions(
          state.honorableMentionsRanked ?? [],
          state.picks.map((p) => p.text),
        )
      : [];

  return {
    code: state.code,
    phase: state.phase,
    phaseRevision: state.phaseRevision,
    players: withPresence,
    rosterLocked: state.rosterLocked,
    settings: { ...state.settings },
    createdAt: state.createdAt,
    topicRound: state.topicRound,
    configuredTopicRounds: state.configuredTopicRounds,
    // usedTopicIds / draftOptions / full ledger / checkpoint stay server-side —
    // they were unused by the UI and dominated late-game WS payloads.
    topicOptions: topicSlim
      ? []
      : state.topicOptions.map((t) => ({
          ...t,
          scopeBoundary: sanitizeScopeBoundary(t.text, t.scopeBoundary),
        })),
    topicVoteCounts: topicSlim ? {} : topicVoteCounts,
    selectedTopic,
    topicRerollsUsed: state.topicRerollsUsed,
    seenTopicCount: Array.isArray(state.seenTopicIds)
      ? state.seenTopicIds.length
      : 0,
    seatOrder: [...state.seatOrder],
    starterOffset: state.starterOffset,
    draftCursor: state.draftCursor,
    draftOrder: [...state.draftOrder],
    picks: payloadSlim ? [] : state.picks.map((p) => ({ ...p })),
    takenNormalized: payloadSlim ? [] : [...state.takenNormalized],
    draftOptionsStatus: state.draftOptionsStatus,
    // Tiny list — always project when eligible (including slim dice phases).
    honorableMentions,
    pickDeadlineAt: state.pickDeadlineAt,
    pickPaused: state.pickPaused,
    pickPauseRemainingMs: state.pickPauseRemainingMs,
    draftTurnStartedAt: state.draftTurnStartedAt ?? null,
    correctionTargetPickId: state.correctionTargetPickId,
    correctionReason: state.correctionReason,
    correctionPickIndex: state.correctionPickIndex,
    humanVotesCast,
    humanVotesNeeded,
    humanVotedIds: payloadSlim ? [] : humanVotedIds,
    scores: payloadSlim ? [] : scores,
    scoresLocked: state.scoresLocked,
    judgeStatus: state.judgeStatus,
    judgeNotice: state.judgeNotice,
    rushmoreWhy: payloadSlim ? {} : rushmoreWhy,
    bankBeansReadyCast: bankCast,
    bankBeansReadyNeeded: bankNeeded,
    bankBeansReadyIds: payloadSlim ? [] : bankBeansReadyIds,
    rematchReadyCast: rematchReadyIds.length,
    rematchReadyNeeded: rematchPool.length,
    rematchReadyIds,
    earnedThisRound: { ...state.earnedThisRound },
    wagers: { ...state.wagers },
    wagerDeadlineAt: state.wagerDeadlineAt,
    diceSubphase: state.diceSubphase,
    diceTurnSeat: state.diceTurnSeat,
    diceActiveIds: [...state.diceActiveIds],
    personalRollCounts: { ...state.personalRollCounts },
    pots: { ...state.pots },
    protectedStones: { ...state.protectedStones },
    lastDice: stripDiceForPublic(state.lastDice),
    diceDecisionDeadlineAt: state.diceDecisionDeadlineAt,
    diceIdleDeadlineAt: state.diceIdleDeadlineAt,
    diceRoundStartedAt: state.diceRoundStartedAt,
    diceLapsCompleted: state.diceLapsCompleted,
    partyPrompt: state.partyPrompt
      ? {
          ...state.partyPrompt,
          acknowledgedPlayerIds: state.partyPrompt.acknowledgedPlayerIds
            ? [...state.partyPrompt.acknowledgedPlayerIds]
            : undefined,
        }
      : null,
    partyBustRedoUsedIds: [...state.partyBustRedoUsedIds],
    diceIdlePauseRemainingMs: state.diceIdlePauseRemainingMs,
    bustedPlayerIdsThisRound: [...(state.bustedPlayerIdsThisRound ?? [])],
    phaseDeadlineAt: state.phaseDeadlineAt,
    hostLastSeenAt: state.hostLastSeenAt,
    stateVersion: state.stateVersion ?? 0,
    gameOver: state.gameOver,
    notice: state.notice,
    allTimeHigh: state.allTimeHigh
      ? { ...state.allTimeHigh }
      : null,
    newAllTimeHigh: Boolean(state.newAllTimeHigh),
  };
}

/**
 * Project authoritative RoomState to a recipient-safe PublicRoomState.
 * - Ballots: progress + own vote only (never voter→choice maps)
 * - Dice: hide faces / outcome text until settle (pots applied server-side only after settle)
 * - Private Stash (draft queue) never lives on RoomState
 * - draftOptionsJobId / honorableMentionsRanked / ledger / usedTopicIds stay server-only
 * - hostAiJudge only for the current host
 */
export function projectPublicState(
  state: RoomState,
  recipientId: string,
  /** @deprecated Faces are gated by server `revealed` only; kept for call-site compat. */
  nowOrOpts?:
    | number
    | { gracePlayerIds?: Iterable<string>; judgeConfigured?: boolean },
  opts?: { gracePlayerIds?: Iterable<string>; judgeConfigured?: boolean },
): PublicRoomState {
  const graceOpts =
    typeof nowOrOpts === "object" && nowOrOpts
      ? nowOrOpts
      : opts;
  const shared = projectPublicStateShared(state, graceOpts);
  const recipient = state.players.find((p) => p.id === recipientId);
  const hostOnly: { hostAiJudge?: HostAiJudgeHealth } = {};
  if (recipient?.isHost) {
    hostOnly.hostAiJudge = hostAiJudgeHealth(state, {
      judgeConfigured: graceOpts?.judgeConfigured,
    });
  }

  return {
    ...shared,
    myTopicVote: state.topicVotes[recipientId] ?? null,
    myHumanVote: state.humanVotes[recipientId] ?? null,
    myBankBeansReady: !!state.bankBeansReady?.[recipientId],
    myRematchReady: !!state.rematchReady?.[recipientId],
    ...hostOnly,
  };
}

/** True if public projection leaks ballot maps (regression guard). */
export function publicStateLeaksBallots(
  pub: PublicRoomState | Record<string, unknown>,
): boolean {
  return (
    Object.prototype.hasOwnProperty.call(pub, "topicVotes") ||
    Object.prototype.hasOwnProperty.call(pub, "humanVotes") ||
    Object.prototype.hasOwnProperty.call(pub, "processedActionIds") ||
    Object.prototype.hasOwnProperty.call(pub, "judgeJobId") ||
    Object.prototype.hasOwnProperty.call(pub, "draftOptionsJobId") ||
    Object.prototype.hasOwnProperty.call(pub, "honorableMentionsRanked") ||
    Object.prototype.hasOwnProperty.call(pub, "lastJudgeOutcome") ||
    Object.prototype.hasOwnProperty.call(pub, "lastJudgeFallbackReason") ||
    Object.prototype.hasOwnProperty.call(pub, "lastJudgeModel") ||
    Object.prototype.hasOwnProperty.call(pub, "lastJudgeProvider") ||
    Object.prototype.hasOwnProperty.call(pub, "lastJudgeLatencyMs") ||
    Object.prototype.hasOwnProperty.call(pub, "ledger") ||
    Object.prototype.hasOwnProperty.call(pub, "usedTopicIds")
  );
}
