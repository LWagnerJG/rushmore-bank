/**
 * Beans shared protocol — client + PartyKit server.
 * UI currency = beans; protocol fields remain `stones` for compatibility.
 */

import { RULES } from "./rules";
import type { TopicScope, TopicVibe } from "./topics";

export type Phase =
  | "LOBBY"
  | "TOPIC_SELECTION"
  | "DRAFT"
  | "CORRECTION"
  | "REVIEW"
  | "VOTING_AND_JUDGING"
  | "SCORE_REVEAL"
  | "WAGER_SELECTION"
  | "DICE"
  | "ROUND_RESULTS"
  | "GAME_RESULTS";

export type DiceSubphase =
  | "COOLDOWN"
  | "READY"
  | "COMMITTED"
  | "SETTLED"
  | "WAITING"; // waiting for another player's turn / animation

/** Room-scoped all-time high — survives rematches; wiped with the abandoned room. */
export type AllTimeHigh = {
  score: number;
  name: string;
  at: number;
};

export type PlayerRole = "player" | "spectator";

export type JudgeStatus = "idle" | "pending" | "ready" | "failed";

/** Last completed judge job outcome — survives idle reset between rounds. */
export type LastJudgeOutcome = "ok" | "fallback";

/** Safe judge fallback taxonomy — host cue only (never player-facing). */
export type JudgeFallbackReason =
  | "timeout"
  | "rate_limited"
  | "provider_error"
  | "invalid_output"
  | "no_key";

/**
 * Host-only AI health cue (never projected to non-hosts).
 * - ok / fallback: last completed job
 * - pending: a job is in flight
 * - ready: quiet default before any judge job this game
 *
 * Projection always sends a concrete object for hosts — never blank/undefined.
 * Server `lastJudgeOutcome` may still be null until the first completed job.
 * fallbackReason / model / latencyMs are host-debug only.
 */
/** AI judge backend — host/logging only (never player-facing). */
export type JudgeProvider = "gemini" | "groq";

export type HostAiJudgeHealth = {
  status: LastJudgeOutcome | "pending" | "ready";
  /**
   * Whether PartyServer is configured to attempt AI judging (JUDGE_SECRET / JUDGE_URL).
   * Distinct from last-round ok/fallback — hosts must not read a client probe as “on”.
   */
  available?: boolean;
  fallbackReason?: JudgeFallbackReason | null;
  model?: string | null;
  provider?: JudgeProvider | null;
  latencyMs?: number | null;
};

/** Soft-disconnect seat status projected to clients (clears on rejoin). */
export type PlayerPresence = "live" | "reconnecting" | "away";

export interface Player {
  id: string;
  name: string;
  /** Banked stones (lifetime this game) */
  stones: number;
  connected: boolean;
  /**
   * Soft-disconnect cue: live / reconnecting (in grace) / away (past grace).
   * Cleared to `live` as soon as they rejoin. Optional on fixtures.
   */
  presence?: PlayerPresence;
  /**
   * Wall-clock ms when soft-disconnect started. Cleared on rejoin.
   * Clients + hibernate recovery use this with `RULES.disconnectActionGraceMs`
   * so host Skip only appears after the server grace (survives host reload).
   */
  disconnectedAt?: number | null;
  isHost: boolean;
  role: PlayerRole;
  /** Seat index among locked roster; null for spectators / pre-lock */
  seat: number | null;
  /** Guest token hash confirmation — id itself is the secure token */
  joinedAt: number;
  /** Themed bean avatar id (see bean-avatars). */
  avatarId?: string;
}

export interface TopicOption {
  id: string;
  text: string;
  scope: TopicScope;
  scopeBoundary: string;
  isCustom?: boolean;
}

export interface DraftPick {
  playerId: string;
  text: string;
  pickIndex: number; // 0–3 within that player's roster
  turnIndex: number;
}

export interface RosterScore {
  playerId: string;
  votes: number;
  aiAward: number;
  topicFit: number;
  pickStrength: number;
  rosterQuality: number;
  explanation: string;
  earned: number;
  aiFallback: boolean;
}

export interface LedgerEntry {
  id: string;
  at: number;
  playerId: string;
  kind:
    | "earn"
    | "wager_lock"
    | "pot_delta"
    | "bank"
    | "bust"
    | "void_restore"
    | "adjust";
  amount: number;
  balanceAfter: number;
  note: string;
  topicRound: number;
}

/** Authoritative dice outcome (server-internal until revealed). */
export interface DiceBroadcast {
  rollId: string;
  rollerId: string;
  d1: number;
  d2: number;
  personalRollNumber: number;
  potBefore: number;
  potAfter: number;
  busted: boolean;
  note: string;
  animStartedAt: number;
  animSettleAt: number;
  animSeed: number;
  outcomeKind: string;
  /** False while tumbling — clients must not show faces/outcome. */
  revealed: boolean;
}

/** Recipient-safe dice view — faces omitted until settle. */
export interface PublicDiceBroadcast {
  rollId: string;
  rollerId: string;
  personalRollNumber: number;
  animStartedAt: number;
  animSettleAt: number;
  animSeed: number;
  revealed: boolean;
  potBefore: number;
  d1?: number;
  d2?: number;
  potAfter?: number;
  busted?: boolean;
  note?: string;
  outcomeKind?: string;
}

export interface PartyPrompt {
  /** Bust drink→redo, or lowest-beans drink after the round. */
  kind: "bust_redo" | "lowest_drink";
  targetPlayerIds: string[];
  resolved: boolean;
  /** Bust redo only — false when that player already used their once-per-round redo. */
  redoAvailable?: boolean;
  /** Lowest-drink ties — ids that already tapped done/pass. */
  acknowledgedPlayerIds?: string[];
}

export interface HostSettings {
  /**
   * Legacy field — ignored. Shortlist is always `RULES.topicShortlistSize` (4).
   * Kept so older stored rooms still deserialize.
   */
  topicCountOverride: number | null;
  /** Preferred scope mix weights — empty = all */
  scopeMix: TopicScope[];
  /** Vibes filter for topic shortlist — all = no filter */
  topicVibe: TopicVibe | "all";
  partyMode: boolean;
}

/**
 * Authoritative durable room state (PartyKit storage).
 * Contains private ballot maps — never broadcast as-is.
 */
export interface RoomState {
  code: string;
  phase: Phase;
  phaseRevision: number;
  players: Player[];
  rosterLocked: boolean;
  settings: HostSettings;
  createdAt: number;
  /** Topic rounds completed */
  topicRound: number;
  /**
   * Rounds to play this game. Default from player count at start;
   * host may set 3–6 on the first topic screen.
   */
  configuredTopicRounds: number;
  usedTopicIds: string[];
  /**
   * Topic ids shown this game (shortlists + rerolls). Soft-excluded so
   * rerolls pull fresh options until the bank is depleted, then cycles.
   */
  seenTopicIds: string[];
  topicOptions: TopicOption[];
  /** PRIVATE — voter → topicId; never in public projection */
  topicVotes: Record<string, string>;
  selectedTopic: TopicOption | null;
  topicRerollsUsed: number;
  seatOrder: string[];
  starterOffset: number;
  draftCursor: number;
  draftOrder: number[];
  picks: DraftPick[];
  takenNormalized: string[];
  /** Shared suggestion pool — unused (players type their own); kept for persisted rooms */
  draftOptions: string[];
  draftOptionsStatus: "idle" | "pending" | "ready" | "unavailable";
  /** PRIVATE — legacy suggestion fetch id */
  draftOptionsJobId: string | null;
  /**
   * PRIVATE — AI force-ranked top answers for this topic (from the judge call).
   * Never broadcast raw; public projection filters + reveals only after voting.
   */
  honorableMentionsRanked: string[];
  pickDeadlineAt: number | null;
  pickPaused: boolean;
  pickPauseRemainingMs: number | null;
  /**
   * Wall-clock when the current draft seat became active (server).
   * Clients use this with `RULES.draftTurnEntryGuardMs` so a late stash tap
   * cannot race into lock_in. Null outside DRAFT/CORRECTION.
   */
  draftTurnStartedAt: number | null;
  correctionTargetPickId: string | null;
  correctionReason: "duplicate" | "invalid" | null;
  /** Slot 0–3 being redone (Mount Rushmore index). */
  correctionPickIndex: number | null;
  /** Where to resume draftCursor after redo completes (server). */
  correctionResumeCursor: number | null;
  /** After redo: back to DRAFT mid-snake, or REVIEW if draft was done. */
  correctionReturnPhase: "DRAFT" | "REVIEW" | null;
  /** PRIVATE — voter → targetPlayerId */
  humanVotes: Record<string, string>;
  scores: RosterScore[];
  scoresLocked: boolean;
  judgeStatus: JudgeStatus;
  judgeJobId: string | null;
  judgeNotice: string | null;
  /**
   * Last completed judge outcome for this game. Not cleared when
   * judgeStatus returns to idle between rounds — host health cue.
   */
  lastJudgeOutcome: LastJudgeOutcome | null;
  /** Host-only meta from last judge response (never player-facing). */
  lastJudgeFallbackReason: JudgeFallbackReason | null;
  lastJudgeModel: string | null;
  lastJudgeProvider: JudgeProvider | null;
  lastJudgeLatencyMs: number | null;
  /** Players who tapped “Ready to wager” on SCORE_REVEAL */
  bankBeansReady: Record<string, true>;
  /** Players who tapped Rematch on GAME_RESULTS — resets when everyone is in. */
  rematchReady: Record<string, true>;
  earnedThisRound: Record<string, number>;
  wagers: Record<string, number>;
  wagerDeadlineAt: number | null;
  diceSubphase: DiceSubphase;
  diceTurnSeat: number;
  diceActiveIds: string[];
  personalRollCounts: Record<string, number>;
  pots: Record<string, number>;
  protectedStones: Record<string, number>;
  lastDice: DiceBroadcast | null;
  diceDecisionDeadlineAt: number | null;
  diceIdleDeadlineAt: number | null;
  diceRoundStartedAt: number | null;
  /** How many full seat passes completed this dice phase */
  diceLapsCompleted: number;
  partyPrompt: PartyPrompt | null;
  /** Player ids who already claimed the once-per-round Party Mode bust redo. */
  partyBustRedoUsedIds: string[];
  /** Remaining idle-bank ms while Bank confirm modal is open (null = not paused). */
  diceIdlePauseRemainingMs: number | null;
  /** Server-only audit trail — never broadcast (use bustedPlayerIdsThisRound). */
  ledger: LedgerEntry[];
  /** Player ids busted this dice phase (public; replaces full ledger fanout). */
  bustedPlayerIdsThisRound: string[];
  checkpoint: {
    stones: Record<string, number>;
    topicRound: number;
  } | null;
  phaseDeadlineAt: number | null;
  hostLastSeenAt: number;
  /** Monotonic broadcast sequence — increments on every room fanout. */
  stateVersion: number;
  processedActionIds: string[];
  gameOver: boolean;
  notice: string | null;
  /** Best final score recorded in this room code (survives rematch). */
  allTimeHigh: AllTimeHigh | null;
  /** True when this GAME_RESULTS broke the room all-time high. */
  newAllTimeHigh: boolean;
}

/**
 * Recipient-specific public snapshot. No ballot maps, no action-id list,
 * no judge job internals. Dice faces only when revealed.
 */
export interface PublicRoomState {
  code: string;
  phase: Phase;
  phaseRevision: number;
  players: Player[];
  rosterLocked: boolean;
  settings: HostSettings;
  createdAt: number;
  topicRound: number;
  configuredTopicRounds: number;
  topicOptions: TopicOption[];
  topicVoteCounts: Record<string, number>;
  myTopicVote: string | null;
  selectedTopic: TopicOption | null;
  topicRerollsUsed: number;
  /** How many unique bank topics have been shown this game (incl. rerolls). */
  seenTopicCount: number;
  seatOrder: string[];
  starterOffset: number;
  draftCursor: number;
  draftOrder: number[];
  picks: DraftPick[];
  takenNormalized: string[];
  draftOptionsStatus: "idle" | "pending" | "ready" | "unavailable";
  /**
   * Strong answers nobody drafted — force-ranked best-first.
   * Empty until voting ends (never leaked during draft/vote).
   */
  honorableMentions: string[];
  pickDeadlineAt: number | null;
  pickPaused: boolean;
  pickPauseRemainingMs: number | null;
  /** When the current draft seat became active — drives the stash/entry guard. */
  draftTurnStartedAt: number | null;
  correctionTargetPickId: string | null;
  correctionReason: "duplicate" | "invalid" | null;
  /** Slot 0–3 being redone (Mount Rushmore index), when in CORRECTION. */
  correctionPickIndex: number | null;
  humanVotesCast: number;
  humanVotesNeeded: number;
  /** Who has cast a vote (ids only — never voter→choice). */
  humanVotedIds: string[];
  myHumanVote: string | null;
  scores: RosterScore[];
  scoresLocked: boolean;
  judgeStatus: JudgeStatus;
  judgeNotice: string | null;
  /**
   * Host-only. Real last-job signal (+ pending while a job runs).
   * Omitted / null for non-hosts — never leak a dedicated health channel.
   */
  hostAiJudge?: HostAiJudgeHealth;
  /**
   * AI roster rationales — available during vote once the judge returns,
   * and on score reveal. Never includes award numbers during vote.
   */
  rushmoreWhy: Record<string, string>;
  /** SCORE_REVEAL readiness for “Ready to wager” */
  bankBeansReadyCast: number;
  bankBeansReadyNeeded: number;
  /** Who tapped ready (ids only). */
  bankBeansReadyIds: string[];
  myBankBeansReady: boolean;
  /** GAME_RESULTS rematch readiness */
  rematchReadyCast: number;
  rematchReadyNeeded: number;
  rematchReadyIds: string[];
  myRematchReady: boolean;
  earnedThisRound: Record<string, number>;
  wagers: Record<string, number>;
  wagerDeadlineAt: number | null;
  diceSubphase: DiceSubphase;
  diceTurnSeat: number;
  diceActiveIds: string[];
  personalRollCounts: Record<string, number>;
  pots: Record<string, number>;
  protectedStones: Record<string, number>;
  lastDice: PublicDiceBroadcast | null;
  diceDecisionDeadlineAt: number | null;
  diceIdleDeadlineAt: number | null;
  diceRoundStartedAt: number | null;
  diceLapsCompleted: number;
  partyPrompt: PartyPrompt | null;
  partyBustRedoUsedIds: string[];
  diceIdlePauseRemainingMs: number | null;
  /** Ids busted this dice phase (replaces broadcasting the full ledger). */
  bustedPlayerIdsThisRound: string[];
  phaseDeadlineAt: number | null;
  hostLastSeenAt: number;
  /** Monotonic broadcast sequence (gaps → client resync). */
  stateVersion: number;
  gameOver: boolean;
  notice: string | null;
  allTimeHigh: AllTimeHigh | null;
  newAllTimeHigh: boolean;
}

export type ClientMessage =
  | {
      type: "join";
      name: string;
      role?: PlayerRole;
      avatarId?: string;
      actionId?: string;
    }
  /** Lobby-only: change your display name (same id / seat / host status). */
  | { type: "rename"; name: string; actionId?: string }
  /** Set your bean avatar (synced to other players). */
  | { type: "set_avatar"; avatarId: string; actionId?: string }
  | { type: "update_settings"; settings: Partial<HostSettings>; actionId?: string }
  /** Host-only: set total topic rounds (3–6) on the first topic screen. */
  | { type: "set_topic_rounds"; rounds: number; actionId?: string }
  | { type: "start"; actionId?: string }
  | { type: "spin_topics"; actionId?: string }
  | { type: "vote_topic"; topicId: string; actionId?: string }
  | { type: "custom_topic"; text: string; scope: TopicScope; scopeBoundary: string; actionId?: string }
  | { type: "majority_reroll"; actionId?: string }
  | { type: "lock_in"; text: string; actionId?: string }
  | { type: "host_pause"; actionId?: string }
  | { type: "host_resume"; actionId?: string }
  | { type: "host_extend"; actionId?: string }
  | { type: "host_correct"; turnIndex: number; reason: "duplicate" | "invalid"; actionId?: string }
  /**
   * Host-only: force-miss a specific draft/correction turn (same as auto-skip).
   * `turnIndex` pins the intended cursor so a late skip cannot hit the next seat.
   */
  | {
      type: "host_skip_draft";
      turnIndex: number;
      actionId?: string;
    }
  /**
   * Host-only: expire soft-disconnect grace for a seat (any mid-game phase).
   * Same recovery as the grace timer firing — unsticks vote/wager/dice waits.
   */
  | {
      type: "host_skip_away";
      playerId: string;
      actionId?: string;
    }
  /**
   * Host-only: force-bank / advance the current dice roller (unstick a stalled turn).
   * `playerId` must still be the live dice seat.
   */
  | {
      type: "host_skip_dice";
      playerId: string;
      actionId?: string;
    }
  | { type: "submit_vote"; targetPlayerId: string; actionId?: string }
  /** @deprecated Rejected by server — judging is server-authoritative. */
  | { type: "submit_ai_judgments"; judgments?: unknown; fallback?: boolean; actionId?: string }
  | { type: "submit_wager"; amount: number; actionId?: string }
  | { type: "dice_ready_ack"; actionId?: string }
  | { type: "roll"; actionId?: string }
  | { type: "pull_out"; actionId?: string }
  | { type: "bank_confirm_open"; actionId?: string }
  | { type: "bank_confirm_cancel"; actionId?: string }
  | { type: "party_resolve"; choice: "done" | "pass"; actionId?: string }
  | { type: "next_topic"; actionId?: string }
  | { type: "end_game"; actionId?: string }
  | { type: "play_again"; actionId?: string }
  /** @deprecated Rejected after voting — topic is required; no skip/void escape. */
  | { type: "void_topic"; actionId?: string }
  /** Player ready on SCORE_REVEAL — advances to wager when everyone has tapped. */
  | { type: "bank_the_beans"; actionId?: string }
  | { type: "advance"; actionId?: string }
  | { type: "host_heartbeat"; actionId?: string }
  /** Full-state pull when the client detects a seq gap or resumes. */
  | { type: "resync"; lastVersion?: number; actionId?: string }
  /** RTT + dead-socket probe. Server replies `pong` and does not persist. */
  | { type: "ping"; t: number; actionId?: string }
  | { type: "skip_review"; actionId?: string }
  /** Host-only: remove a player from the lobby before the game starts. */
  | { type: "remove_player"; playerId: string; actionId?: string }
  /** Host admin tools — host always allowed; optional ADMIN_PIN for non-host. */
  | {
      type: "admin_spawn_bots";
      pin?: string;
      count: number;
      /** Shorter bot tap delays for CI / playtest smokes. */
      fast?: boolean;
      actionId?: string;
    }
  | {
      type: "admin_jump_phase";
      pin?: string;
      phase: Phase;
      actionId?: string;
    };

export type ServerMessage =
  | {
      type: "state";
      state: PublicRoomState;
      youId: string;
      seq?: number;
      /** Point-to-point snapshot — apply even when seq equals last applied. */
      resync?: boolean;
    }
  | { type: "error"; message: string; code?: "REMOVED_FROM_LOBBY" }
  | {
      type: "joined";
      youId: string;
      state: PublicRoomState;
      seq?: number;
      resync?: boolean;
    }
  | { type: "pong"; t: number; serverT: number };

export function phaseLabel(phase: Phase): string {
  switch (phase) {
    case "LOBBY":
      return "Lobby";
    case "TOPIC_SELECTION":
      return "Pick a topic";
    case "DRAFT":
      return "Draft";
    case "CORRECTION":
      return "Fix a pick";
    case "REVIEW":
      return "Review rosters";
    case "VOTING_AND_JUDGING":
      return "Vote";
    case "SCORE_REVEAL":
      return "Scores";
    case "WAGER_SELECTION":
      return "Wager";
    case "DICE":
      return "Bank";
    case "ROUND_RESULTS":
      return "Round results";
    case "GAME_RESULTS":
      return "Final standings";
  }
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, RULES.roomCodeLength);
}

export function randomRoomCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < RULES.roomCodeLength; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)]!;
  }
  return out;
}

export function normalizePick(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

export function emptyHostSettings(): HostSettings {
  return {
    topicCountOverride: null,
    scopeMix: [],
    topicVibe: "all",
    partyMode: RULES.partyModeDefault,
  };
}

export function emptyRoomState(code: string): RoomState {
  return {
    code,
    phase: "LOBBY",
    phaseRevision: 0,
    players: [],
    rosterLocked: false,
    settings: emptyHostSettings(),
    createdAt: Date.now(),
    topicRound: 0,
    configuredTopicRounds: RULES.topicRoundsSmall,
    usedTopicIds: [],
    seenTopicIds: [],
    topicOptions: [],
    topicVotes: {},
    selectedTopic: null,
    topicRerollsUsed: 0,
    seatOrder: [],
    starterOffset: 0,
    draftCursor: 0,
    draftOrder: [],
    picks: [],
    takenNormalized: [],
    draftOptions: [],
    draftOptionsStatus: "idle",
    draftOptionsJobId: null,
    honorableMentionsRanked: [],
    pickDeadlineAt: null,
    pickPaused: false,
    pickPauseRemainingMs: null,
    draftTurnStartedAt: null,
    correctionTargetPickId: null,
    correctionReason: null,
    correctionPickIndex: null,
    correctionResumeCursor: null,
    correctionReturnPhase: null,
    humanVotes: {},
    scores: [],
    scoresLocked: false,
    judgeStatus: "idle",
    judgeJobId: null,
    judgeNotice: null,
    lastJudgeOutcome: null,
    lastJudgeFallbackReason: null,
    lastJudgeModel: null,
    lastJudgeProvider: null,
    lastJudgeLatencyMs: null,
    bankBeansReady: {},
    rematchReady: {},
    earnedThisRound: {},
    wagers: {},
    wagerDeadlineAt: null,
    diceSubphase: "WAITING",
    diceTurnSeat: 0,
    diceActiveIds: [],
    personalRollCounts: {},
    pots: {},
    protectedStones: {},
    lastDice: null,
    diceDecisionDeadlineAt: null,
    diceIdleDeadlineAt: null,
    diceRoundStartedAt: null,
    diceLapsCompleted: 0,
    partyPrompt: null,
    partyBustRedoUsedIds: [],
    diceIdlePauseRemainingMs: null,
    ledger: [],
    bustedPlayerIdsThisRound: [],
    checkpoint: null,
    phaseDeadlineAt: null,
    hostLastSeenAt: Date.now(),
    stateVersion: 0,
    processedActionIds: [],
    gameOver: false,
    notice: null,
    allTimeHigh: null,
    newAllTimeHigh: false,
  };
}

export { RULES };
