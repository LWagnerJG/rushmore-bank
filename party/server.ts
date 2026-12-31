/**
 * Beans — authoritative PartyServer room (Cloudflare Durable Object).
 * Durable state + storage alarms for deadlines (survive host tab sleep).
 * Deploy with: npx wrangler deploy  (see wrangler.jsonc)
 */
import { routePartykitRequest, Server, type Connection } from "partyserver";
import { ProfileHub } from "./profile-hub";
import {
  emptyRoomState,
  normalizePick,
  type ClientMessage,
  type HostSettings,
  type LedgerEntry,
  type Phase,
  type Player,
  type PublicRoomState,
  type RoomState,
  type ServerMessage,
  type TopicOption,
} from "../src/shared/types";
import { normalizeAvatarId } from "../src/shared/bean-avatars";
import {
  RULES,
  canHostSetTopicRounds,
  canHostUpdatePartyMode,
  canHostUpdateTopicVibe,
  topicRoundsForPlayerCount,
  topicShortlistCount,
} from "../src/shared/rules";
import {
  pickRandomTopics,
  type TopicScope,
  type TopicVibe,
} from "../src/shared/topics";
import { sanitizeScopeBoundary } from "../src/shared/scope-boundary";
import { cleanHonorableMentions } from "../src/shared/honorable-mentions";
import {
  animSeedFrom,
  applyDiceRoll,
  applyVoteCounts,
  applyWager,
  clampWager,
  maxWager,
  bankPotIntoProtected,
  buildAnonymousRosters,
  classifyPullOut,
  diceAnimWindow,
  judgeRequestPayload,
  neutralJudgments,
  newRollId,
  projectPublicState,
  projectPublicStateShared,
  hostAiJudgeHealth,
  HOST_DISCONNECT_GRACE_MS,
  disconnectGraceMs,
  nextHostId,
  roll2d6,
  rosterFull,
  remapDraftAfterSeatGrowth,
  snakeDraftOrder,
  takenFromPicks,
  upsertDraftPick,
  validateAndMapJudgments,
  fisherYatesShuffle,
  diceStarterSeatIndex,
} from "../src/shared/engine";
import {
  botDelayMs,
  botShouldBank,
  botWagerAmount,
  chooseBotPick,
} from "../src/shared/bot-picks";
/** Strip HTTP codes / secrets from judge notices before players see them. */
function sanitizeJudgeNotice(notice: string): string {
  if (!notice) return RULES.aiFallbackLabel;
  if (/HTTP\s*\d{3}|\b5\d{2}\b|\b429\b|JUDGE_SECRET|API_KEY|Gemini|OpenAI/i.test(notice)) {
    return RULES.aiFallbackLabel;
  }
  // Keep short human notices like "No topic — neutral award."
  if (notice.length > 80) return RULES.aiFallbackLabel;
  return notice;
}

/** Normalize persisted state after schema additions. */
function migrateState(raw: RoomState): RoomState {
  const base = emptyRoomState(raw.code || "ROOM");
  const legacy = raw as RoomState & {
    diceLapsCompleted?: number;
    diceBanksCompleted?: number;
  };
  // PREP phase removed — resume into draft if an old room was mid-prep.
  const legacyPhase = raw.phase as string;
  const phase =
    legacyPhase === "PREP" ? ("DRAFT" as RoomState["phase"]) : raw.phase;
  return {
    ...base,
    ...raw,
    phase,
    configuredTopicRounds:
      raw.configuredTopicRounds ?? base.configuredTopicRounds,
    judgeStatus: raw.judgeStatus ?? "idle",
    judgeJobId: raw.judgeJobId ?? null,
    judgeNotice: raw.judgeNotice ?? null,
    lastJudgeOutcome:
      (raw as RoomState & { lastJudgeOutcome?: RoomState["lastJudgeOutcome"] })
        .lastJudgeOutcome ?? null,
    lastJudgeFallbackReason:
      (raw as RoomState & {
        lastJudgeFallbackReason?: RoomState["lastJudgeFallbackReason"];
      }).lastJudgeFallbackReason ?? null,
    lastJudgeModel:
      (raw as RoomState & { lastJudgeModel?: RoomState["lastJudgeModel"] })
        .lastJudgeModel ?? null,
    lastJudgeProvider:
      (raw as RoomState & {
        lastJudgeProvider?: RoomState["lastJudgeProvider"];
      }).lastJudgeProvider ?? null,
    lastJudgeLatencyMs:
      (raw as RoomState & {
        lastJudgeLatencyMs?: RoomState["lastJudgeLatencyMs"];
      }).lastJudgeLatencyMs ?? null,
    topicVotes: raw.topicVotes ?? {},
    usedTopicIds: raw.usedTopicIds ?? [],
    seenTopicIds: Array.isArray(
      (raw as RoomState & { seenTopicIds?: string[] }).seenTopicIds,
    )
      ? (raw as RoomState).seenTopicIds
      : [],
    humanVotes: raw.humanVotes ?? {},
    processedActionIds: raw.processedActionIds ?? [],
    draftOptions: raw.draftOptions ?? [],
    draftOptionsStatus: raw.draftOptionsStatus ?? "idle",
    draftOptionsJobId: raw.draftOptionsJobId ?? null,
    honorableMentionsRanked: Array.isArray(
      (raw as RoomState & { honorableMentionsRanked?: string[] })
        .honorableMentionsRanked,
    )
      ? (raw as RoomState).honorableMentionsRanked
      : [],
    bankBeansReady: raw.bankBeansReady ?? {},
    rematchReady: raw.rematchReady ?? {},
    diceLapsCompleted:
      legacy.diceLapsCompleted ?? legacy.diceBanksCompleted ?? 0,
    partyBustRedoUsedIds: Array.isArray(
      (raw as RoomState & { partyBustRedoUsedIds?: string[] }).partyBustRedoUsedIds,
    )
      ? (raw as RoomState).partyBustRedoUsedIds
      : [],
    bustedPlayerIdsThisRound: Array.isArray(
      (raw as RoomState & { bustedPlayerIdsThisRound?: string[] })
        .bustedPlayerIdsThisRound,
    )
      ? (raw as RoomState).bustedPlayerIdsThisRound
      : [],
    diceIdlePauseRemainingMs:
      (raw as RoomState & { diceIdlePauseRemainingMs?: number | null })
        .diceIdlePauseRemainingMs ?? null,
    stateVersion:
      typeof (raw as RoomState & { stateVersion?: number }).stateVersion ===
      "number"
        ? (raw as RoomState).stateVersion
        : 0,
    allTimeHigh:
      (raw as RoomState & { allTimeHigh?: RoomState["allTimeHigh"] })
        .allTimeHigh &&
      typeof (raw as RoomState).allTimeHigh?.score === "number" &&
      typeof (raw as RoomState).allTimeHigh?.name === "string"
        ? (raw as RoomState).allTimeHigh
        : null,
    newAllTimeHigh: Boolean(
      (raw as RoomState & { newAllTimeHigh?: boolean }).newAllTimeHigh,
    ),
    draftTurnStartedAt:
      typeof (raw as RoomState & { draftTurnStartedAt?: number | null })
        .draftTurnStartedAt === "number"
        ? (raw as RoomState).draftTurnStartedAt
        : null,
    // Migrate legacy party prompt kinds / stale spicy|niche vibes
    partyPrompt: migratePartyPrompt(raw.partyPrompt),
    settings: {
      ...base.settings,
      ...raw.settings,
      topicVibe: migrateTopicVibe(raw.settings?.topicVibe),
      partyMode: raw.settings?.partyMode ?? base.settings.partyMode,
    },
  };
}

function migrateTopicVibe(
  vibe: RoomState["settings"]["topicVibe"] | "spicy" | "niche" | undefined,
): RoomState["settings"]["topicVibe"] {
  if (vibe === "basic" || vibe === "sports" || vibe === "animals" || vibe === "geography" || vibe === "all") {
    return vibe;
  }
  return "all";
}

function migratePartyPrompt(
  prompt: RoomState["partyPrompt"] | { kind: string; targetPlayerIds?: string[]; resolved?: boolean } | null | undefined,
): RoomState["partyPrompt"] {
  if (!prompt) return null;
  if (prompt.kind === "bust_redo" || prompt.kind === "lowest_drink") {
    return prompt as RoomState["partyPrompt"];
  }
  // Drop legacy cosmetic sip prompts — new rooms use real drink/redo flow.
  return null;
}

type AlarmKind =
  | "phase"
  | "pick"
  | "wager"
  | "dice_decision"
  | "dice_idle"
  | "dice_anim"
  | "dice_settle_hold"
  | "host_check";

interface AlarmPayload {
  kind: AlarmKind;
  revision: number;
  meta?: string;
  /** Optional only for alarms persisted before deadline ownership was added. */
  deadlineAt?: number;
  context?: string | null;
}

function seatedPlayers(state: RoomState): Player[] {
  return state.players
    .filter((p) => p.role === "player" && p.seat !== null)
    .sort((a, b) => (a.seat ?? 0) - (b.seat ?? 0));
}

function connectedPlayers(state: RoomState): Player[] {
  return seatedPlayers(state).filter((p) => p.connected);
}

/** Seated players who still count for vote/wager quorums (incl. soft-disconnect grace). */
function quorumPlayers(
  state: RoomState,
  leaveTimers: Map<string, ReturnType<typeof setTimeout>>,
): Player[] {
  return seatedPlayers(state).filter(
    (p) => p.connected || leaveTimers.has(p.id),
  );
}

function bump(state: RoomState) {
  state.phaseRevision += 1;
}

const BOT_NAMES = [
  "Ava",
  "Sam",
  "Kai",
  "Remy",
  "Jules",
  "Quinn",
  "Noah",
  "Eli",
];
let botSeq = 0;

function ledgerPush(
  state: RoomState,
  entry: Omit<LedgerEntry, "id" | "at">,
) {
  state.ledger.push({
    ...entry,
    id: `L${state.ledger.length + 1}-${Date.now()}`,
    at: Date.now(),
  });
  // Cap ledger growth
  if (state.ledger.length > 400) {
    state.ledger = state.ledger.slice(-300);
  }
}

function isBotId(id: string): boolean {
  return id.startsWith("bot-");
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Brief app-switch / reconnect grace before leave advances turns or host moves.
 * Matching id cancels this timer in onConnect. Host stays host for the full window. */
const DISCONNECT_GRACE_MS = HOST_DISCONNECT_GRACE_MS;
/** In-memory host failover poll while the DO is warm (alarm slot is shared with phase clocks). */
const HOST_CHECK_INTERVAL_MS = 5_000;

export type Env = {
  Main: DurableObjectNamespace<QuarryServer>;
  Profiles: DurableObjectNamespace<ProfileHub>;
  JUDGE_URL?: string;
  JUDGE_SECRET?: string;
  /** Optional. When set, non-host admin calls must present this pin. Host always allowed. */
  ADMIN_PIN?: string;
  NEXT_PUBLIC_APP_URL?: string;
};

export { ProfileHub };

export class QuarryServer extends Server<Env> {
  state: RoomState = emptyRoomState("ROOM");
  private alarmPayload: AlarmPayload | null = null;
  /** In-memory delayed bot taps (room stays warm while host playtests). */
  private botTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Soft-disconnect grace — cancelled if the same id reconnects. */
  private leaveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Admin smoke flag — compresses botDelayMs so CI can finish a full game. */
  private fastBots = false;
  /** In-memory host failover poll (complements leave-path ensureHost). */
  private hostCheckTimer: ReturnType<typeof setInterval> | null = null;
  /** When the room last had zero live sockets (for abandon GC). */
  private emptySince: number | null = null;
  private abandonTimer: ReturnType<typeof setTimeout> | null = null;

  async onStart() {
    const saved = await this.ctx.storage.get<RoomState>("state");
    const alarm = await this.ctx.storage.get<AlarmPayload>("alarm");
    const wasPrep = saved ? (saved.phase as string) === "PREP" : false;
    if (saved) {
      this.state = migrateState(saved);
      this.state.players = this.state.players.map((p) =>
        p.role === "spectator" ? p : { ...p, connected: false },
      );
    } else {
      this.state = emptyRoomState(this.name.toUpperCase());
    }
    if (alarm) {
      this.alarmPayload = alarm;
      if (alarm.deadlineAt === undefined || alarm.context === undefined) {
        // Upgrade live rooms using their authoritative deadline, even if a
        // disconnect already changed the old payload's phaseRevision.
        const owner = this.alarmOwner(alarm.kind);
        if (owner) {
          const when = owner.deadlineAt ?? (await this.ctx.storage.getAlarm()) ?? Date.now();
          await this.setAlarmAt(when, alarm);
        } else if (
          this.state.phase === "DICE" &&
          this.state.diceSubphase === "COMMITTED" &&
          this.state.lastDice &&
          !this.state.lastDice.revealed
        ) {
          // Preserve legacy recovery when the old payload predates the roll.
          await this.setAlarmAt(this.state.lastDice.animSettleAt, {
            kind: "dice_anim",
            revision: this.state.phaseRevision,
          });
        } else {
          await this.clearAlarm();
        }
      }
    }
    // Old PREP rooms: ensure draft clocks exist after migration.
    if (
      wasPrep &&
      this.state.phase === "DRAFT" &&
      this.state.draftOrder.length === 0
    ) {
      await this.beginDraft();
      await this.persist();
    }

    // After hibernate: lobby shells with no sockets are empty; mid-game seats
    // get a fresh disconnect grace so a refresh can reclaim the seat.
    if (!this.state.rosterLocked) {
      this.state.players = [];
      this.state.notice = null;
    } else {
      const now = Date.now();
      for (const p of seatedPlayers(this.state)) {
        if (p.connected) continue;
        // Resume remaining soft-disconnect grace from persisted disconnectedAt
        // so host Skip / auto-miss stay honest across DO hibernate.
        const started = p.disconnectedAt ?? now;
        if (p.disconnectedAt == null) p.disconnectedAt = started;
        const remaining = Math.max(
          0,
          RULES.disconnectActionGraceMs - (now - started),
        );
        if (remaining === 0) {
          void this.handlePlayerLeave(p.id).then(() => {
            void this.persist().then(() => this.broadcastState());
          });
        } else {
          this.armLeaveTimer(p.id, remaining);
        }
      }
      this.ensureHost();
    }
        this.startHostCheckLoop();
    await this.ensureDiceDeadline();
    await this.ensureDiceSettleHold();
    await this.ensureDiceIdle();
    await this.ensurePickDeadline();
    await this.ensurePhaseDeadline();
    await this.ensureWagerDeadline();
    await this.persist();
  }

  /** Host admin tools: host always allowed; optional ADMIN_PIN for non-host. */
  assertAdminAccess(actorId: string, pin?: string) {
    if (this.requireHost(actorId)) return;
    const expected = this.env.ADMIN_PIN;
    if (expected && pin === expected) return;
    throw new Error("Host only");
  }

  gracePlayerIds(): string[] {
    return [...this.leaveTimers.keys()];
  }

  humanVoteCastCount(): number {
    const quorum = new Set(
      quorumPlayers(this.state, this.leaveTimers).map((p) => p.id),
    );
    return Object.keys(this.state.humanVotes).filter((id) => quorum.has(id))
      .length;
  }

  /** True when the room should block create/join-as-new (active table). */
  roomAppearsActive(): boolean {
    const players = this.state.players.filter((p) => p.role === "player");
    if (players.length === 0) return false;
    if ([...this.getConnections()].length > 0) return true;
    if (!this.state.rosterLocked) {
      return players.some((p) => p.connected);
    }
    // Bots alone with zero sockets do not keep a zombie room code.
    return players.some(
      (p) => !isBotId(p.id) && (p.connected || this.leaveTimers.has(p.id)),
    );
  }

  startHostCheckLoop() {
    if (this.hostCheckTimer) return;
    this.hostCheckTimer = setInterval(() => {
      void this.checkHostFailover().then(() => {
        void this.maybeScheduleAbandon();
      });
    }, HOST_CHECK_INTERVAL_MS);
  }

  armLeaveTimer(playerId: string, delay: number) {
    this.clearLeaveTimer(playerId);
    const timer = setTimeout(() => {
      this.leaveTimers.delete(playerId);
      void this.handlePlayerLeave(playerId).then(() => {
        void this.persist().then(() => this.broadcastState());
        this.nudgeBots();
        void this.maybeScheduleAbandon();
      });
    }, delay);
    this.leaveTimers.set(playerId, timer);
  }

  /**
   * Reset an /exists:false room to an empty lobby.
   * Create reuses codes when exists is false; keeping mid-game zombie state
   * (bots + disconnected seats) would let a "new" room open into DRAFT.
   * Returns true when state was wiped.
   *
   * Must await clearAlarm: a fire-and-forget deleteAlarm can finish after a
   * later setAlarmAt (join → start → draft clock) and wipe the new clock —
   * same race as host pause/end_game (#224/#227).
   */
  async recycleInactiveRoom(): Promise<boolean> {
    if (this.roomAppearsActive()) return false;
    const code = this.state.code;
    this.state = emptyRoomState(code);
    this.clearAllBotTimers();
    for (const id of [...this.leaveTimers.keys()]) this.clearLeaveTimer(id);
    this.emptySince = null;
    if (this.abandonTimer) {
      clearTimeout(this.abandonTimer);
      this.abandonTimer = null;
    }
    await this.clearAlarm();
    return true;
  }

  async wipeAbandonedRoom() {
    if ([...this.getConnections()].length > 0) return;
    if (!(await this.recycleInactiveRoom())) return;
    await this.persist();
  }

  async maybeScheduleAbandon() {
    if ([...this.getConnections()].length > 0) {
      this.emptySince = null;
      if (this.abandonTimer) {
        clearTimeout(this.abandonTimer);
        this.abandonTimer = null;
      }
      return;
    }
    if (this.roomAppearsActive()) return;
    // Wipe as soon as /exists would report false — do not leave a 15-minute
    // zombie mid-game that Create can claim under the same code.
    await this.wipeAbandonedRoom();
  }

  async persist() {
    await this.ctx.storage.put("state", this.state);
    if (this.alarmPayload) {
      await this.ctx.storage.put("alarm", this.alarmPayload);
    } else {
      // A consumed alarm must not reappear after the room restarts.
      await this.ctx.storage.delete("alarm");
    }
  }

  /** Room revisions also track presence. Only the timed phase/turn owns a clock. */
  private alarmOwner(kind: AlarmKind): { context: string; deadlineAt: number | null } | null {
    const s = this.state;
    let deadlineAt: number | null;
    let turn: unknown[] = [];
    switch (kind) {
      case "phase":
        if (s.phase !== "REVIEW" && s.phase !== "VOTING_AND_JUDGING") return null;
        deadlineAt = s.phaseDeadlineAt;
        break;
      case "pick":
        if ((s.phase !== "DRAFT" && s.phase !== "CORRECTION") || s.pickPaused) return null;
        deadlineAt = s.pickDeadlineAt;
        turn = [s.draftCursor, s.draftOrder[s.draftCursor], s.correctionTargetPickId];
        break;
      case "wager":
        if (s.phase !== "WAGER_SELECTION") return null;
        deadlineAt = s.wagerDeadlineAt;
        break;
      case "dice_decision":
        if (s.phase !== "DICE" || s.diceSubphase !== "COOLDOWN") return null;
        deadlineAt = s.diceDecisionDeadlineAt;
        turn = [s.diceTurnSeat];
        break;
      case "dice_idle":
        if (s.phase !== "DICE" || s.diceSubphase !== "READY" || s.diceIdlePauseRemainingMs !== null) return null;
        deadlineAt = s.diceIdleDeadlineAt;
        turn = [s.diceTurnSeat];
        break;
      case "dice_anim":
        if (s.phase !== "DICE" || s.diceSubphase !== "COMMITTED" || !s.lastDice || s.lastDice.revealed) return null;
        deadlineAt = s.lastDice.animSettleAt;
        turn = [s.lastDice.rollId];
        break;
      case "dice_settle_hold":
        if (s.phase !== "DICE" || s.diceSubphase !== "SETTLED" || !s.lastDice?.revealed) return null;
        // The hold's due time lives in the alarm, not RoomState.
        deadlineAt = null;
        turn = [s.lastDice.rollId];
        break;
      case "host_check":
        deadlineAt = null;
        turn = [s.hostLastSeenAt];
        break;
    }
    if (deadlineAt === null && kind !== "dice_settle_hold" && kind !== "host_check") return null;
    return {
      context: JSON.stringify([kind, s.phase, s.topicRound, deadlineAt, ...turn]),
      deadlineAt,
    };
  }

  async setAlarmAt(when: number, payload: AlarmPayload) {
    this.alarmPayload = {
      ...payload,
      deadlineAt: when,
      context: this.alarmOwner(payload.kind)?.context ?? null,
    };
    await this.ctx.storage.put("alarm", this.alarmPayload);
    await this.ctx.storage.setAlarm(when);
  }

  async clearAlarm() {
    this.alarmPayload = null;
    await this.ctx.storage.delete("alarm");
    try {
      await this.ctx.storage.deleteAlarm();
    } catch {
      /* ignore */
    }
  }

  send(conn: Connection, msg: ServerMessage) {
    conn.send(JSON.stringify(msg));
  }

  /**
   * HTTP handler — used by the Next.js /api/room/[code]/exists route to
   * check whether a room is active (has at least one player) before joining.
   * Returns JSON: { exists: boolean, phase: string, playerCount: number }.
   */
  async onRequest(req: Request): Promise<Response> {
    const headers = {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
    };
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }
    if (req.method !== "GET") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers,
      });
    }
    const playerCount = this.state.players.filter(
      (p) => p.role === "player",
    ).length;
    const active = this.roomAppearsActive();
    return new Response(
      JSON.stringify({
        exists: active,
        phase: this.state.phase,
        playerCount: active ? playerCount : 0,
      }),
      { status: 200, headers },
    );
  }

  /** PartyServer can attempt AI when JUDGE_SECRET or JUDGE_URL is set. */
  judgeConfigured(): boolean {
    return Boolean(this.env.JUDGE_SECRET || this.env.JUDGE_URL);
  }

  publicStateFor(recipientId: string): PublicRoomState {
    return projectPublicState(this.state, recipientId, {
      gracePlayerIds: this.gracePlayerIds(),
      judgeConfigured: this.judgeConfigured(),
    });
  }

  /**
   * Cheap fingerprint of gameplay-visible room fields. Used to skip N-way
   * fanout when a handler early-returns without mutating (dice_ready_ack,
   * same avatar/vote/name). Must include fields that change without
   * phaseRevision bumps (dice roll → COMMITTED, void topic, etc.).
   */
  mutationMark(): string {
    const s = this.state;
    return [
      s.phaseRevision,
      s.phase,
      s.diceSubphase ?? "",
      s.draftCursor,
      s.lastDice?.rollId ?? "",
      s.lastDice?.revealed ? "1" : "0",
      s.notice ?? "",
      s.configuredTopicRounds,
      s.scoresLocked ? "1" : "0",
      s.judgeStatus ?? "",
      s.pickPaused ? "1" : "0",
      s.pickDeadlineAt ?? "",
      s.draftTurnStartedAt ?? "",
      s.phaseDeadlineAt ?? "",
      s.wagerDeadlineAt ?? "",
      s.diceIdlePauseRemainingMs ?? "",
      s.diceIdleDeadlineAt ?? "",
      s.diceDecisionDeadlineAt ?? "",
      s.diceTurnSeat ?? "",
      (s.diceActiveIds ?? []).join(","),
      s.seatOrder.join(","),
      s.starterOffset ?? "",
      s.topicRound,
      s.correctionTargetPickId ?? "",
      s.partyPrompt
        ? `${s.partyPrompt.kind}:${s.partyPrompt.resolved ? 1 : 0}`
        : "",
      s.gameOver ? "1" : "0",
      JSON.stringify(s.settings),
      s.players
        .map(
          (p) =>
            `${p.id}:${p.name}:${p.avatarId ?? ""}:${p.stones}:${p.connected ? 1 : 0}:${p.isHost ? 1 : 0}:${p.role}`,
        )
        .join("|"),
      JSON.stringify(s.pots),
      JSON.stringify(s.wagers),
      JSON.stringify(s.protectedStones),
      JSON.stringify(s.earnedThisRound),
      JSON.stringify(s.humanVotes),
      JSON.stringify(s.topicVotes),
      JSON.stringify(s.bankBeansReady),
      JSON.stringify(s.rematchReady),
      JSON.stringify(s.personalRollCounts),
      s.picks.length,
      s.scores.length,
      s.selectedTopic?.id ?? "",
      (s.topicOptions ?? []).map((t) => t.id).join(","),
      (s.bustedPlayerIdsThisRound ?? []).join(","),
      (s.partyBustRedoUsedIds ?? []).join(","),
    ].join("¦");
  }

  /** Increment + persist the seq, then fan out. Persist first so a DO wake
   * cannot reuse the last delivered sequence (clients would reject it). */
  broadcastState() {
    this.state.stateVersion = (this.state.stateVersion ?? 0) + 1;
    void this.persist();
    this.fanoutState();
  }

  /** Send the current version to every socket. Does not bump or persist. */
  fanoutState() {
    const seq = this.state.stateVersion ?? 0;
    // Project shared fields once; overlay recipient-private fields per conn.
    const shared = projectPublicStateShared(this.state, {
      gracePlayerIds: this.gracePlayerIds(),
    });
    for (const conn of this.getConnections()) {
      const recipient = this.state.players.find((p) => p.id === conn.id);
      const state: PublicRoomState = {
        ...shared,
        myTopicVote: this.state.topicVotes[conn.id] ?? null,
        myHumanVote: this.state.humanVotes[conn.id] ?? null,
        myBankBeansReady: !!this.state.bankBeansReady?.[conn.id],
        myRematchReady: !!this.state.rematchReady?.[conn.id],
        ...(recipient?.isHost
          ? {
              hostAiJudge: hostAiJudgeHealth(this.state, {
                judgeConfigured: this.judgeConfigured(),
              }),
            }
          : {}),
      };
      this.send(conn, {
        type: "state",
        state,
        youId: conn.id,
        seq,
      });
    }
  }

  /** Sender-only snapshot — does not bump the room sequence. */
  sendSnapshot(
    conn: Connection,
    kind: "state" | "joined" = "state",
  ) {
    const seq = this.state.stateVersion ?? 0;
    const state = this.publicStateFor(conn.id);
    if (kind === "joined") {
      this.send(conn, { type: "joined", youId: conn.id, state, seq, resync: true });
      return;
    }
    this.send(conn, { type: "state", youId: conn.id, state, seq, resync: true });
  }

  ensureHost() {
    const current = this.state.players.find((p) => p.isHost);
    const nextId = nextHostId(
      this.state.players,
      {
        hostInGrace: !!(current && this.leaveTimers.has(current.id)),
        hostLastSeenAt: this.state.hostLastSeenAt,
        now: Date.now(),
      },
      isBotId,
    );
    if (!nextId) return;
    if (current?.id === nextId) return;
    const next = this.state.players.find((p) => p.id === nextId);
    if (!next) return;
    this.state.players = this.state.players.map((p) => ({
      ...p,
      isHost: p.id === nextId,
    }));
    this.state.hostLastSeenAt = Date.now();
    this.state.notice = `${next.name} is now host`;
  }

  requireHost(playerId: string): boolean {
    const p = this.state.players.find((x) => x.id === playerId);
    return !!p?.isHost;
  }

  requirePlayer(playerId: string): Player | null {
    const p = this.state.players.find((x) => x.id === playerId);
    if (!p || p.role !== "player") return null;
    return p;
  }

  /** True when this actionId was already successfully processed. */
  seenAction(actionId?: string): boolean {
    if (!actionId) return false;
    return this.state.processedActionIds.includes(actionId);
  }

  /** Record only after a successful handle — failed validation may retry same id. */
  recordAction(actionId?: string) {
    if (!actionId) return;
    if (this.state.processedActionIds.includes(actionId)) return;
    this.state.processedActionIds.push(actionId);
    if (this.state.processedActionIds.length > 200) {
      this.state.processedActionIds = this.state.processedActionIds.slice(-100);
    }
  }

  clearLeaveTimer(playerId: string) {
    const t = this.leaveTimers.get(playerId);
    if (t) {
      clearTimeout(t);
      this.leaveTimers.delete(playerId);
    }
  }

  /**
   * Lobby: drop the player (headcount shrinks).
   * Mid-game: soft-disconnect — keep the seat for rejoin, promote host, and
   * unstick draft / vote / wager / dice waits that depended on them.
   */
  async handlePlayerLeave(playerId: string) {
    const p = this.state.players.find((x) => x.id === playerId);
    if (!p) return;
    // Reconnected during grace — nothing to do.
    if (p.connected) return;

    const wasHost = p.isHost;
    const wasSeated = this.state.seatOrder.includes(playerId);

    if (!this.state.rosterLocked) {
      // Lobby: drop them entirely so the headcount shrinks.
      this.state.players = this.state.players.filter((x) => x.id !== playerId);
    }
    // Mid-game: keep seat + maps so the same id (or name reclaim) can rejoin.

    const prevHostId = this.state.players.find((x) => x.isHost)?.id ?? null;
    this.ensureHost();
    const host = this.state.players.find((x) => x.isHost);
    if (wasHost && host && host.id !== prevHostId) {
      this.state.notice = `${host.name} is now host`;
    } else if (!this.state.rosterLocked) {
      this.state.notice = `${p.name} left`;
    } else {
      this.state.notice = `${p.name} disconnected — seat held for rejoin`;
    }
    bump(this.state);

    // Drop stale ballots / ready flags from the leaver so quorums stay honest.
    delete this.state.topicVotes[playerId];
    delete this.state.humanVotes[playerId];
    delete this.state.bankBeansReady[playerId];
    delete this.state.rematchReady?.[playerId];

    // Unblock phase waits that required the leaver (quorum = connected + grace).
    if (this.state.phase === "TOPIC_SELECTION") {
      const needed = quorumPlayers(this.state, this.leaveTimers).length;
      const quorumIds = new Set(
        quorumPlayers(this.state, this.leaveTimers).map((p) => p.id),
      );
      const votes = Object.keys(this.state.topicVotes).filter((id) =>
        quorumIds.has(id),
      ).length;
      if (needed > 0 && votes >= needed) {
        await this.tallyTopicVotes();
      }
    }

    if (
      (this.state.phase === "DRAFT" || this.state.phase === "CORRECTION") &&
      wasSeated
    ) {
      await this.skipDraftIfCurrentLeft(playerId);
    }

    if (this.state.phase === "VOTING_AND_JUDGING") {
      await this.maybeFinalizeAfterJudge();
    }

    if (this.state.phase === "SCORE_REVEAL") {
      await this.maybeBeginWagersFromReady();
    }

    if (this.state.phase === "WAGER_SELECTION") {
      const needed = quorumPlayers(this.state, this.leaveTimers).length;
      const quorumIds = new Set(
        quorumPlayers(this.state, this.leaveTimers).map((p) => p.id),
      );
      const have = Object.keys(this.state.wagers).filter((id) =>
        quorumIds.has(id),
      ).length;
      if (needed === 0) {
        await this.finalizeWagers();
      } else if (have >= needed) {
        await this.finalizeWagers();
      }
    }

    if (this.state.phase === "DICE" && wasSeated) {
      await this.recoverDiceAfterLeave(playerId);
    }

    // Party drink on ROUND_RESULTS: auto-ack departed targets so the host
    // is not stuck on "Finish the party drink first" until party_resolve.
    if (this.state.phase === "ROUND_RESULTS") {
      await this.ackLowestDrinkAfterLeave(playerId);
    }

    if (this.state.phase === "GAME_RESULTS") {
      await this.maybeRematchFromReady();
    }
  }

  /** Mirror bust-redo leave: departed drink targets count as acknowledged. */
  async ackLowestDrinkAfterLeave(leftId: string) {
    const prompt = this.state.partyPrompt;
    if (
      !prompt ||
      prompt.resolved ||
      prompt.kind !== "lowest_drink" ||
      !prompt.targetPlayerIds.includes(leftId)
    ) {
      return;
    }
    const acked = new Set(prompt.acknowledgedPlayerIds ?? []);
    acked.add(leftId);
    prompt.acknowledgedPlayerIds = [...acked];
    if (prompt.targetPlayerIds.every((t) => acked.has(t))) {
      this.state.partyPrompt = null;
    }
  }

  /** Soft-disconnect: if the disconnected seat is on the clock, miss and advance. */
  async skipDraftIfCurrentLeft(leftId: string) {
    if (this.state.seatOrder.length === 0) {
      this.enterGameResults();
      this.state.notice = "Everyone left — game over";
      return;
    }
    if (this.currentDraftPlayerId() !== leftId) return;
    // Force-miss even if the host had paused the clock — onPickTimeout no-ops
    // while pickPaused, which soft-locked the table on a disconnected seat.
    this.state.pickPaused = false;
    this.state.pickPauseRemainingMs = null;
    await this.clearAlarm();
    await this.forceMissCurrentPick("disconnect");
  }

  /**
   * Host-only draft skip — same advance as disconnect/timeout miss.
   * `turnIndex` must still be the live cursor (before and after clearAlarm)
   * so a late skip cannot steal the next seat after a racing lock_in.
   */
  async handleHostSkipDraft(id: string, turnIndex: number) {
    if (!this.requireHost(id)) throw new Error("Host only");
    if (this.state.phase !== "DRAFT" && this.state.phase !== "CORRECTION") {
      return;
    }
    if (
      !Number.isInteger(turnIndex) ||
      turnIndex < 0 ||
      turnIndex !== this.state.draftCursor
    ) {
      return;
    }
    const pid = this.currentDraftPlayerId();
    if (!pid) return;
    this.state.pickPaused = false;
    this.state.pickPauseRemainingMs = null;
    await this.clearAlarm();
    // Re-validate after await — lock_in may have advanced the cursor.
    if (
      this.state.phase !== "DRAFT" &&
      this.state.phase !== "CORRECTION"
    ) {
      return;
    }
    if (this.state.draftCursor !== turnIndex) return;
    if (this.currentDraftPlayerId() !== pid) return;
    await this.forceMissCurrentPick("host_skip");
  }

  /**
   * Host-only: expire soft-disconnect grace early for one seat.
   * Same recovery as the leave timer — unsticks vote / wager / dice / party waits.
   * Already-expired grace is a no-op (leave recovery already ran).
   */
  async handleHostSkipAway(hostId: string, playerId: string) {
    if (!this.requireHost(hostId)) throw new Error("Host only");
    if (!this.state.rosterLocked) return;
    if (!playerId || hostId === playerId) return;
    const target = this.state.players.find((p) => p.id === playerId);
    if (!target || target.connected || target.role !== "player") return;
    // Past grace → leave already processed; re-running would clobber live dice.
    if (!this.leaveTimers.has(playerId)) return;
    this.clearLeaveTimer(playerId);
    await this.handlePlayerLeave(playerId);
  }

  /**
   * Host-only: force-bank / advance the current dice roller so a stalled
   * turn cannot freeze the table (works for connected AFK or soft-disconnect).
   */
  async handleHostSkipDice(hostId: string, playerId: string) {
    if (!this.requireHost(hostId)) throw new Error("Host only");
    if (this.state.phase !== "DICE") return;
    if (!playerId || this.currentDicePlayerId() !== playerId) return;
    this.state.diceIdlePauseRemainingMs = null;
    await this.clearAlarm();
    // Re-validate after await — roller may have banked / advanced.
    if (this.state.phase !== "DICE") return;
    if (this.currentDicePlayerId() !== playerId) return;
    // Reveal first so Party Mode bust_redo created by reveal is cleared below.
    if (
      this.state.lastDice?.rollerId === playerId &&
      this.state.diceSubphase === "COMMITTED" &&
      !this.state.lastDice.revealed
    ) {
      this.revealCommittedDice();
    }
    const prompt = this.state.partyPrompt;
    if (
      prompt &&
      !prompt.resolved &&
      prompt.kind === "bust_redo" &&
      prompt.targetPlayerIds.includes(playerId)
    ) {
      this.state.partyPrompt = null;
    }
    await this.recoverDiceAfterLeave(playerId);
    if (this.state.phase === "DICE") {
      const name =
        this.state.players.find((p) => p.id === playerId)?.name ?? "Player";
      this.state.notice = `Host skipped ${name}`;
      bump(this.state);
    }
  }

  async recoverDiceAfterLeave(leftId: string) {
    if (this.state.diceActiveIds.length === 0 || this.state.seatOrder.length === 0) {
      await this.clearAlarm();
      await this.beginRoundResults();
      return;
    }
    const currentRoller = this.currentDicePlayerId();
    const otherOwnsLiveRoll =
      currentRoller != null &&
      currentRoller !== leftId &&
      this.state.lastDice?.rollerId === currentRoller &&
      (this.state.diceSubphase === "COMMITTED" ||
        this.state.diceSubphase === "SETTLED");

    // Mid-roll for the leaver — reveal first so a bust cannot become a bank.
    if (
      this.state.lastDice?.rollerId === leftId &&
      (this.state.diceSubphase === "COMMITTED" ||
        this.state.diceSubphase === "SETTLED")
    ) {
      if (!this.state.lastDice.revealed) {
        this.revealCommittedDice();
      }
      // Accept bust-redo after reveal (reveal may have created a fresh prompt).
      const prompt = this.state.partyPrompt;
      if (
        prompt &&
        !prompt.resolved &&
        prompt.kind === "bust_redo" &&
        prompt.targetPlayerIds.includes(leftId)
      ) {
        this.state.partyPrompt = null;
      }
      const busted = this.state.lastDice?.busted === true;
      if (busted) {
        // Bust already removed them from diceActiveIds — do not bank potBefore.
      } else if (this.state.diceActiveIds.includes(leftId)) {
        this.bankPlayer(leftId, "Auto-bank (disconnected)");
      }
      if (
        this.state.diceSubphase === "SETTLED" &&
        this.state.lastDice?.rollerId === leftId
      ) {
        // Clear settle hold ownership for the leaver so the table can advance.
        await this.clearAlarm();
      }
    } else if (this.state.diceActiveIds.includes(leftId)) {
      // Auto-bank disconnected rollers so dice cannot soft-lock on an empty seat.
      this.bankPlayer(leftId, "Auto-bank (disconnected)");
    } else {
      // Bust-redo targeting the leaver (no live roll) — accept the bust.
      const prompt = this.state.partyPrompt;
      if (
        prompt &&
        !prompt.resolved &&
        prompt.kind === "bust_redo" &&
        prompt.targetPlayerIds.includes(leftId)
      ) {
        this.state.partyPrompt = null;
      }
    }

    // Soft-disconnect grace seats still count — same as startDiceTurn (#222).
    // Otherwise a permanent leave while every other roller is mid app-switch
    // ends the table and auto-banks their pots early.
    const onTableActive = this.state.diceActiveIds.filter((id) =>
      this.diceSeatOnTable(id),
    );
    if (onTableActive.length === 0) {
      await this.clearAlarm();
      await this.beginRoundResults();
      return;
    }
    // Another seat owns a live committed/settled roll — bank the leaver only;
    // do not clearAlarm / restart turn (that would erase the outcome).
    if (otherOwnsLiveRoll) {
      bump(this.state);
      return;
    }
    // Still holding a bust-redo for someone else — don't advance seats underneath it.
    if (
      this.state.partyPrompt &&
      !this.state.partyPrompt.resolved &&
      this.state.partyPrompt.kind === "bust_redo"
    ) {
      await this.clearAlarm();
      bump(this.state);
      return;
    }
    await this.clearAlarm();
    await this.startDiceTurn();
  }

  /**
   * Remap a disconnected seat onto a new connection id (name-match rejoin when
   * localStorage was cleared / new tab without adoptPlayerIdForRejoin).
   */
  reclaimSeatId(oldId: string, newId: string, name: string): boolean {
    if (oldId === newId) return false;
    const old = this.state.players.find((p) => p.id === oldId);
    if (!old || old.connected) return false;
    if (this.state.players.some((p) => p.id === newId)) return false;

    old.id = newId;
    old.name = name;
    old.connected = true;
    old.disconnectedAt = null;

    const remapKey = <T extends Record<string, unknown>>(m: T) => {
      if (Object.prototype.hasOwnProperty.call(m, oldId)) {
        (m as Record<string, unknown>)[newId] = m[oldId];
        delete m[oldId];
      }
    };
    remapKey(this.state.wagers as Record<string, unknown>);
    remapKey(this.state.bankBeansReady as Record<string, unknown>);
    remapKey(this.state.rematchReady as Record<string, unknown>);
    remapKey(this.state.earnedThisRound as Record<string, unknown>);
    remapKey(this.state.pots as Record<string, unknown>);
    remapKey(this.state.protectedStones as Record<string, unknown>);
    remapKey(this.state.personalRollCounts as Record<string, unknown>);
    remapKey(this.state.topicVotes as Record<string, unknown>);
    remapKey(this.state.humanVotes as Record<string, unknown>);
    // humanVotes values are target player ids — remap those too, or a
    // ballot for the reclaimed seat evaporates from applyVoteCounts.
    for (const [voter, target] of Object.entries(this.state.humanVotes)) {
      if (target === oldId) this.state.humanVotes[voter] = newId;
    }
    if (this.state.checkpoint?.stones) {
      remapKey(this.state.checkpoint.stones as Record<string, unknown>);
    }

    this.state.seatOrder = this.state.seatOrder.map((id) =>
      id === oldId ? newId : id,
    );
    this.state.diceActiveIds = this.state.diceActiveIds.map((id) =>
      id === oldId ? newId : id,
    );
    this.state.bustedPlayerIdsThisRound = this.state.bustedPlayerIdsThisRound.map(
      (id) => (id === oldId ? newId : id),
    );
    this.state.partyBustRedoUsedIds = this.state.partyBustRedoUsedIds.map((id) =>
      id === oldId ? newId : id,
    );
    if (this.state.partyPrompt) {
      this.state.partyPrompt = {
        ...this.state.partyPrompt,
        targetPlayerIds: this.state.partyPrompt.targetPlayerIds.map((id) =>
          id === oldId ? newId : id,
        ),
        acknowledgedPlayerIds: this.state.partyPrompt.acknowledgedPlayerIds
          ? this.state.partyPrompt.acknowledgedPlayerIds.map((id) =>
              id === oldId ? newId : id,
            )
          : undefined,
      };
    }
    this.state.picks = this.state.picks.map((pk) =>
      pk.playerId === oldId ? { ...pk, playerId: newId } : pk,
    );
    this.state.scores = this.state.scores.map((s) =>
      s.playerId === oldId ? { ...s, playerId: newId } : s,
    );
    this.state.ledger = this.state.ledger.map((e) =>
      e.playerId === oldId ? { ...e, playerId: newId } : e,
    );
    if (this.state.lastDice?.rollerId === oldId) {
      this.state.lastDice = { ...this.state.lastDice, rollerId: newId };
    }
    if (old.seat != null) old.seat = this.state.seatOrder.indexOf(newId);
    this.clearLeaveTimer(oldId);
    this.clearLeaveTimer(newId);
    return true;
  }

  async onConnect(conn: Connection) {
    const playerId = conn.id;
    this.emptySince = null;
    if (this.abandonTimer) {
      clearTimeout(this.abandonTimer);
      this.abandonTimer = null;
    }
    this.startHostCheckLoop();
    // After disconnect grace, /exists is false. Do not revive disconnected
    // seats (or bot-only tables) under a code Create already treats as free.
    if (!this.roomAppearsActive()) {
      await this.recycleInactiveRoom();
      await this.persist();
      this.sendSnapshot(conn);
      return;
    }
    this.clearLeaveTimer(playerId);
    const existing = this.state.players.find((p) => p.id === playerId);
    if (existing) {
      existing.connected = true;
      existing.disconnectedAt = null;
      this.ensureHost();
    }
    // Lost dice_anim (hibernate, stale context, past-deadline setAlarm)
    // used to leave COMMITTED unrevealed forever. Lost settle-hold leaves
    // SETTLED forever (table never returns to READY). Lost dice_idle leaves
    // READY forever (AFK auto-bank never fires). Resolve on every wake.
    const recovered =
      (await this.ensureDiceDeadline()) ||
      (await this.ensureDiceSettleHold()) ||
      (await this.ensureDiceIdle()) ||
      (await this.ensurePickDeadline()) ||
      (await this.ensurePhaseDeadline()) ||
      (await this.ensureWagerDeadline());
    if (existing) {
      await this.persist();
      this.broadcastState();
    } else if (recovered) {
      await this.persist();
      this.broadcastState();
    } else {
      this.sendSnapshot(conn);
    }
  }

  onClose(conn: Connection, _code?: number, _reason?: string, _wasClean?: boolean) {
    void _code;
    void _reason;
    void _wasClean;
    const p = this.state.players.find((x) => x.id === conn.id);
    if (!p) {
      void this.maybeScheduleAbandon();
      return;
    }
    p.connected = false;
    p.disconnectedAt = Date.now();
    // Presence-only: do not bump phaseRevision (that remounted host UI) and
    // do not call ensureHost — a host in grace must stay host. Transfer waits
    // for handlePlayerLeave / checkHostFailover after the grace window.

    // Bank-confirm open clears the idle alarm. Soft-disconnect keeps the seat
    // on the table for grace (#222), so without cancelling confirm the table
    // freezes until grace expires. Re-arm idle so AFK auto-bank can run.
    // Cancel BEFORE persist: a concurrent persist that still sees
    // diceIdlePauseRemainingMs can write pause+idle-alarm, and on wake
    // alarmOwner("dice_idle") is null → mismatch clears the clock (soft-lock).
    const cancelBankConfirm =
      this.state.phase === "DICE" &&
      this.state.diceSubphase === "READY" &&
      this.currentDicePlayerId() === conn.id &&
      this.state.diceIdlePauseRemainingMs != null;
    void (async () => {
      if (cancelBankConfirm) {
        await this.handleBankConfirmCancel(conn.id);
      }
      await this.persist();
      this.broadcastState();
    })();

    // Host always gets the full grace (lobby + mid-game). Other lobby seats
    // still leave immediately so the headcount shrinks.
    const delay = disconnectGraceMs({
      rosterLocked: this.state.rosterLocked,
      isHost: p.isHost,
    });
    this.armLeaveTimer(conn.id, delay);
    void this.maybeScheduleAbandon();
  }

  /** Human-vote quorum: connected seats + soft-disconnect grace (leaveTimers). */
  humanVoteNeededCount(): number {
    if (this.state.seatOrder.length === 2) return 0;
    return quorumPlayers(this.state, this.leaveTimers).length;
  }

  async onAlarm() {
    // Any wake: if the tumble window is over, reveal. Do this before the
    // context check — a stale dice_anim used to clearAlarm() and never land.
    if (await this.recoverOverdueDiceRoll()) {
      await this.persist();
      this.broadcastState();
      this.nudgeBots();
      return;
    }

    const payload = this.alarmPayload;
    if (!payload) {
      if (await this.ensureDiceDeadline()) {
        await this.persist();
        this.broadcastState();
        this.nudgeBots();
        return;
      }
      if (await this.ensureDiceSettleHold()) {
        await this.persist();
        this.broadcastState();
        this.nudgeBots();
        return;
      }
      if (await this.ensureDiceIdle()) {
        await this.persist();
        this.broadcastState();
        this.nudgeBots();
        return;
      }
      if (await this.ensurePickDeadline()) {
        await this.persist();
        this.broadcastState();
        this.nudgeBots();
        return;
      }
      if (await this.ensurePhaseDeadline()) {
        await this.persist();
        this.broadcastState();
        this.nudgeBots();
        return;
      }
      if (await this.ensureWagerDeadline()) {
        await this.persist();
        this.broadcastState();
        this.nudgeBots();
      }
      return;
    }

    if (!payload.context || payload.context !== this.alarmOwner(payload.kind)?.context) {
      if (
        this.state.phase === "DICE" &&
        this.state.diceSubphase === "COMMITTED" &&
        this.state.lastDice &&
        !this.state.lastDice.revealed
      ) {
        await this.ensureDiceDeadline();
        await this.persist();
        return;
      }
      if (
        this.state.phase === "DICE" &&
        this.state.diceSubphase === "SETTLED" &&
        this.state.lastDice?.revealed
      ) {
        await this.ensureDiceSettleHold();
        await this.persist();
        this.broadcastState();
        this.nudgeBots();
        return;
      }
      if (
        this.state.phase === "DICE" &&
        this.state.diceSubphase === "READY" &&
        this.state.diceIdleDeadlineAt != null &&
        this.state.diceIdlePauseRemainingMs === null
      ) {
        const advanced = await this.ensureDiceIdle();
        await this.persist();
        if (advanced) {
          this.broadcastState();
          this.nudgeBots();
        }
        return;
      }
      if (await this.ensurePickDeadline()) {
        await this.persist();
        this.broadcastState();
        this.nudgeBots();
        return;
      }
      if (await this.ensurePhaseDeadline()) {
        await this.persist();
        this.broadcastState();
        this.nudgeBots();
        return;
      }
      if (await this.ensureWagerDeadline()) {
        await this.persist();
        this.broadcastState();
        this.nudgeBots();
        return;
      }
      await this.clearAlarm();
      return;
    }
    if (payload.deadlineAt !== undefined && Date.now() < payload.deadlineAt) {
      // A duplicate/old delivery may arrive after a replacement clock was set.
      // Keep the new deadline; do not consume it or advance that turn early.
      await this.ctx.storage.setAlarm(payload.deadlineAt);
      return;
    }
    this.alarmPayload = null;
    switch (payload.kind) {
      case "phase":
        await this.onPhaseTimeout();
        break;
      case "pick":
        await this.onPickTimeout();
        break;
      case "wager":
        await this.finalizeWagers();
        break;
      case "dice_decision":
        await this.unlockRoll();
        break;
      case "dice_idle":
        await this.autoBankCurrent();
        break;
      case "dice_anim":
        await this.afterDiceAnim();
        break;
      case "dice_settle_hold":
        await this.afterDiceSettleHold();
        break;
      case "host_check":
        await this.checkHostFailover();
        break;
    }
    await this.persist();
    this.broadcastState();
    this.nudgeBots();
  }

  async onMessage(sender: Connection, message: string | ArrayBuffer | ArrayBufferView) {
    if (typeof message !== "string") {
      this.send(sender, { type: "error", message: "Bad message" });
      return;
    }
    let msg: ClientMessage;
    try {
      msg = JSON.parse(message) as ClientMessage;
    } catch {
      this.send(sender, { type: "error", message: "Bad message" });
      return;
    }

    try {
      // Host heartbeat only touches in-memory last-seen — skip persist +
      // N-way broadcast that was waking every phone every ~8s.
      if (msg.type === "ping") {
        this.send(sender, {
          type: "pong",
          t: msg.t,
          serverT: Date.now(),
        });
        const p = this.state.players.find((x) => x.id === sender.id);
        if (p?.isHost) this.state.hostLastSeenAt = Date.now();
        return;
      }
      if (msg.type === "resync") {
        if (
          (await this.ensureDiceDeadline()) ||
          (await this.ensureDiceSettleHold()) ||
          (await this.ensureDiceIdle()) ||
          (await this.ensurePickDeadline()) ||
          (await this.ensurePhaseDeadline()) ||
          (await this.ensureWagerDeadline())
        ) {
          await this.persist();
          this.broadcastState();
        } else {
          this.sendSnapshot(sender);
        }
        return;
      }
      if (msg.type === "host_heartbeat") {
        await this.handle(msg, sender.id, sender);
        return;
      }
      if (this.seenAction(msg.actionId)) {
        // Echo current state to the sender only (dedupe), not the whole room.
        this.sendSnapshot(sender);
        return;
      }
      // No-op detectors: some handlers mutate without bumping phaseRevision
      // (roll, void_topic, …) so compare a gameplay mark — not revision alone.
      // Join is presence-only but still needs a room-wide fanout.
      const markBefore = this.mutationMark();
      await this.handle(msg, sender.id, sender);
      this.recordAction(msg.actionId);
      if (msg.type !== "join" && this.mutationMark() === markBefore) {
        // Burn actionId (already recorded) but don't wake every phone.
        this.sendSnapshot(sender);
        return;
      }
      this.state.stateVersion = (this.state.stateVersion ?? 0) + 1;
      await this.persist();
      this.fanoutState();
      this.nudgeBots();
    } catch (e) {
      // Prefer short game-rule messages; never leak stacks / infra to clients.
      const text = e instanceof Error ? e.message : "Something went wrong — try again";
      const safe =
        !text ||
        text.length > 120 ||
        /partykit|partyserver|stack|TypeError|at\s+\S+|ECONN|JUDGE_SECRET|API_KEY/i.test(
          text,
        )
          ? "Something went wrong — try again"
          : text;
      this.send(sender, { type: "error", message: safe });
    }
  }

  /**
   * Dispatch a ClientMessage as a player id (human connection or bot).
   * Bots use the same handlers humans do — no silent state writes.
   */
  async handle(
    msg: ClientMessage,
    playerId: string,
    sender?: Connection,
  ) {
    const id = playerId;

    switch (msg.type) {
      case "join":
        await this.handleJoin(id, msg.name, msg.role ?? "player", msg.avatarId);
        if (sender) this.sendSnapshot(sender, "joined");
        return;
      case "ping":
      case "resync":
        return;
      case "rename":
        this.handleRename(id, msg.name);
        return;
      case "set_avatar":
        this.handleSetAvatar(id, msg.avatarId);
        return;
      case "host_heartbeat": {
        const p = this.state.players.find((x) => x.id === id);
        if (p?.isHost) this.state.hostLastSeenAt = Date.now();
        return;
      }
      case "update_settings":
        this.handleSettings(id, msg.settings);
        return;
      case "set_topic_rounds":
        this.handleSetTopicRounds(id, msg.rounds);
        return;
      case "start":
        await this.handleStart(id);
        return;
      case "spin_topics":
      case "majority_reroll":
        await this.handleSpinTopics(id, msg.type === "majority_reroll");
        return;
      case "vote_topic":
        await this.handleVoteTopic(id, msg.topicId);
        return;
      case "custom_topic":
        await this.handleCustomTopic(id, msg.text, msg.scope, msg.scopeBoundary);
        return;
      case "lock_in":
        await this.handleLockIn(id, msg.text);
        return;
      case "host_pause":
        await this.handlePause(id);
        return;
      case "host_resume":
        await this.handleResume(id);
        return;
      case "host_extend":
        await this.handleExtend(id);
        return;
      case "host_correct":
        await this.handleCorrect(id, msg.turnIndex, msg.reason);
        return;
      case "host_skip_draft":
        await this.handleHostSkipDraft(id, msg.turnIndex);
        return;
      case "host_skip_away":
        await this.handleHostSkipAway(id, msg.playerId);
        return;
      case "host_skip_dice":
        await this.handleHostSkipDice(id, msg.playerId);
        return;
      case "submit_vote":
        await this.handleVote(id, msg.targetPlayerId);
        return;
      case "submit_ai_judgments":
        // Reject client-authored AI scores — judging is server-authoritative.
        throw new Error("AI judging is server-side only");
      case "submit_wager":
        await this.handleWager(id, msg.amount);
        return;
      case "roll":
        await this.handleRoll(id);
        return;
      case "pull_out":
        await this.handlePullOut(id);
        return;
      case "bank_confirm_open":
        await this.handleBankConfirmOpen(id);
        return;
      case "bank_confirm_cancel":
        await this.handleBankConfirmCancel(id);
        return;
      case "party_resolve":
        await this.handlePartyResolve(id, msg.choice);
        return;
      case "skip_review":
        await this.handleSkipReview(id);
        return;
      case "next_topic":
        await this.handleNextTopic(id);
        return;
      case "end_game":
        await this.handleEndGame(id);
        return;
      case "play_again":
        await this.handlePlayAgain(id);
        return;
      case "void_topic":
        this.handleVoidTopic(id);
        return;
      case "bank_the_beans":
        await this.handleBankTheBeans(id);
        return;
      case "advance":
        await this.handleAdvance(id);
        return;
      case "dice_ready_ack":
        return;
      case "remove_player":
        this.handleRemovePlayer(id, msg.playerId);
        return;
      case "admin_spawn_bots":
        await this.handleAdminSpawnBots(id, msg.pin, msg.count, msg.fast);
        return;
      case "admin_jump_phase":
        await this.handleAdminJumpPhase(id, msg.pin, msg.phase);
        return;
      default:
        throw new Error("Unknown action");
    }
  }

  /** Shared nickname rules for join + lobby rename. */
  cleanNickname(name: string): string {
    return name.trim().slice(0, 18);
  }

  assertNicknameAvailable(clean: string, exceptId?: string) {
    if (!clean) throw new Error("Enter a nickname");
    const needle = clean.toLowerCase();
    const taken = this.state.players.some(
      (p) =>
        p.id !== exceptId &&
        p.role === "player" &&
        p.name.trim().toLowerCase() === needle,
    );
    if (taken) throw new Error("Name taken — pick another");
  }

  /**
   * Lobby-only rename. Same id / host / seat; rejects empty + duplicates.
   * Locked once the game starts (rosterLocked), including rematch until LOBBY.
   */
  handleRename(id: string, name: string) {
    if (this.state.rosterLocked || this.state.phase !== "LOBBY") {
      throw new Error("Can't rename after the game starts");
    }
    const me = this.state.players.find((p) => p.id === id);
    if (!me) throw new Error("Join first");
    if (me.role !== "player") throw new Error("Spectators can't rename");
    const clean = this.cleanNickname(name);
    this.assertNicknameAvailable(clean, id);
    if (me.name === clean) return;
    me.name = clean;
    bump(this.state);
  }

  handleSetAvatar(id: string, avatarId: string) {
    const me = this.state.players.find((p) => p.id === id);
    if (!me) throw new Error("Join first");
    const next = normalizeAvatarId(avatarId, id);
    if (me.avatarId === next) return;
    me.avatarId = next;
    bump(this.state);
  }

  async handleJoin(
    id: string,
    name: string,
    role: "player" | "spectator",
    avatarId?: string,
  ) {
    // Belt-and-suspenders with onConnect: a join into an /exists:false room
    // must start a fresh lobby (Create reuses these codes).
    if (await this.recycleInactiveRoom()) {
      await this.persist();
    }

    const clean = this.cleanNickname(name);
    if (!clean) throw new Error("Enter a nickname");
    const avatar = normalizeAvatarId(avatarId, id);

    this.clearLeaveTimer(id);
    const existing = this.state.players.find((p) => p.id === id);
    if (existing) {
      // Reconnect / re-join with same id — allow a nickname update in lobby only.
      if (
        !this.state.rosterLocked &&
        existing.role === "player" &&
        clean.toLowerCase() !== existing.name.trim().toLowerCase()
      ) {
        this.assertNicknameAvailable(clean, id);
      }
      existing.name = clean;
      existing.connected = true;
      existing.disconnectedAt = null;
      existing.avatarId = avatar;
      this.ensureHost();
      return;
    }

    // Mid-game rejoin: reclaim a disconnected seat with the same nickname when
    // the client could not restore the prior PartySocket id.
    if (role === "player" && this.state.rosterLocked) {
      const needle = clean.toLowerCase();
      const orphans = this.state.players.filter(
        (p) =>
          p.role === "player" &&
          !p.connected &&
          this.state.seatOrder.includes(p.id) &&
          p.name.trim().toLowerCase() === needle,
      );
      if (orphans.length === 1) {
        const orphan = orphans[0]!;
        if (this.reclaimSeatId(orphan.id, id, clean)) {
          this.ensureHost();
          this.state.notice = `${clean} rejoined`;
          return;
        }
      } else if (orphans.length > 1) {
        throw new Error("Name ambiguous — rejoin from the same device");
      }
      // Late join → spectator until next game
      role = "spectator";
      this.state.notice = `${clean} joined as spectator (roster locked)`;
    }

    // Lobby: reject duplicate display names (case-insensitive).
    if (role === "player" && !this.state.rosterLocked) {
      this.assertNicknameAvailable(clean);
    }

    const playerCount = this.state.players.filter((p) => p.role === "player")
      .length;
    if (role === "player" && playerCount >= RULES.maxPlayers) {
      role = "spectator";
      this.state.notice = "Room full — joined as spectator";
    }

    const isFirst =
      this.state.players.filter((p) => p.role === "player").length === 0 &&
      role === "player";

    const player: Player = {
      id,
      name: clean,
      stones: RULES.startBalance,
      connected: true,
      disconnectedAt: null,
      isHost: isFirst,
      role,
      seat: null,
      joinedAt: Date.now(),
      avatarId: avatar,
    };
    this.state.players.push(player);
    if (isFirst) this.state.hostLastSeenAt = Date.now();
  }

  /**
   * Lobby-only: drop a duplicate / accidental seat from the player list.
   * The client clears its saved membership. A deliberate join is still allowed.
   */
  handleRemovePlayer(hostId: string, targetId: string) {
    if (!this.requireHost(hostId)) throw new Error("Host only");
    if (this.state.rosterLocked) throw new Error("Game already started");
    if (targetId === hostId) throw new Error("Host cannot remove themselves");
    const target = this.state.players.find((p) => p.id === targetId);
    if (!target) throw new Error("Player not found");
    this.clearLeaveTimer(targetId);
    this.state.players = this.state.players.filter((p) => p.id !== targetId);
    this.state.notice = `${target.name} was removed from the lobby`;
    bump(this.state);
    // Notify the removed connection if still open.
    for (const conn of this.getConnections()) {
      if (conn.id === targetId) {
        this.send(conn, {
          type: "error",
          code: "REMOVED_FROM_LOBBY",
          message: "You were removed from the lobby. Tap Join game to return.",
        });
      }
    }
  }

  handleSettings(id: string, partial: Partial<HostSettings>) {
    if (!this.requireHost(id)) throw new Error("Host only");
    if (this.state.phase === "LOBBY") {
      const prevParty = this.state.settings.partyMode;
      const prevVibe = this.state.settings.topicVibe;
      const prevJson = JSON.stringify(this.state.settings);
      this.state.settings = { ...this.state.settings, ...partial };
      this.state.settings.topicVibe = migrateTopicVibe(
        this.state.settings.topicVibe,
      );
      // Bump on any real settings mutation so no-op fanout skip stays correct
      // (scopeMix etc.) and gesture keys rotate for party/vibe reselects.
      if (
        prevJson !== JSON.stringify(this.state.settings) ||
        prevParty !== this.state.settings.partyMode ||
        prevVibe !== this.state.settings.topicVibe
      ) {
        bump(this.state);
      }
      return;
    }

    const vibeOk =
      partial.topicVibe === "all" ||
      partial.topicVibe === "basic" ||
      partial.topicVibe === "sports" ||
      partial.topicVibe === "animals" ||
      partial.topicVibe === "geography";
    const partyTouch =
      typeof partial.partyMode === "boolean" &&
      canHostUpdatePartyMode(this.state.phase);
    const vibeTouch = vibeOk && canHostUpdateTopicVibe(this.state.phase);

    // Party Mode is writable in every phase; vibes only in pick/between-topic.
    // Anything else mid-play stays locked (e.g. scopeMix).
    if (!partyTouch && !vibeTouch) {
      throw new Error("Settings locked during play");
    }

    let changed = false;

    if (partyTouch && this.state.settings.partyMode !== partial.partyMode) {
      this.state.settings.partyMode = partial.partyMode!;
      changed = true;
    }

    if (vibeTouch) {
      const prev = this.state.settings.topicVibe ?? "all";
      if (prev !== partial.topicVibe) {
        this.state.settings.topicVibe = partial.topicVibe!;
        changed = true;
        // Vibes while picking a topic re-spin the shortlist.
        if (this.state.phase === "TOPIC_SELECTION") {
          this.state.topicVotes = {};
          this.spinShortlist();
          this.state.phaseDeadlineAt = null;
        }
      }
    }

    // Bump so Off→On→Off→On (or vibe A→B→A) clears burned actionIds.
    // Client keys are update_settings:${rev}:${vibe}:${party}.
    // Does not change phase / timers / dice — only phaseRevision.
    if (changed) bump(this.state);
  }

  /**
   * Host sets 3–6 rounds (lobby first-topic or mid-game).
   * Cannot go below the current round; end-of-game uses the new total.
   */
  handleSetTopicRounds(id: string, rounds: number) {
    if (!this.requireHost(id)) throw new Error("Host only");
    const n = Math.floor(Number(rounds));
    if (
      !canHostSetTopicRounds({
        phase: this.state.phase,
        topicRound: this.state.topicRound,
        rounds: n,
      })
    ) {
      throw new Error("Rounds locked");
    }
    if (this.state.configuredTopicRounds === n) return;
    this.state.configuredTopicRounds = n;
    this.state.notice = `Host changed game to ${n} rounds`;
    // Bump so re-tapping a prior round chip after another gets a fresh actionId.
    bump(this.state);
  }

  async handleStart(id: string) {
    if (!this.requireHost(id)) throw new Error("Host only");
    if (this.state.phase !== "LOBBY") throw new Error("Already started");
    // Drop disconnected lobby ghosts before locking seats (Start×leave race).
    this.state.players = this.state.players.filter(
      (p) => p.role !== "player" || p.connected || isBotId(p.id),
    );
    const hopeful = this.state.players.filter(
      (p) => p.role === "player" && (p.connected || isBotId(p.id)),
    );
    if (hopeful.length < RULES.minPlayers) {
      throw new Error(`Need ${RULES.minPlayers}–${RULES.maxPlayers} players`);
    }
    if (hopeful.length > RULES.maxPlayers) {
      throw new Error("Too many players");
    }

    // Lock roster + assign seats (crypto Fisher–Yates — no join/host bias).
    const shuffled = fisherYatesShuffle(hopeful);
    this.state.players = this.state.players.map((p) => {
      if (p.role !== "player") return { ...p, seat: null };
      const idx = shuffled.findIndex((s) => s.id === p.id);
      return { ...p, seat: idx };
    });
    this.state.seatOrder = shuffled.map((p) => p.id);
    this.state.rosterLocked = true;
    this.state.starterOffset = 0;
    this.state.topicRound = 0;
    this.state.configuredTopicRounds = topicRoundsForPlayerCount(shuffled.length);
    this.state.usedTopicIds = [];
    this.state.seenTopicIds = [];
    this.state.checkpoint = {
      stones: Object.fromEntries(
        seatedPlayers(this.state).map((p) => [p.id, p.stones]),
      ),
      topicRound: 0,
    };
    bump(this.state);
    await this.beginTopicSelection();
  }

  async beginTopicSelection() {
    this.state.phase = "TOPIC_SELECTION";
    this.state.topicVotes = {};
    this.state.selectedTopic = null;
    this.state.topicRerollsUsed = 0;
    this.state.scores = [];
    this.state.scoresLocked = false;
    this.state.judgeStatus = "idle";
    this.state.judgeJobId = null;
    this.state.judgeNotice = null;
    this.state.honorableMentionsRanked = [];
    this.state.earnedThisRound = {};
    this.state.wagers = {};
    this.state.humanVotes = {};
    this.state.picks = [];
    this.state.takenNormalized = [];
    this.state.draftCursor = 0;
    this.state.notice = null;
    bump(this.state);
    this.spinShortlist();
    // No topic timer — players pick calmly; advances when all have voted.
    this.state.phaseDeadlineAt = null;
    await this.clearAlarm();
  }

  spinShortlist() {
    const count = topicShortlistCount();
    if (!Array.isArray(this.state.seenTopicIds)) {
      this.state.seenTopicIds = [];
    }
    // Soft-exclude locked + already-shown topics so rerolls feel fresh.
    // Hard-exclude locked (used) topics so a room never replays a topic mid-game,
    // even after soft history is exhausted (big rooms / 6 rounds / vibe filters).
    const used = this.state.usedTopicIds;
    const softExclude = [
      ...new Set([...used, ...this.state.seenTopicIds]),
    ];
    const vibe = this.state.settings.topicVibe ?? "all";
    let pool = pickRandomTopics(count * 3, softExclude, Math.random, used, vibe);
    if (pool.length < count) {
      // Soft history exhausted — keep locked topics out, reshuffle the rest.
      this.state.seenTopicIds = [...used];
      pool = pickRandomTopics(count * 3, used, Math.random, used, vibe);
    }
    const mix = this.state.settings.scopeMix.filter((s) => s !== "custom");
    if (mix.length > 0) {
      const filtered = pool.filter((t) => mix.includes(t.scope));
      if (filtered.length >= count) pool = filtered;
    }
    const picked = pool.slice(0, count);
    for (const t of picked) {
      if (!this.state.seenTopicIds.includes(t.id)) {
        this.state.seenTopicIds.push(t.id);
      }
    }
    this.state.topicOptions = picked.map((t) => ({
      id: t.id,
      text: t.text,
      scope: t.scope,
      scopeBoundary: sanitizeScopeBoundary(t.text, t.scopeBoundary),
    }));
    this.state.topicVotes = {};
  }

  async handleSpinTopics(id: string, isReroll: boolean) {
    // Host can spin anytime; any seated player may reroll as needed (unlimited).
    if (!isReroll && !this.requireHost(id)) throw new Error("Host only");
    if (isReroll && !this.requirePlayer(id)) throw new Error("Players only");
    if (this.state.phase !== "TOPIC_SELECTION") throw new Error("Wrong phase");
    if (isReroll) {
      this.state.topicRerollsUsed += 1;
    }
    this.spinShortlist();
    bump(this.state);
    // Reroll does not start a countdown either.
    this.state.phaseDeadlineAt = null;
    await this.clearAlarm();
  }

  async handleCustomTopic(
    id: string,
    text: string,
    scope: TopicScope,
    scopeBoundary: string,
  ) {
    if (!this.requireHost(id)) throw new Error("Host only");
    if (this.state.phase !== "TOPIC_SELECTION") throw new Error("Wrong phase");
    const clean = text.trim().slice(0, 80);
    if (clean.length < 3) throw new Error("Topic too short");
    const rawBoundary = (scopeBoundary || "Host custom topic.").slice(0, 160);
    const option: TopicOption = {
      id: `custom-${Date.now()}`,
      text: clean,
      scope: scope === "custom" ? "everyday" : scope,
      scopeBoundary: sanitizeScopeBoundary(clean, rawBoundary),
      isCustom: true,
    };
    this.state.topicOptions = [option];
    this.state.selectedTopic = option;
    await this.lockTopic(option);
  }

  async handleVoteTopic(id: string, topicId: string) {
    if (!this.requirePlayer(id)) throw new Error("Players only");
    if (this.state.phase !== "TOPIC_SELECTION") throw new Error("Wrong phase");
    if (!this.state.topicOptions.some((t) => t.id === topicId)) {
      throw new Error("Invalid topic");
    }
    if (this.state.topicVotes[id] === topicId) return;
    this.state.topicVotes[id] = topicId;
    // Bump so clients clear gestureIds — re-selecting a prior topic
    // (A→B→A) must not reuse a burned vote_topic:${rev}:${id} actionId.
    bump(this.state);
    const needed = quorumPlayers(this.state, this.leaveTimers).length;
    const quorumIds = new Set(
      quorumPlayers(this.state, this.leaveTimers).map((p) => p.id),
    );
    const votes = Object.keys(this.state.topicVotes).filter((vid) =>
      quorumIds.has(vid),
    ).length;
    if (votes >= needed && needed > 0) {
      await this.tallyTopicVotes();
    }
  }

  async tallyTopicVotes() {
    const counts = new Map<string, number>();
    for (const tid of Object.values(this.state.topicVotes)) {
      counts.set(tid, (counts.get(tid) ?? 0) + 1);
    }
    let best = 0;
    for (const c of counts.values()) best = Math.max(best, c);
    const tied = [...counts.entries()]
      .filter(([, c]) => c === best)
      .map(([id]) => id);
    const winnerId =
      tied[Math.floor(Math.random() * tied.length)] ??
      this.state.topicOptions[0]?.id;
    const option =
      this.state.topicOptions.find((t) => t.id === winnerId) ??
      this.state.topicOptions[0];
    if (!option) throw new Error("No topics");
    await this.lockTopic(option);
  }

  async lockTopic(option: TopicOption) {
    this.state.selectedTopic = option;
    if (!option.isCustom) {
      this.state.usedTopicIds.push(option.id);
    }
    this.state.checkpoint = {
      stones: Object.fromEntries(
        seatedPlayers(this.state).map((p) => [p.id, p.stones]),
      ),
      topicRound: this.state.topicRound,
    };
    // Players type their own answers — no shared suggestion catalog.
    this.state.draftOptions = [];
    this.state.draftOptionsStatus = "idle";
    this.state.draftOptionsJobId = null;
    // Fresh topic — hide any prior round's AI top answers until voting ends.
    this.state.honorableMentionsRanked = [];
    bump(this.state);
    // Topic locked → straight into draft (no prep countdown).
    await this.beginDraft();
  }

  async beginDraft() {
    const n = this.state.seatOrder.length;
    this.state.draftOrder = snakeDraftOrder(n, RULES.picksPerPlayer, this.state.starterOffset);
    this.state.draftCursor = 0;
    this.state.picks = [];
    this.state.takenNormalized = [];
    this.state.phase = "DRAFT";
    this.state.pickPaused = false;
    bump(this.state);
    await this.startPickClock();
  }

  currentDraftPlayerId(): string | null {
    const seatIdx = this.state.draftOrder[this.state.draftCursor];
    if (seatIdx === undefined) return null;
    return this.state.seatOrder[seatIdx] ?? null;
  }

  /** True when a mid-game seat is offline and past soft-disconnect grace. */
  seatPastDisconnectGrace(playerId: string): boolean {
    const p = this.state.players.find((x) => x.id === playerId);
    if (!p || p.connected) return false;
    return !this.leaveTimers.has(playerId);
  }

  /**
   * If the seat on the clock is already past disconnect grace, fill a
   * skipped placeholder immediately instead of waiting out the pick clock.
   */
  async skipAwaySeatIfCurrent(): Promise<boolean> {
    if (this.state.phase !== "DRAFT" && this.state.phase !== "CORRECTION") {
      return false;
    }
    const pid = this.currentDraftPlayerId();
    if (!pid || !this.seatPastDisconnectGrace(pid)) return false;
    this.state.pickPaused = false;
    this.state.pickPauseRemainingMs = null;
    await this.clearAlarm();
    await this.forceMissCurrentPick("disconnect");
    return true;
  }

  async startPickClock() {
    if (await this.skipAwaySeatIfCurrent()) return;
    // Stamp when this seat became current — clients + lock_in share the
    // entry guard so a late “Stash it” tap cannot race into an accidental lock.
    this.state.draftTurnStartedAt = Date.now();
    this.state.pickDeadlineAt =
      Date.now() + (RULES.pickClockSeconds + RULES.pickGraceSeconds) * 1000;
    await this.setAlarmAt(this.state.pickDeadlineAt, {
      kind: "pick",
      revision: this.state.phaseRevision,
    });
  }

  async handleLockIn(id: string, text: string) {
    if (
      this.state.phase !== "DRAFT" &&
      this.state.phase !== "CORRECTION"
    ) {
      throw new Error("Not drafting");
    }
    if (this.state.pickPaused) throw new Error("Clock paused");
    const expected = this.currentDraftPlayerId();
    if (expected !== id) throw new Error("Not your turn");
    const clean = text.trim().slice(0, 48);
    if (clean.length < 1) throw new Error("Enter a pick");
    const norm = normalizePick(clean);
    if (this.state.takenNormalized.includes(norm)) {
      throw new Error("Already taken");
    }

    if (this.state.phase === "CORRECTION") {
      await this.applyCorrectionLockIn(id, clean);
      return;
    }

    // Server-authoritative stash/entry guard — reject early lock_in so a
    // client that flipped to “my turn” mid-tap cannot commit by accident.
    // Private stash never reaches the server; the client parks the text.
    // Bots skip the guard (fastBots fires in ~20–120ms; no stash UI).
    if (
      !isBotId(id) &&
      this.state.draftTurnStartedAt != null &&
      Date.now() - this.state.draftTurnStartedAt < RULES.draftTurnEntryGuardMs
    ) {
      throw new Error("Turn just started");
    }

    // Normal draft — never overwrite an already-filled turn; never exceed 4.
    if (this.state.picks.some((p) => p.turnIndex === this.state.draftCursor)) {
      throw new Error("Slot already filled");
    }
    if (rosterFull(this.state.picks, id)) {
      throw new Error("Roster full");
    }

    const pickIndex = this.state.picks.filter((p) => p.playerId === id).length;
    this.state.picks = upsertDraftPick(this.state.picks, {
      playerId: id,
      text: clean,
      pickIndex,
      turnIndex: this.state.draftCursor,
    });
    this.state.takenNormalized = takenFromPicks(
      this.state.picks,
      normalizePick,
    );
    this.state.draftCursor += 1;
    bump(this.state);

    if (this.state.draftCursor >= this.state.draftOrder.length) {
      await this.beginReview();
    } else {
      await this.startPickClock();
    }
  }

  /** Replace the corrected slot, then resume prior draft cursor or REVIEW. */
  async applyCorrectionLockIn(id: string, clean: string) {
    const turnIndex = Number(this.state.correctionTargetPickId);
    if (!Number.isInteger(turnIndex) || turnIndex < 0) {
      throw new Error("No redo target");
    }
    const pickIndex =
      this.state.correctionPickIndex ??
      Math.min(
        this.state.picks.filter((p) => p.playerId === id).length,
        RULES.picksPerPlayer - 1,
      );

    this.state.picks = upsertDraftPick(this.state.picks, {
      playerId: id,
      text: clean,
      pickIndex,
      turnIndex,
    });
    this.state.takenNormalized = takenFromPicks(
      this.state.picks,
      normalizePick,
    );

    const resumeCursor =
      this.state.correctionResumeCursor ?? this.state.draftOrder.length;
    const returnPhase = this.state.correctionReturnPhase ?? "REVIEW";

    this.state.correctionReason = null;
    this.state.correctionTargetPickId = null;
    this.state.correctionPickIndex = null;
    this.state.correctionResumeCursor = null;
    this.state.correctionReturnPhase = null;

    if (
      returnPhase === "DRAFT" &&
      resumeCursor < this.state.draftOrder.length
    ) {
      this.state.phase = "DRAFT";
      this.state.draftCursor = resumeCursor;
      bump(this.state);
      await this.startPickClock();
      return;
    }

    this.state.draftCursor = this.state.draftOrder.length;
    bump(this.state);
    await this.beginReview();
  }

  async onPickTimeout() {
    if (this.state.pickPaused) return;
    await this.forceMissCurrentPick("timeout");
  }

  /**
   * Place a placeholder pick for the current draft/correction seat and advance.
   * Fair scoring: a real pick slot is required; we use a clear skipped/missed
   * label rather than inventing content. Idempotent vs lock_in races.
   */
  async forceMissCurrentPick(
    reason: "timeout" | "disconnect" | "host_skip",
  ) {
    if (this.state.phase !== "DRAFT" && this.state.phase !== "CORRECTION") return;
    const pid = this.currentDraftPlayerId();
    if (!pid) return;
    const name =
      this.state.players.find((p) => p.id === pid)?.name ?? "player";

    if (this.state.phase === "CORRECTION") {
      const miss =
        reason === "timeout"
          ? `Missed pick (${(this.state.correctionPickIndex ?? 0) + 1})`
          : reason === "host_skip"
            ? "Skipped"
            : "Skipped (away)";
      await this.applyCorrectionLockIn(pid, miss);
      this.state.notice =
        reason === "timeout"
          ? `Clock expired — missed redo for ${name}`
          : reason === "host_skip"
            ? `Host skipped ${name}'s redo`
            : `${name} disconnected — redo skipped`;
      await this.persist();
      return;
    }

    // Never append past 4 or overwrite a filled turn (lock_in race).
    if (
      this.state.picks.some((p) => p.turnIndex === this.state.draftCursor) ||
      rosterFull(this.state.picks, pid)
    ) {
      this.state.draftCursor += 1;
      bump(this.state);
      if (this.state.draftCursor >= this.state.draftOrder.length) {
        await this.beginReview();
      } else {
        await this.startPickClock();
        await this.persist();
      }
      return;
    }

    const miss =
      reason === "timeout"
        ? `Missed pick (${this.state.draftCursor + 1})`
        : reason === "host_skip"
          ? "Skipped"
          : "Skipped (away)";
    const pickIndex = this.state.picks.filter((p) => p.playerId === pid).length;
    this.state.picks = upsertDraftPick(this.state.picks, {
      playerId: pid,
      text: miss,
      pickIndex,
      turnIndex: this.state.draftCursor,
    });
    this.state.takenNormalized = takenFromPicks(
      this.state.picks,
      normalizePick,
    );
    this.state.notice =
      reason === "timeout"
        ? `Clock expired — missed pick for ${name}`
        : reason === "host_skip"
          ? `Host skipped ${name}`
          : `${name} disconnected — pick skipped`;
    this.state.draftCursor += 1;
    bump(this.state);
    if (this.state.draftCursor >= this.state.draftOrder.length) {
      await this.beginReview();
    } else {
      await this.startPickClock();
      await this.persist();
    }
  }

  async handlePause(id: string) {
    if (!this.requireHost(id)) throw new Error("Host only");
    if (this.state.phase !== "DRAFT" && this.state.phase !== "CORRECTION") {
      throw new Error("Wrong phase");
    }
    if (this.state.pickPaused) return;
    this.state.pickPaused = true;
    if (this.state.pickDeadlineAt) {
      this.state.pickPauseRemainingMs = Math.max(
        0,
        this.state.pickDeadlineAt - Date.now(),
      );
    }
    // Bump so a later Resume/Pause/Extend tap gets a fresh actionId.
    // These handlers do not otherwise advance phaseRevision, so a bare
    // `host_pause:${rev}` key would burn and eat the next host clock tap.
    bump(this.state);
    // Must await: a fire-and-forget clearAlarm can finish after a fast
    // host_resume setAlarmAt and wipe the resumed draft clock.
    await this.clearAlarm();
  }

  async handleResume(id: string) {
    if (!this.requireHost(id)) throw new Error("Host only");
    if (!this.state.pickPaused) return;
    this.state.pickPaused = false;
    const rem = this.state.pickPauseRemainingMs ?? RULES.pickClockSeconds * 1000;
    this.state.pickDeadlineAt = Date.now() + rem;
    this.state.pickPauseRemainingMs = null;
    bump(this.state);
    await this.setAlarmAt(this.state.pickDeadlineAt, {
      kind: "pick",
      revision: this.state.phaseRevision,
    });
  }

  async handleExtend(id: string) {
    if (!this.requireHost(id)) throw new Error("Host only");
    if (!this.state.pickDeadlineAt) return;
    this.state.pickDeadlineAt += RULES.hostExtendSeconds * 1000;
    bump(this.state);
    if (!this.state.pickPaused) {
      await this.setAlarmAt(this.state.pickDeadlineAt, {
        kind: "pick",
        revision: this.state.phaseRevision,
      });
    } else if (this.state.pickPauseRemainingMs != null) {
      this.state.pickPauseRemainingMs += RULES.hostExtendSeconds * 1000;
    }
  }

  async handleCorrect(
    id: string,
    turnIndex: number,
    reason: "duplicate" | "invalid",
  ) {
    if (!this.requireHost(id)) throw new Error("Host only");
    if (this.state.phase === "CORRECTION") {
      throw new Error("Finish the current redo first");
    }
    if (this.state.scoresLocked) {
      throw new Error("Scores locked — finish the round");
    }
    const pick = this.state.picks.find((p) => p.turnIndex === turnIndex);
    if (!pick) throw new Error("Pick not found");

    const priorPhase = this.state.phase;
    const priorCursor = this.state.draftCursor;

    // Remove only this turn's pick (keep the player's other slots intact).
    this.state.picks = this.state.picks.filter((p) => p.turnIndex !== turnIndex);
    this.state.takenNormalized = takenFromPicks(
      this.state.picks,
      normalizePick,
    );

    if (
      priorPhase === "VOTING_AND_JUDGING" ||
      priorPhase === "REVIEW" ||
      Object.keys(this.state.humanVotes).length > 0
    ) {
      this.state.humanVotes = {};
      this.state.scores = [];
      this.state.scoresLocked = false;
      this.state.honorableMentionsRanked = [];
      // Invalidate any in-flight /api/judge so a late success cannot apply
      // scores (or finalize) after we've left voting for a redo.
      if (this.state.judgeJobId) {
        this.state.judgeJobId = `${this.state.judgeJobId}:corrected`;
      }
      this.state.judgeStatus = "idle";
      this.state.judgeNotice = null;
      this.state.phaseDeadlineAt = null;
    }

    const draftStillOpen =
      priorPhase === "DRAFT" && priorCursor < this.state.draftOrder.length;

    this.state.phase = "CORRECTION";
    this.state.correctionReason = reason;
    this.state.correctionTargetPickId = String(turnIndex);
    this.state.correctionPickIndex = pick.pickIndex;
    this.state.correctionResumeCursor = draftStillOpen
      ? priorCursor
      : this.state.draftOrder.length;
    this.state.correctionReturnPhase = draftStillOpen ? "DRAFT" : "REVIEW";
    this.state.draftCursor = turnIndex;
    bump(this.state);
    this.state.pickPaused = false;
    await this.startPickClock();
  }

  async beginReview() {
    // Idempotent — last-slot disconnect miss + lock_in must not double-arm.
    if (
      this.state.phase === "REVIEW" ||
      this.state.phase === "VOTING_AND_JUDGING" ||
      this.state.phase === "SCORE_REVEAL" ||
      this.state.phase === "WAGER_SELECTION" ||
      this.state.phase === "DICE" ||
      this.state.phase === "ROUND_RESULTS" ||
      this.state.phase === "GAME_RESULTS"
    ) {
      return;
    }
    // Short “Everyone’s in!” beat (or legacy skim when reviewSeconds > 0),
    // then phase alarm → beginVoting. Server-authoritative so all clients
    // advance together; does not depend on the last picker staying connected.
    const holdMs =
      RULES.reviewSeconds > 0
        ? RULES.reviewSeconds * 1000
        : RULES.draftCompleteHoldMs;
    this.state.phase = "REVIEW";
    this.state.draftTurnStartedAt = null;
    this.state.pickDeadlineAt = null;
    this.state.phaseDeadlineAt = Date.now() + holdMs;
    bump(this.state);
    await this.setAlarmAt(this.state.phaseDeadlineAt, {
      kind: "phase",
      revision: this.state.phaseRevision,
    });
  }

  async handleSkipReview(id: string) {
    if (!this.requireHost(id)) throw new Error("Host only");
    if (this.state.phase !== "REVIEW") return;
    await this.beginVoting();
  }

  async beginVoting() {
    // Idempotent — host skip_review + phase alarm must not double-start judge.
    if (
      this.state.phase === "VOTING_AND_JUDGING" ||
      this.state.phase === "SCORE_REVEAL" ||
      this.state.phase === "WAGER_SELECTION" ||
      this.state.phase === "DICE" ||
      this.state.phase === "ROUND_RESULTS" ||
      this.state.phase === "GAME_RESULTS"
    ) {
      return;
    }
    this.state.phase = "VOTING_AND_JUDGING";
    this.state.humanVotes = {};
    this.state.scores = [];
    this.state.scoresLocked = false;
    this.state.bankBeansReady = {};
    this.state.honorableMentionsRanked = [];
    this.state.judgeStatus = "pending";
    this.state.judgeNotice = null;
    this.state.judgeJobId = `judge-${this.state.topicRound}-${this.state.phaseRevision + 1}`;
    this.state.phaseDeadlineAt = Date.now() + RULES.humanVoteSeconds * 1000;
    bump(this.state);
    await this.setAlarmAt(this.state.phaseDeadlineAt, {
      kind: "phase",
      revision: this.state.phaseRevision,
    });
    // Fire-and-forget trusted judging job (does not block votes)
    void this.runJudgingJob(this.state.judgeJobId);
  }

  async runJudgingJob(jobId: string) {
    const topic = this.state.selectedTopic;
    if (!topic) {
      await this.applyJudgeFallback(jobId, "No topic — neutral award.", {
        fallbackReason: "invalid_output",
      });
      return;
    }
    const picksByPlayer: Record<string, string[]> = {};
    for (const pid of this.state.seatOrder) {
      picksByPlayer[pid] = this.state.picks
        .filter((pk) => pk.playerId === pid)
        .sort((a, b) => a.pickIndex - b.pickIndex)
        .map((pk) => pk.text);
    }
    const rosters = buildAnonymousRosters(this.state.seatOrder, picksByPlayer);
    const payload = judgeRequestPayload(
      topic.text,
      topic.scopeBoundary,
      rosters,
    );

    const env = this.env;
    const judgeBase =
      env.JUDGE_URL?.replace(/\/$/, "") ||
      env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
      "https://beans-web.beans-lwagner.workers.dev";

    const startedAt = Date.now();
    const totalBudgetMs = RULES.judgeTimeoutMs;
    const maxAttempts = Math.max(1, RULES.judgeMaxAttempts);
    type JudgeMeta = {
      fallbackReason?: RoomState["lastJudgeFallbackReason"];
      model?: string | null;
      provider?: RoomState["lastJudgeProvider"];
      latencyMs?: number | null;
    };
    let lastMeta: JudgeMeta = { fallbackReason: "timeout" };

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (this.state.judgeJobId !== jobId || this.state.scoresLocked) return;
      if (this.state.phase !== "VOTING_AND_JUDGING") return;

      const remaining = totalBudgetMs - (Date.now() - startedAt);
      if (remaining < 400) break;

      // Give the first attempt nearly the full budget. Worker → Vercel → Gemini
      // often needs 15–20s; the old 55% split (~13.75s) aborted those mid-flight
      // and left a shorter retry that also timed out. Reserve a small slice so a
      // *fast* failure (401/5xx/quick network) can still retry once.
      const retryReserveMs = 4_000;
      const attemptMs =
        attempt < maxAttempts - 1
          ? Math.min(
              remaining,
              Math.max(400, totalBudgetMs - retryReserveMs),
            )
          : remaining;

      try {
        // Promise.race timeout — do not pass AbortSignal to fetch. On workerd
        // Durable Objects, signal-based abort has been observed to leave the
        // outbound POST hung until the abort fires (never completing early).
        let timer: ReturnType<typeof setTimeout> | undefined;
        let res: Response;
        try {
          res = await Promise.race([
            fetch(`${judgeBase}/api/judge`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                ...(env.JUDGE_SECRET
                  ? { Authorization: `Bearer ${env.JUDGE_SECRET}` }
                  : {}),
                "X-Quarry-Judge": "partyserver",
              },
              body: JSON.stringify(payload),
            }),
            new Promise<Response>((_resolve, reject) => {
              timer = setTimeout(() => {
                const err = new Error("Judge fetch timed out");
                err.name = "AbortError";
                reject(err);
              }, attemptMs);
            }),
          ]);
        } finally {
          if (timer !== undefined) clearTimeout(timer);
        }

        // Stale job guard — never award after a later fallback/finalize.
        if (this.state.judgeJobId !== jobId || this.state.scoresLocked) return;
        if (this.state.phase !== "VOTING_AND_JUDGING") return;

        if (!res.ok) {
          lastMeta = { fallbackReason: "provider_error" };
          if (attempt < maxAttempts - 1) continue;
          await this.applyJudgeFallback(jobId, RULES.aiFallbackLabel, lastMeta);
          return;
        }

        const data = (await res.json()) as {
          judgments?: Array<{
            anonId?: string;
            playerId?: string;
            topicFit: number;
            pickStrength: number;
            rosterQuality: number;
            explanation: string;
          }>;
          honorableMentions?: unknown;
          fallback?: boolean;
          fallbackReason?: RoomState["lastJudgeFallbackReason"];
          limitation?: string;
          model?: string | null;
          provider?: RoomState["lastJudgeProvider"];
          latencyMs?: number | null;
        };

        // Re-check after await res.json() — host_correct can leave voting
        // while the body was buffering; jobId rotate covers that too.
        if (
          this.state.judgeJobId !== jobId ||
          this.state.scoresLocked ||
          this.state.phase !== "VOTING_AND_JUDGING"
        ) {
          return;
        }

        if (data.fallback || !data.judgments) {
          lastMeta = {
            fallbackReason: data.fallbackReason ?? "provider_error",
            model: data.model ?? null,
            provider: data.provider ?? null,
            latencyMs: data.latencyMs ?? null,
          };
          const reason = lastMeta.fallbackReason;
          const retryable =
            reason === "timeout" ||
            reason === "provider_error" ||
            reason === "rate_limited";
          // A timeout fallback that already burned nearly this attempt's
          // budget leaves only the ~4s retry reserve — too short for another
          // /api/judge round-trip. Skip straight to neutral.
          const attemptBudgetExhausted =
            reason === "timeout" &&
            typeof data.latencyMs === "number" &&
            data.latencyMs >= Math.max(0, attemptMs - 1_500);
          if (
            retryable &&
            !attemptBudgetExhausted &&
            attempt < maxAttempts - 1
          ) {
            continue;
          }
          await this.applyJudgeFallback(jobId, RULES.aiFallbackLabel, lastMeta);
          return;
        }

        const mapped = validateAndMapJudgments(rosters, data.judgments);
        if (!mapped) {
          lastMeta = {
            fallbackReason: "invalid_output",
            model: data.model ?? null,
            provider: data.provider ?? null,
            latencyMs: data.latencyMs ?? null,
          };
          if (attempt < maxAttempts - 1) continue;
          await this.applyJudgeFallback(jobId, RULES.aiFallbackLabel, lastMeta);
          return;
        }

        // Success — apply once (idempotent via jobId + scoresLocked guards).
        this.state.scores = mapped;
        // Piggybacked on the same judge call — keep private until voting ends.
        this.state.honorableMentionsRanked = cleanHonorableMentions(
          data.honorableMentions,
        );
        this.state.judgeStatus = "ready";
        this.state.judgeNotice = null;
        this.state.lastJudgeOutcome = "ok";
        this.state.lastJudgeFallbackReason = null;
        this.state.lastJudgeModel = data.model ?? null;
        this.state.lastJudgeProvider = data.provider ?? null;
        this.state.lastJudgeLatencyMs =
          typeof data.latencyMs === "number"
            ? data.latencyMs
            : Date.now() - startedAt;
        await this.persist();
        // If votes are already in, finalize broadcasts SCORE_REVEAL once —
        // skip the intermediate "scores ready, still voting" room wake.
        const finalized = await this.maybeFinalizeAfterJudge();
        if (!finalized) this.broadcastState();
        return;
      } catch (err) {
        if (this.state.judgeJobId !== jobId || this.state.scoresLocked) return;
        const timedOut =
          err instanceof Error &&
          (err.name === "AbortError" || /aborted/i.test(err.message));
        lastMeta = {
          fallbackReason: timedOut ? "timeout" : "provider_error",
        };
        if (attempt < maxAttempts - 1) continue;
        await this.applyJudgeFallback(jobId, RULES.aiFallbackLabel, lastMeta);
        return;
      }
    }

    if (this.state.judgeJobId !== jobId || this.state.scoresLocked) return;
    await this.applyJudgeFallback(jobId, RULES.aiFallbackLabel, lastMeta);
  }

  async applyJudgeFallback(
    jobId: string,
    notice: string,
    meta?: {
      fallbackReason?: RoomState["lastJudgeFallbackReason"];
      model?: string | null;
      provider?: RoomState["lastJudgeProvider"];
      latencyMs?: number | null;
    },
  ) {
    if (this.state.judgeJobId !== jobId || this.state.scoresLocked) return;
    if (this.state.phase !== "VOTING_AND_JUDGING") return;
    const picksByPlayer: Record<string, string[]> = {};
    for (const pid of this.state.seatOrder) {
      picksByPlayer[pid] = this.state.picks
        .filter((pk) => pk.playerId === pid)
        .map((pk) => pk.text);
    }
    const rosters = buildAnonymousRosters(this.state.seatOrder, picksByPlayer);
    this.state.scores = neutralJudgments(rosters);
    this.state.honorableMentionsRanked = [];
    this.state.judgeStatus = "failed";
    this.state.lastJudgeOutcome = "fallback";
    this.state.lastJudgeFallbackReason = meta?.fallbackReason ?? "provider_error";
    this.state.lastJudgeModel = meta?.model ?? null;
    this.state.lastJudgeProvider = meta?.provider ?? null;
    this.state.lastJudgeLatencyMs =
      typeof meta?.latencyMs === "number" ? meta.latencyMs : null;
    // Never show raw HTTP / model errors to players.
    this.state.judgeNotice = sanitizeJudgeNotice(notice);
    // Rotate job id so a late provider success cannot overwrite fallback mid-vote.
    this.state.judgeJobId = `${jobId}:fallback`;
    // Await like the success path — fire-and-forget after fetch can drop
    // fallback scores from durable storage if the DO hibernates mid-void.
    await this.persist();
    const finalized = await this.maybeFinalizeAfterJudge();
    if (!finalized) this.broadcastState();
  }

  /** @returns true when the room advanced to SCORE_REVEAL (already broadcast). */
  async maybeFinalizeAfterJudge(): Promise<boolean> {
    if (this.state.phase !== "VOTING_AND_JUDGING") return false;
    if (this.state.scoresLocked) return false;
    if (this.state.scores.length === 0) return false;
    const needed = this.humanVoteNeededCount();
    const votesIn = this.humanVoteCastCount();
    if (
      this.state.seatOrder.length === 2 ||
      (needed > 0 && votesIn >= needed) ||
      (this.state.phaseDeadlineAt !== null &&
        Date.now() >= this.state.phaseDeadlineAt)
    ) {
      await this.finalizeScores();
      await this.persist();
      this.broadcastState();
      this.nudgeBots();
      return true;
    }
    return false;
  }

  async handleVote(id: string, targetPlayerId: string) {
    if (!this.requirePlayer(id)) throw new Error("Players only");
    if (this.state.phase !== "VOTING_AND_JUDGING") throw new Error("Wrong phase");
    if (this.state.seatOrder.length === 2) {
      throw new Error("Two-player games use the AI judge");
    }
    if (id === targetPlayerId) throw new Error("No self-vote");
    if (!this.state.seatOrder.includes(targetPlayerId)) {
      throw new Error("Invalid target");
    }
    // One effective ballot per eligible player (overwrite allowed = last write wins)
    if (this.state.humanVotes[id] === targetPlayerId) return;
    this.state.humanVotes[id] = targetPlayerId;
    // Bump so clients clear gestureIds — re-selecting a prior target
    // (B→C→B) must not reuse a burned submit_vote:${rev}:${target} actionId.
    bump(this.state);
    const needed = this.humanVoteNeededCount();
    if (
      this.humanVoteCastCount() >= needed &&
      needed > 0 &&
      this.state.scores.length > 0
    ) {
      await this.finalizeScores();
    }
  }

  async finalizeScores() {
    if (this.state.phase !== "VOTING_AND_JUDGING") return;
    if (this.state.scoresLocked) return;

    if (this.state.scores.length === 0) {
      const picksByPlayer: Record<string, string[]> = {};
      for (const pid of this.state.seatOrder) {
        picksByPlayer[pid] = this.state.picks
          .filter((pk) => pk.playerId === pid)
          .map((pk) => pk.text);
      }
      this.state.scores = neutralJudgments(
        buildAnonymousRosters(this.state.seatOrder, picksByPlayer),
      );
      this.state.judgeStatus = "failed";
      this.state.judgeNotice = RULES.aiFallbackLabel;
      this.state.lastJudgeOutcome = "fallback";
      this.state.lastJudgeFallbackReason =
        this.state.lastJudgeFallbackReason ?? "provider_error";
    }

    const votes =
      this.state.seatOrder.length === 2 ? {} : this.state.humanVotes;
    this.state.scores = applyVoteCounts(this.state.scores, votes);
    this.state.earnedThisRound = Object.fromEntries(
      this.state.scores.map((s) => [s.playerId, s.earned]),
    );
    this.state.scoresLocked = true;
    this.state.phase = "SCORE_REVEAL";
    this.state.phaseDeadlineAt = null;
    this.state.bankBeansReady = {};
    // Bots tap Bank the Beans via nudgeBots (same path as humans).
    await this.clearAlarm();
    bump(this.state);
  }

  async handleBankTheBeans(id: string) {
    if (!this.requirePlayer(id)) throw new Error("Players only");
    if (this.state.phase !== "SCORE_REVEAL") throw new Error("Wrong phase");
    this.state.bankBeansReady[id] = true;
    bump(this.state);
    await this.maybeBeginWagersFromReady();
  }

  async maybeBeginWagersFromReady() {
    if (this.state.phase !== "SCORE_REVEAL") return;
    const needed = quorumPlayers(this.state, this.leaveTimers);
    if (needed.length === 0) return;
    if (needed.every((p) => this.state.bankBeansReady[p.id])) {
      await this.beginWagers();
    }
  }

  async handleAdvance(id: string) {
    if (!this.requireHost(id)) throw new Error("Host only");
    switch (this.state.phase) {
      case "SCORE_REVEAL":
        // Host can force-advance (admin / stuck table) — still goes to wager, not topic.
        await this.beginWagers();
        return;
      case "ROUND_RESULTS":
        await this.handleNextTopic(id);
        return;
      case "REVIEW":
        await this.beginVoting();
        return;
      default:
        throw new Error("Nothing to advance");
    }
  }

  async beginWagers() {
    this.state.phase = "WAGER_SELECTION";
    this.state.wagers = {};
    this.state.bankBeansReady = {};
    this.state.wagerDeadlineAt = Date.now() + RULES.wagerTimeoutSeconds * 1000;
    bump(this.state);
    await this.setAlarmAt(this.state.wagerDeadlineAt, {
      kind: "wager",
      revision: this.state.phaseRevision,
    });
  }

  async handleWager(id: string, amount: number) {
    if (!this.requirePlayer(id)) throw new Error("Players only");
    if (this.state.phase !== "WAGER_SELECTION") throw new Error("Wrong phase");
    const p = this.state.players.find((x) => x.id === id)!;
    const E = this.state.earnedThisRound[id] ?? 0;
    const B = p.stones;
    const max = maxWager(E, B);
    if (max >= 1 && (!Number.isFinite(amount) || amount < 1)) {
      throw new Error("Wager at least 1 bean");
    }
    const W = applyWager({
      banked: B,
      earned: E,
      wager: clampWager(amount, E, B),
    }).pot;
    this.state.wagers[id] = W;

    const needed = quorumPlayers(this.state, this.leaveTimers).length;
    const quorumIds = new Set(
      quorumPlayers(this.state, this.leaveTimers).map((p) => p.id),
    );
    const have = Object.keys(this.state.wagers).filter((wid) =>
      quorumIds.has(wid),
    ).length;
    if (needed > 0 && have >= needed) {
      await this.finalizeWagers();
    }
  }

  async finalizeWagers() {
    if (this.state.phase !== "WAGER_SELECTION") return;
    for (const pid of this.state.seatOrder) {
      if (this.state.wagers[pid] === undefined) {
        const p = this.state.players.find((x) => x.id === pid)!;
        const E = this.state.earnedThisRound[pid] ?? 0;
        const B = p.stones;
        // Timed out: still require ≥1 when they have beans (no silent zero lock-in).
        this.state.wagers[pid] = clampWager(1, E, B);
      }
    }

    this.state.pots = {};
    this.state.protectedStones = {};
    this.state.personalRollCounts = {};
    this.state.diceActiveIds = [];

    for (const pid of this.state.seatOrder) {
      const p = this.state.players.find((x) => x.id === pid)!;
      const E = this.state.earnedThisRound[pid] ?? 0;
      const B = p.stones;
      const W = clampWager(this.state.wagers[pid] ?? 0, E, B);
      this.state.wagers[pid] = W;
      const locked = applyWager({ banked: B, earned: E, wager: W });
      this.state.protectedStones[pid] = locked.protected;
      this.state.pots[pid] = locked.pot;
      this.state.personalRollCounts[pid] = 0;
      p.stones = locked.bankedAfter;
      // Enter dice when pot > 0. Zero-pot seats (literally no beans) skip the table.
      if (locked.pot > 0) {
        this.state.diceActiveIds.push(pid);
      }
      ledgerPush(this.state, {
        playerId: pid,
        kind: "wager_lock",
        amount: -W,
        balanceAfter: p.stones,
        note: `${W} beans in the pot`,
        topicRound: this.state.topicRound,
      });
    }

    this.state.wagerDeadlineAt = null;
    bump(this.state);
    await this.beginDice();
  }

  async beginDice() {
    this.state.phase = "DICE";
    this.state.diceRoundStartedAt = Date.now();
    this.state.diceLapsCompleted = 0;
    this.state.lastDice = null;
    this.state.partyBustRedoUsedIds = [];
    this.state.bustedPlayerIdsThisRound = [];
    this.state.diceIdlePauseRemainingMs = null;
    this.state.partyPrompt = null;
    // Keep game-start seat order. Rotate first roller via starterOffset
    // (same offset as draft) so each topic a different seat opens the table.
    this.state.diceTurnSeat = diceStarterSeatIndex(
      this.state.seatOrder,
      this.state.diceActiveIds,
      this.state.starterOffset,
    );
    bump(this.state);
    await this.startDiceTurn();
  }

  currentDicePlayerId(): string | null {
    return this.state.seatOrder[this.state.diceTurnSeat] ?? null;
  }

  /** Active dice seat still on the table (live socket or soft-disconnect grace). */
  private diceSeatOnTable(playerId: string): boolean {
    const pl = this.state.players.find((x) => x.id === playerId);
    if (!pl) return false;
    return pl.connected || this.leaveTimers.has(playerId);
  }

  async startDiceTurn() {
    // Skip inactive or permanently away seats (banked / busted / grace ended).
    // Soft-disconnect grace must keep the seat — same quorum idea as vote/wager.
    let guard = 0;
    while (guard++ < 40) {
      const pid = this.currentDicePlayerId();
      if (pid && this.state.diceActiveIds.includes(pid) && this.diceSeatOnTable(pid)) {
        break;
      }
      this.advanceDiceSeat();
    }
    const pid = this.currentDicePlayerId();
    const onTableActive = this.state.diceActiveIds.filter((id) =>
      this.diceSeatOnTable(id),
    );
    if (!pid || onTableActive.length === 0) {
      // Bank every remaining active pot (incl. disconnected) before results.
      this.bankRemainingDicePots("Auto-bank (no connected rollers)");
      await this.beginRoundResults();
      return;
    }
    // Zero pot cannot progress (doubles keep it at 0) — bank out immediately.
    if ((this.state.pots[pid] ?? 0) <= 0) {
      this.bankPlayer(pid, "Auto-bank (empty pot)");
      bump(this.state);
      if (this.state.diceActiveIds.length === 0) {
        await this.beginRoundResults();
      } else {
        this.advanceDiceSeat();
        await this.startDiceTurn();
      }
      return;
    }
    // Clear prior roll so BEAN BUSTER / faces never linger into the next seat.
    this.state.lastDice = null;
    // No pre-roll “opens in Ns” wait — Roll unlocks immediately with the
    // honest 15s roll-or-bank idle window.
    this.state.diceSubphase = "READY";
    this.state.diceDecisionDeadlineAt = null;
    this.state.diceIdlePauseRemainingMs = null;
    this.state.diceIdleDeadlineAt =
      Date.now() + RULES.diceIdleBankSeconds * 1000;
    await this.setAlarmAt(this.state.diceIdleDeadlineAt, {
      kind: "dice_idle",
      revision: this.state.phaseRevision,
    });
  }

  /** Legacy helper: COOLDOWN → READY. New turns skip COOLDOWN entirely. */
  async unlockRoll() {
    if (this.state.phase !== "DICE") return;
    if (this.state.diceSubphase !== "COOLDOWN") return;
    this.state.diceSubphase = "READY";
    this.state.diceDecisionDeadlineAt = null;
    this.state.diceIdlePauseRemainingMs = null;
    this.state.diceIdleDeadlineAt =
      Date.now() + RULES.diceIdleBankSeconds * 1000;
    await this.setAlarmAt(this.state.diceIdleDeadlineAt, {
      kind: "dice_idle",
      revision: this.state.phaseRevision,
    });
  }

  /** Advance to the next seat after the current player banks or busts. */
  advanceDiceSeat() {
    const n = this.state.seatOrder.length;
    if (n === 0) return;
    const prev = this.state.diceTurnSeat;
    this.state.diceTurnSeat = (this.state.diceTurnSeat + 1) % n;
    if (this.state.diceTurnSeat <= prev) {
      this.state.diceLapsCompleted += 1;
    }
  }

  /** Same player keeps rolling — skip decision countdown, unlock Roll. */
  async continueSamePlayerTurn() {
    const pid = this.currentDicePlayerId();
    if (pid && (this.state.pots[pid] ?? 0) <= 0) {
      // Safety: never leave a zero-pot roller in an endless roll loop.
      this.bankPlayer(pid, "Auto-bank (empty pot)");
      bump(this.state);
      if (this.state.diceActiveIds.length === 0) {
        await this.beginRoundResults();
      } else {
        this.advanceDiceSeat();
        await this.startDiceTurn();
      }
      return;
    }
    this.state.diceSubphase = "READY";
    this.state.diceDecisionDeadlineAt = null;
    this.state.diceIdlePauseRemainingMs = null;
    this.state.diceIdleDeadlineAt =
      Date.now() + RULES.diceIdleBankSeconds * 1000;
    await this.setAlarmAt(this.state.diceIdleDeadlineAt, {
      kind: "dice_idle",
      revision: this.state.phaseRevision,
    });
  }

  async handleRoll(id: string) {
    if (this.state.phase !== "DICE") throw new Error("Wrong phase");
    if (this.state.diceSubphase !== "READY") {
      throw new Error("Not ready to roll");
    }
    if (this.currentDicePlayerId() !== id) throw new Error("Not your roll");
    if (!this.state.diceActiveIds.includes(id)) throw new Error("Not active");
    if ((this.state.pots[id] ?? 0) <= 0) {
      // Empty pot cannot be rolled productively — bank out instead of sticking COMMITTED.
      await this.handlePullOut(id);
      return;
    }

    // Atomic: mark committed — blocks late Pull Out / bank-confirm for this roller
    this.state.diceSubphase = "COMMITTED";
    this.state.diceIdlePauseRemainingMs = null;
    await this.clearAlarm();

    const rollNum = (this.state.personalRollCounts[id] ?? 0) + 1;
    this.state.personalRollCounts[id] = rollNum;
    const [d1, d2] = roll2d6();
    const potBefore = this.state.pots[id] ?? 0;
    const outcome = applyDiceRoll(potBefore, { d1, d2 }, rollNum);
    const window = diceAnimWindow();
    const rollId = newRollId();
    this.state.lastDice = {
      rollId,
      rollerId: id,
      d1,
      d2,
      personalRollNumber: rollNum,
      potBefore,
      potAfter: outcome.potAfter,
      busted: outcome.busted,
      note: outcome.note,
      animStartedAt: window.animStartedAt,
      animSettleAt: window.animSettleAt,
      animSeed: animSeedFrom(rollId, d1, d2),
      outcomeKind: outcome.kind,
      revealed: false,
    };

    await this.setAlarmAt(window.animSettleAt, {
      kind: "dice_anim",
      revision: this.state.phaseRevision,
    });
  }

  /** COMMITTED + unrevealed past animSettleAt — the roll that never lands. */
  committedDiceOverdue(now = Date.now()): boolean {
    return (
      this.state.phase === "DICE" &&
      this.state.diceSubphase === "COMMITTED" &&
      !!this.state.lastDice &&
      !this.state.lastDice.revealed &&
      now >= this.state.lastDice.animSettleAt
    );
  }

  /** Reveal + settle-hold if the anim deadline has passed. */
  async recoverOverdueDiceRoll(now = Date.now()): Promise<boolean> {
    if (!this.committedDiceOverdue(now)) return false;
    await this.afterDiceAnim();
    return true;
  }

  /**
   * Auto-resolve an overdue COMMITTED roll, or re-arm a lost dice_anim clock.
   * Returns true when this call revealed the roll.
   */
  async ensureDiceDeadline(now = Date.now()): Promise<boolean> {
    if (
      this.state.phase !== "DICE" ||
      this.state.diceSubphase !== "COMMITTED" ||
      !this.state.lastDice ||
      this.state.lastDice.revealed
    ) {
      return false;
    }
    if (now >= this.state.lastDice.animSettleAt) {
      await this.afterDiceAnim();
      return true;
    }
    const owner = this.alarmOwner("dice_anim");
    const armed =
      this.alarmPayload?.kind === "dice_anim" &&
      this.alarmPayload.context === owner?.context &&
      this.alarmPayload.deadlineAt === this.state.lastDice.animSettleAt;
    if (!armed) {
      await this.setAlarmAt(this.state.lastDice.animSettleAt, {
        kind: "dice_anim",
        revision: this.state.phaseRevision,
      });
    }
    return false;
  }

  /**
   * Advance a SETTLED table whose settle-hold alarm was lost.
   * Hold due-time lives only on the alarm (not RoomState). Without recovery,
   * a wiped/stale hold leaves the table SETTLED forever (not READY, never
   * advances) — same failure class as stuck COMMITTED rolls.
   * Returns true when this call advanced past the hold.
   */
  async ensureDiceSettleHold(now = Date.now()): Promise<boolean> {
    if (
      this.state.phase !== "DICE" ||
      this.state.diceSubphase !== "SETTLED" ||
      !this.state.lastDice?.revealed
    ) {
      return false;
    }
    const prompt = this.state.partyPrompt;
    if (prompt && !prompt.resolved && prompt.kind === "bust_redo") {
      // Drink-redo waits on human/host resolve — do not auto-advance.
      return false;
    }
    const owner = this.alarmOwner("dice_settle_hold");
    const payload = this.alarmPayload;
    const armed =
      payload?.kind === "dice_settle_hold" &&
      payload.context === owner?.context;
    if (armed && payload) {
      const due = payload.deadlineAt;
      if (due != null && now >= due) {
        await this.afterDiceSettleHold();
        return true;
      }
      return false;
    }
    // Lost hold clock — advance rather than soft-lock.
    await this.afterDiceSettleHold();
    return true;
  }

  /**
   * Auto-bank an overdue READY idle window, or re-arm a lost dice_idle clock.
   * Without recovery, a wiped/stale idle leaves the table READY forever
   * (AFK auto-bank never fires) — same failure class as stuck COMMITTED rolls.
   * Returns true when this call auto-banked (state advanced).
   */
  async ensureDiceIdle(now = Date.now()): Promise<boolean> {
    if (
      this.state.phase !== "DICE" ||
      this.state.diceSubphase !== "READY" ||
      this.state.diceIdlePauseRemainingMs !== null
    ) {
      return false;
    }
    const deadline = this.state.diceIdleDeadlineAt;
    if (deadline == null) return false;
    if (now >= deadline) {
      await this.autoBankCurrent();
      return true;
    }
    const owner = this.alarmOwner("dice_idle");
    const armed =
      this.alarmPayload?.kind === "dice_idle" &&
      this.alarmPayload.context === owner?.context &&
      this.alarmPayload.deadlineAt === deadline;
    if (!armed) {
      await this.setAlarmAt(deadline, {
        kind: "dice_idle",
        revision: this.state.phaseRevision,
      });
    }
    return false;
  }

  /**
   * Fire an overdue draft pick, or re-arm a lost pick clock.
   * Mid-draft seat growth remaps draftCursor/order (alarm context) without
   * re-arming — a stale pick delivery then clearAlarm()s into a soft-lock.
   */
  async ensurePickDeadline(now = Date.now()): Promise<boolean> {
    if (
      (this.state.phase !== "DRAFT" && this.state.phase !== "CORRECTION") ||
      this.state.pickPaused
    ) {
      return false;
    }
    const deadline = this.state.pickDeadlineAt;
    if (deadline == null) return false;
    if (now >= deadline) {
      await this.onPickTimeout();
      return true;
    }
    const owner = this.alarmOwner("pick");
    const armed =
      this.alarmPayload?.kind === "pick" &&
      this.alarmPayload.context === owner?.context &&
      this.alarmPayload.deadlineAt === deadline;
    if (!armed) {
      await this.setAlarmAt(deadline, {
        kind: "pick",
        revision: this.state.phaseRevision,
      });
    }
    return false;
  }

  /**
   * Fire an overdue review/vote phase clock, or re-arm a lost phase alarm.
   * Without recovery the UI hits 0 while the server never advances.
   */
  async ensurePhaseDeadline(now = Date.now()): Promise<boolean> {
    if (this.state.phase !== "REVIEW" && this.state.phase !== "VOTING_AND_JUDGING") {
      return false;
    }
    const deadline = this.state.phaseDeadlineAt;
    if (deadline == null) return false;
    if (now >= deadline) {
      await this.onPhaseTimeout();
      return true;
    }
    const owner = this.alarmOwner("phase");
    const armed =
      this.alarmPayload?.kind === "phase" &&
      this.alarmPayload.context === owner?.context &&
      this.alarmPayload.deadlineAt === deadline;
    if (!armed) {
      await this.setAlarmAt(deadline, {
        kind: "phase",
        revision: this.state.phaseRevision,
      });
    }
    return false;
  }

  /**
   * Lock missing wagers when the wager clock is overdue, or re-arm a lost one.
   */
  async ensureWagerDeadline(now = Date.now()): Promise<boolean> {
    if (this.state.phase !== "WAGER_SELECTION") return false;
    const deadline = this.state.wagerDeadlineAt;
    if (deadline == null) return false;
    if (now >= deadline) {
      await this.finalizeWagers();
      return true;
    }
    const owner = this.alarmOwner("wager");
    const armed =
      this.alarmPayload?.kind === "wager" &&
      this.alarmPayload.context === owner?.context &&
      this.alarmPayload.deadlineAt === deadline;
    if (!armed) {
      await this.setAlarmAt(deadline, {
        kind: "wager",
        revision: this.state.phaseRevision,
      });
    }
    return false;
  }

  /** Apply committed roll outcome + mark revealed (idempotent). */
  revealCommittedDice() {
    const dice = this.state.lastDice;
    if (!dice || dice.revealed) return;
    const id = dice.rollerId;
    this.state.pots[id] = dice.potAfter;
    dice.revealed = true;

    if (dice.busted) {
      this.state.diceActiveIds = this.state.diceActiveIds.filter((x) => x !== id);
      if (!this.state.bustedPlayerIdsThisRound.includes(id)) {
        this.state.bustedPlayerIdsThisRound = [
          ...this.state.bustedPlayerIdsThisRound,
          id,
        ];
      }
      ledgerPush(this.state, {
        playerId: id,
        kind: "bust",
        amount: -dice.potBefore,
        balanceAfter: this.state.protectedStones[id] ?? 0,
        note: "BEAN BUSTER",
        topicRound: this.state.topicRound,
      });
      const p = this.state.players.find((x) => x.id === id);
      if (p) p.stones = this.state.protectedStones[id] ?? 0;

      if (this.state.settings.partyMode) {
        const redoAvailable = !this.state.partyBustRedoUsedIds.includes(id);
        if (redoAvailable) {
          this.state.partyPrompt = {
            kind: "bust_redo",
            targetPlayerIds: [id],
            resolved: false,
            redoAvailable: true,
          };
        }
      }
    } else {
      ledgerPush(this.state, {
        playerId: id,
        kind: "pot_delta",
        amount: dice.potAfter - dice.potBefore,
        balanceAfter: this.state.protectedStones[id] ?? 0,
        note: dice.note,
        topicRound: this.state.topicRound,
      });
    }
    this.state.diceSubphase = "SETTLED";
  }

  async afterDiceAnim() {
    if (this.state.phase !== "DICE") return;
    const busted = this.state.lastDice?.busted === true;
    this.revealCommittedDice();

    const holdMs = busted
      ? RULES.diceBustHoldMs
      : RULES.diceSettleHoldMs;

    if (this.state.diceActiveIds.length === 0) {
      // Linger so BEAN BUSTER faces land before leaving the table.
      bump(this.state);
      await this.setAlarmAt(Date.now() + holdMs, {
        kind: "dice_settle_hold",
        revision: this.state.phaseRevision,
        meta: "round_end",
      });
      return;
    }

    // Hold authoritative faces — longer on bust so the moment can fade.
    bump(this.state);
    await this.setAlarmAt(Date.now() + holdMs, {
      kind: "dice_settle_hold",
      revision: this.state.phaseRevision,
      meta: busted ? "bust" : "continue",
    });
  }

  async afterDiceSettleHold() {
    if (this.state.phase !== "DICE") return;
    if (this.state.diceSubphase !== "SETTLED") return;

    const prompt = this.state.partyPrompt;
    if (
      prompt &&
      !prompt.resolved &&
      prompt.kind === "bust_redo"
    ) {
      // Hold the table until drink-redo / pass resolves.
      this.nudgeBots();
      return;
    }

    if (this.state.diceActiveIds.length === 0) {
      await this.beginRoundResults();
      return;
    }

    const busted = this.state.lastDice?.busted === true;
    if (busted) {
      this.advanceDiceSeat();
      await this.startDiceTurn();
    } else {
      await this.continueSamePlayerTurn();
    }
  }

  bankPlayer(id: string, note: string) {
    const pot = this.state.pots[id] ?? 0;
    const prot = this.state.protectedStones[id] ?? 0;
    const result = bankPotIntoProtected({ protectedStones: prot, pot });
    const p = this.state.players.find((x) => x.id === id);
    if (!p) throw new Error("Player missing");
    p.stones = result.stonesAfter;
    this.state.protectedStones[id] = result.stonesAfter;
    this.state.pots[id] = 0;
    this.state.diceActiveIds = this.state.diceActiveIds.filter((x) => x !== id);
    ledgerPush(this.state, {
      playerId: id,
      kind: "bank",
      amount: result.potBanked,
      balanceAfter: p.stones,
      note,
      topicRound: this.state.topicRound,
    });
  }

  /** Bank every still-active dice pot (safe before leaving the dice phase). */
  bankRemainingDicePots(note: string) {
    for (const id of [...this.state.diceActiveIds]) {
      try {
        this.bankPlayer(id, note);
      } catch {
        /* seat missing — ignore */
      }
    }
  }

  async handlePullOut(id: string) {
    if (!this.requirePlayer(id)) throw new Error("Players only");
    const current = this.currentDicePlayerId();
    const classified = classifyPullOut({
      phase: this.state.phase,
      diceSubphase: this.state.diceSubphase,
      playerId: id,
      currentRollerId: current,
      diceActiveIds: this.state.diceActiveIds,
      pot: this.state.pots[id] ?? 0,
    });
    if (!classified.ok) throw new Error(classified.reason);

    this.state.diceIdlePauseRemainingMs = null;
    this.bankPlayer(id, "Bank");
    bump(this.state);
    await this.clearAlarm();

    if (this.state.diceActiveIds.length === 0) {
      await this.beginRoundResults();
    } else {
      this.advanceDiceSeat();
      await this.startDiceTurn();
    }
  }

  async autoBankCurrent() {
    const pid = this.currentDicePlayerId();
    if (!pid) return;
    if (this.state.diceSubphase !== "READY") return;
    try {
      await this.handlePullOut(pid);
    } catch {
      /* ignore */
    }
  }

  async beginRoundResults() {
    // Reveal any in-flight dice before leaving the phase
    if (this.state.lastDice && !this.state.lastDice.revealed) {
      this.revealCommittedDice();
    }
    // Never leave orphan pots sitting when the table empties of connected rollers.
    this.bankRemainingDicePots("Auto-bank (round end)");
    this.state.phase = "ROUND_RESULTS";
    this.state.diceSubphase = "SETTLED";
    this.state.topicRound += 1;
    // Rotate starter for next topic
    this.state.starterOffset =
      (this.state.starterOffset + 1) % Math.max(1, this.state.seatOrder.length);

    if (this.state.settings.partyMode) {
      const ranked = [...seatedPlayers(this.state)].sort(
        (a, b) => a.stones - b.stones,
      );
      const low = ranked[0]?.stones ?? 0;
      const lowest = ranked.filter((p) => p.stones === low).map((p) => p.id);
      if (!this.state.partyPrompt) {
        this.state.partyPrompt = {
          kind: "lowest_drink",
          targetPlayerIds: lowest,
          resolved: false,
          acknowledgedPlayerIds: [],
        };
      }
    }

    bump(this.state);
    await this.clearAlarm();
    // Stay in ROUND_RESULTS so players see per-round standings before
    // final results. handleNextTopic / handleAdvance will transition to
    // GAME_RESULTS when the host taps "See final standings".
  }

  async handleBankConfirmOpen(id: string) {
    if (this.state.phase !== "DICE") throw new Error("Wrong phase");
    if (this.state.diceSubphase !== "READY") throw new Error("Not ready");
    if (this.currentDicePlayerId() !== id) throw new Error("Not your turn");
    if (this.state.diceIdlePauseRemainingMs != null) return;
    const deadline = this.state.diceIdleDeadlineAt;
    const remaining = deadline ? Math.max(0, deadline - Date.now()) : RULES.diceIdleBankSeconds * 1000;
    this.state.diceIdlePauseRemainingMs = remaining;
    this.state.diceIdleDeadlineAt = null;
    await this.clearAlarm();
    bump(this.state);
  }

  async handleBankConfirmCancel(id: string) {
    if (this.state.phase !== "DICE") return;
    // Never restore idle over a live roll anim / settle — that stuck phones on "Rolling…".
    if (this.state.diceSubphase !== "READY") {
      if (this.state.diceIdlePauseRemainingMs != null) {
        this.state.diceIdlePauseRemainingMs = null;
        bump(this.state);
      }
      return;
    }
    if (this.currentDicePlayerId() !== id && !this.requireHost(id)) return;
    const remaining = this.state.diceIdlePauseRemainingMs;
    if (remaining == null) return;
    this.state.diceIdlePauseRemainingMs = null;
    this.state.diceIdleDeadlineAt = Date.now() + remaining;
    await this.setAlarmAt(this.state.diceIdleDeadlineAt, {
      kind: "dice_idle",
      revision: this.state.phaseRevision,
    });
    bump(this.state);
  }

  async handlePartyResolve(id: string, choice: "done" | "pass") {
    const prompt = this.state.partyPrompt;
    if (!prompt || prompt.resolved) return;
    const isTarget = prompt.targetPlayerIds.includes(id);
    const isHost = this.requireHost(id);
    if (!isTarget && !isHost) return;

    if (prompt.kind === "bust_redo") {
      const bustedId = prompt.targetPlayerIds[0];
      if (!bustedId) {
        this.state.partyPrompt = null;
        bump(this.state);
        return;
      }
      const wantRedo = choice === "done" && prompt.redoAvailable !== false;
      const alreadyUsed = this.state.partyBustRedoUsedIds.includes(bustedId);
      if (wantRedo && !alreadyUsed) {
        const dice = this.state.lastDice;
        const potRestore = dice?.potBefore ?? 0;
        if (!this.state.diceActiveIds.includes(bustedId)) {
          this.state.diceActiveIds.push(bustedId);
        }
        this.state.pots[bustedId] = potRestore;
        this.state.partyBustRedoUsedIds = [
          ...this.state.partyBustRedoUsedIds,
          bustedId,
        ];
        this.state.bustedPlayerIdsThisRound =
          this.state.bustedPlayerIdsThisRound.filter((x) => x !== bustedId);
        ledgerPush(this.state, {
          playerId: bustedId,
          kind: "adjust",
          amount: potRestore,
          balanceAfter: this.state.protectedStones[bustedId] ?? 0,
          note: "Party drink · bust redo",
          topicRound: this.state.topicRound,
        });
        this.state.partyPrompt = null;
        this.state.lastDice = null;
        const seat = this.state.seatOrder.indexOf(bustedId);
        if (seat >= 0) this.state.diceTurnSeat = seat;
        bump(this.state);
        await this.continueSamePlayerTurn();
        return;
      }
      // Pass (or redo unavailable / already used) — accept the bust.
      this.state.partyPrompt = null;
      bump(this.state);
      if (this.state.diceActiveIds.length === 0) {
        await this.beginRoundResults();
      } else {
        this.advanceDiceSeat();
        await this.startDiceTurn();
      }
      return;
    }

    if (prompt.kind === "lowest_drink") {
      const acked = new Set(prompt.acknowledgedPlayerIds ?? []);
      if (isTarget) acked.add(id);
      if (isHost) {
        for (const t of prompt.targetPlayerIds) acked.add(t);
      }
      // choice done/pass both count as acknowledgment (Pass anytime still ok)
      prompt.acknowledgedPlayerIds = [...acked];
      const allDone = prompt.targetPlayerIds.every((t) => acked.has(t));
      if (allDone) {
        this.state.partyPrompt = null;
      }
      bump(this.state);
    }
  }

  /**
   * Room-scoped all-time high: best final beans this room code has ever
   * seen. Survives rematch; cleared when the abandoned room is recycled.
   */
  applyAllTimeHighFromStandings() {
    const players = this.state.players.filter((p) => p.role === "player");
    if (players.length === 0) {
      this.state.newAllTimeHigh = false;
      return;
    }
    let best = players[0]!;
    for (const p of players) {
      if (
        p.stones > best.stones ||
        (p.stones === best.stones &&
          (p.seat ?? 99) < (best.seat ?? 99))
      ) {
        best = p;
      }
    }
    const prev = this.state.allTimeHigh;
    if (!prev || best.stones > prev.score) {
      this.state.allTimeHigh = {
        score: best.stones,
        name: best.name,
        at: Date.now(),
      };
      this.state.newAllTimeHigh = true;
    } else {
      this.state.newAllTimeHigh = false;
    }
  }

  enterGameResults() {
    this.state.phase = "GAME_RESULTS";
    this.state.gameOver = true;
    this.state.rematchReady = {};
    this.applyAllTimeHighFromStandings();
  }

  async handleNextTopic(id: string) {
    if (!this.requireHost(id)) throw new Error("Host only");
    if (this.state.phase === "GAME_RESULTS") {
      throw new Error("Game over — play again");
    }
    if (this.state.phase !== "ROUND_RESULTS") {
      throw new Error("Wrong phase");
    }
    // Block the party drink prompt on ALL rounds (including the final one).
    if (
      this.state.partyPrompt &&
      !this.state.partyPrompt.resolved &&
      this.state.partyPrompt.kind === "lowest_drink"
    ) {
      throw new Error("Finish the party drink first");
    }
    this.state.partyPrompt = null;

    if (this.state.topicRound >= this.state.configuredTopicRounds) {
      this.enterGameResults();
      bump(this.state);
      return;
    }
    await this.beginTopicSelection();
  }

  async handleEndGame(id: string) {
    if (!this.requireHost(id)) throw new Error("Host only");
    this.enterGameResults();
    bump(this.state);
    // Must await: same race as host pause (#224) — a late deleteAlarm can
    // wipe a rematch / next-topic clock armed after end_game returns.
    await this.clearAlarm();
  }

  /**
   * Rematch ready-up (same room + players). Any connected player may tap;
   * when everyone is ready, reuse the existing play-again reset into lobby.
   */
  async handlePlayAgain(id: string) {
    if (!this.requirePlayer(id)) throw new Error("Players only");
    if (this.state.phase !== "GAME_RESULTS") throw new Error("Wrong phase");
    this.state.rematchReady = this.state.rematchReady ?? {};
    this.state.rematchReady[id] = true;
    bump(this.state);
    await this.maybeRematchFromReady();
  }

  async maybeRematchFromReady() {
    if (this.state.phase !== "GAME_RESULTS") return;
    // Soft-disconnect grace seats still count — same as vote/wager quorum.
    // Otherwise a brief app-switch drops someone from "needed" and rematch
    // can fire with only the remaining seat, kicking the grace player.
    const needed = this.state.players.filter(
      (p) =>
        p.role === "player" &&
        (p.connected || this.leaveTimers.has(p.id)),
    );
    if (needed.length === 0) return;
    if (!needed.every((p) => this.state.rematchReady?.[p.id])) return;
    await this.resetRoomForRematch();
  }

  async resetRoomForRematch() {
    const code = this.state.code;
    const settings = this.state.settings;
    // Room all-time high survives rematch (same party night / room code).
    const allTimeHigh = this.state.allTimeHigh;
    // Keep the WS sequence monotonic. emptyRoomState() zeros stateVersion;
    // clients treat a lower seq as stale and would stay stuck on GAME_RESULTS.
    const prevVersion = this.state.stateVersion ?? 0;
    // Keep connected humans, bots, and soft-disconnect grace seats; drop
    // true ghosts (grace expired) and do not auto-promote spectators.
    const names = this.state.players
      .filter(
        (p) =>
          (p.role === "player" &&
            (p.connected || isBotId(p.id) || this.leaveTimers.has(p.id))) ||
          p.role === "spectator",
      )
      .map((p) => ({
        id: p.id,
        name: p.name,
        role: p.role,
        connected: p.connected,
      }));
    this.state = emptyRoomState(code);
    this.state.stateVersion = prevVersion;
    this.state.settings = settings;
    this.state.allTimeHigh = allTimeHigh;
    this.state.newAllTimeHigh = false;
    this.state.players = names.map((n, i) => ({
      id: n.id,
      name: n.name,
      stones: RULES.startBalance,
      connected: n.connected,
      isHost: i === 0,
      role: n.role,
      seat: null,
      joinedAt: Date.now(),
    }));
    // Re-promote first connected as host
    this.ensureHost();
    bump(this.state);
    await this.clearAlarm();
  }

  async handleAdminSpawnBots(
    actorId: string,
    pin: string | undefined,
    count: number,
    fast?: boolean,
    opts?: { skipAuth?: boolean },
  ) {
    if (!opts?.skipAuth) this.assertAdminAccess(actorId, pin);
    if (fast) this.fastBots = true;
    const n = Math.max(1, Math.min(8, Math.floor(count) || 1));
    const existingBots = this.state.players.filter((p) => isBotId(p.id)).length;
    const seatCountBefore = this.state.seatOrder.length;
    let added = 0;
    for (let i = 0; i < n; i++) {
      const players = this.state.players.filter((p) => p.role === "player");
      if (players.length >= RULES.maxPlayers) break;
      const idx = existingBots + added;
      const name = `Bot ${BOT_NAMES[idx % BOT_NAMES.length]}${idx >= BOT_NAMES.length ? idx : ""}`;
      botSeq += 1;
      // Always unique bot id — never reuse a human/admin connection id.
      const id = `bot-${botSeq}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      if (this.state.players.some((p) => p.id === id)) continue;
      const isFirst = players.length === 0;
      this.state.players.push({
        id,
        name,
        stones: RULES.startBalance,
        connected: true,
        isHost: isFirst,
        role: "player",
        seat: null,
        joinedAt: Date.now(),
        avatarId: normalizeAvatarId(undefined, id),
      });
      if (this.state.rosterLocked) {
        // Mid-game debug inject: append a new seat; never clone an existing seat.
        const seat = this.state.seatOrder.length;
        const p = this.state.players.find((x) => x.id === id)!;
        p.seat = seat;
        this.state.seatOrder.push(id);
        this.state.earnedThisRound[id] = this.state.earnedThisRound[id] ?? 20;
        this.state.pots[id] = this.state.pots[id] ?? 0;
        this.state.protectedStones[id] =
          this.state.protectedStones[id] ?? p.stones;
        this.state.personalRollCounts[id] = 0;
        if (
          this.state.phase === "DICE" &&
          !this.state.diceActiveIds.includes(id)
        ) {
          this.state.diceActiveIds.push(id);
        }
      }
      added += 1;
    }
    if (
      added > 0 &&
      this.state.rosterLocked &&
      this.state.seatOrder.length > seatCountBefore &&
      (this.state.phase === "DRAFT" || this.state.phase === "CORRECTION")
    ) {
      // seatOrder grew but draftOrder was still the old snake — rebuild so
      // board columns / turn indices stay 1:1 with unique seats.
      this.resyncDraftAfterSeatGrowth();
      // Remap changes pick alarm context (cursor + seat). Re-arm or the next
      // stale delivery clearAlarm()s and soft-locks the draft clock.
      if (!this.state.pickPaused) {
        await this.startPickClock();
      }
    }
    this.state.notice = added
      ? `Admin · added ${added} fake player${added === 1 ? "" : "s"}`
      : "Admin · room full";
    bump(this.state);
    // Kick bot brain so they start acting in the current phase.
    this.nudgeBots();
  }

  /**
   * After mid-draft seat growth (admin bots), rebuild snake order and remap
   * picks so headers never duplicate Admin/You over missing bot columns.
   */
  resyncDraftAfterSeatGrowth() {
    const priorCorrection =
      this.state.correctionTargetPickId != null
        ? Number(this.state.correctionTargetPickId)
        : null;
    const remapped = remapDraftAfterSeatGrowth({
      seatOrder: this.state.seatOrder,
      picks: this.state.picks,
      starterOffset: this.state.starterOffset,
      correctionTargetTurnIndex: Number.isFinite(priorCorrection)
        ? priorCorrection
        : null,
    });
    this.state.draftOrder = remapped.draftOrder;
    this.state.picks = remapped.picks;
    if (this.state.phase === "DRAFT") {
      this.state.draftCursor = remapped.draftCursor;
    }
    if (
      this.state.phase === "CORRECTION" &&
      remapped.correctionTargetTurnIndex != null
    ) {
      this.state.correctionTargetPickId = String(
        remapped.correctionTargetTurnIndex,
      );
    }
    if (
      this.state.correctionResumeCursor != null &&
      this.state.correctionResumeCursor > remapped.draftOrder.length
    ) {
      this.state.correctionResumeCursor = remapped.draftOrder.length;
    }
  }

  clearBotTimer(key: string) {
    const t = this.botTimers.get(key);
    if (t) {
      clearTimeout(t);
      this.botTimers.delete(key);
    }
  }

  clearAllBotTimers() {
    for (const t of this.botTimers.values()) clearTimeout(t);
    this.botTimers.clear();
  }

  /** Schedule a one-shot delayed bot action; replaces prior timer for the same key. */
  queueBot(key: string, delayMs: number, run: () => Promise<void>) {
    this.clearBotTimer(key);
    const wait = this.fastBots
      ? Math.min(120, Math.max(20, Math.floor(delayMs * 0.04)))
      : delayMs;
    const timer = setTimeout(() => {
      this.botTimers.delete(key);
      void (async () => {
        try {
          await run();
          await this.persist();
          this.broadcastState();
        } catch {
          /* Bot mistimed a tap — ignore like a ignored human misclick. */
        } finally {
          this.nudgeBots();
        }
      })();
    }, Math.max(0, wait));
    this.botTimers.set(key, timer);
  }

  botPlayers(): Player[] {
    const bots = this.state.players.filter(
      (p) => p.role === "player" && isBotId(p.id) && p.connected,
    );
    if (this.state.rosterLocked) {
      return bots.filter((p) => p.seat !== null);
    }
    return bots;
  }

  /**
   * Look at room phase and queue human-like delayed taps for bots that still
   * need to act. Actions go through handle() — same paths as clients.
   */
  nudgeBots() {
    const bots = this.botPlayers();
    // Party prompts: bots auto-resolve so rooms never soft-lock.
    const prompt = this.state.partyPrompt;
    if (prompt && !prompt.resolved) {
      if (prompt.kind === "bust_redo") {
        const target = prompt.targetPlayerIds[0];
        if (target && isBotId(target)) {
          const key = `party:bust:${target}:${prompt.kind}`;
          if (!this.botTimers.has(key)) {
            this.queueBot(key, botDelayMs("dice", hashStr(target)), async () => {
              if (!this.state.partyPrompt || this.state.partyPrompt.kind !== "bust_redo") return;
              // Bots pass — accept bust (no free redos for bots).
              await this.handlePartyResolve(target, "pass");
            });
          }
        }
        return;
      }
      if (prompt.kind === "lowest_drink") {
        const pending = prompt.targetPlayerIds.filter(
          (pid) =>
            isBotId(pid) &&
            !(prompt.acknowledgedPlayerIds ?? []).includes(pid),
        );
        for (const pid of pending) {
          const key = `party:low:${pid}`;
          if (this.botTimers.has(key)) continue;
          this.queueBot(key, botDelayMs("bank", hashStr(pid)), async () => {
            if (!this.state.partyPrompt || this.state.partyPrompt.kind !== "lowest_drink") return;
            await this.handlePartyResolve(pid, "done");
          });
        }
        // Don't soft-lock waiting on bots — still allow other bot actions if any.
      }
    }

    if (bots.length === 0) return;

    switch (this.state.phase) {
      case "TOPIC_SELECTION": {
        const options = this.state.topicOptions;
        if (options.length === 0) return;
        bots.forEach((bot, i) => {
          if (this.state.topicVotes[bot.id]) {
            this.clearBotTimer(`topic:${bot.id}`);
            return;
          }
          const key = `topic:${bot.id}`;
          if (this.botTimers.has(key)) return;
          const pick = options[(hashStr(bot.id) + i) % options.length]!;
          this.queueBot(key, botDelayMs("topic", hashStr(bot.id) + i), async () => {
            if (this.state.phase !== "TOPIC_SELECTION") return;
            if (this.state.topicVotes[bot.id]) return;
            if (!this.state.topicOptions.some((t) => t.id === pick.id)) return;
            await this.handle(
              {
                type: "vote_topic",
                topicId: pick.id,
                actionId: `bot-topic-${bot.id}-${this.state.phaseRevision}`,
              },
              bot.id,
            );
          });
        });
        return;
      }
      case "DRAFT":
      case "CORRECTION": {
        if (this.state.pickPaused) return;
        const turnId = this.currentDraftPlayerId();
        if (!turnId || !isBotId(turnId)) return;
        const key = `draft:${turnId}:${this.state.draftCursor}:${this.state.phase}`;
        if (this.botTimers.has(key)) return;
        // Drop stale draft timers for other turns.
        for (const k of [...this.botTimers.keys()]) {
          if (k.startsWith("draft:") && k !== key) this.clearBotTimer(k);
        }
        const topic = this.state.selectedTopic;
        this.queueBot(key, botDelayMs("draft", hashStr(turnId) + this.state.draftCursor), async () => {
          if (this.state.phase !== "DRAFT" && this.state.phase !== "CORRECTION") return;
          if (this.state.pickPaused) return;
          if (this.currentDraftPlayerId() !== turnId) return;
          const text = chooseBotPick({
            topicId: topic?.id ?? "none",
            topicText: topic?.text ?? "",
            botId: turnId,
            turnIndex: this.state.draftCursor,
            takenNormalized: this.state.takenNormalized,
          });
          await this.handle(
            {
              type: "lock_in",
              text,
              actionId: `bot-lock-${turnId}-${this.state.draftCursor}-${this.state.phaseRevision}`,
            },
            turnId,
          );
        });
        return;
      }
      case "VOTING_AND_JUDGING": {
        if (this.state.seatOrder.length === 2) return;
        bots.forEach((bot, i) => {
          if (this.state.humanVotes[bot.id]) {
            this.clearBotTimer(`vote:${bot.id}`);
            return;
          }
          const key = `vote:${bot.id}`;
          if (this.botTimers.has(key)) return;
          const targets = this.state.seatOrder.filter((id) => id !== bot.id);
          if (targets.length === 0) return;
          const target =
            targets[(hashStr(bot.id) + this.state.topicRound) % targets.length]!;
          this.queueBot(key, botDelayMs("vote", hashStr(bot.id) + i), async () => {
            if (this.state.phase !== "VOTING_AND_JUDGING") return;
            if (this.state.humanVotes[bot.id]) return;
            await this.handle(
              {
                type: "submit_vote",
                targetPlayerId: target,
                actionId: `bot-vote-${bot.id}-${this.state.phaseRevision}`,
              },
              bot.id,
            );
          });
        });
        return;
      }
      case "SCORE_REVEAL": {
        bots.forEach((bot, i) => {
          if (this.state.bankBeansReady[bot.id]) {
            this.clearBotTimer(`bank:${bot.id}`);
            return;
          }
          const key = `bank:${bot.id}`;
          if (this.botTimers.has(key)) return;
          this.queueBot(key, botDelayMs("bank", hashStr(bot.id) + i), async () => {
            if (this.state.phase !== "SCORE_REVEAL") return;
            if (this.state.bankBeansReady[bot.id]) return;
            await this.handle(
              {
                type: "bank_the_beans",
                actionId: `bot-bank-${bot.id}-${this.state.phaseRevision}`,
              },
              bot.id,
            );
          });
        });
        return;
      }
      case "GAME_RESULTS": {
        bots.forEach((bot, i) => {
          if (this.state.rematchReady?.[bot.id]) {
            this.clearBotTimer(`rematch:${bot.id}`);
            return;
          }
          const key = `rematch:${bot.id}`;
          if (this.botTimers.has(key)) return;
          this.queueBot(key, botDelayMs("bank", hashStr(bot.id) + i), async () => {
            if (this.state.phase !== "GAME_RESULTS") return;
            if (this.state.rematchReady?.[bot.id]) return;
            await this.handle(
              {
                type: "play_again",
                actionId: `bot-rematch-${bot.id}-${this.state.phaseRevision}`,
              },
              bot.id,
            );
          });
        });
        return;
      }
      case "WAGER_SELECTION": {
        bots.forEach((bot, i) => {
          if (this.state.wagers[bot.id] !== undefined) {
            this.clearBotTimer(`wager:${bot.id}`);
            return;
          }
          const key = `wager:${bot.id}`;
          if (this.botTimers.has(key)) return;
          const p = this.state.players.find((x) => x.id === bot.id);
          const amount = botWagerAmount({
            earned: this.state.earnedThisRound[bot.id] ?? 0,
            banked: p?.stones ?? 0,
            botId: bot.id,
          });
          this.queueBot(key, botDelayMs("wager", hashStr(bot.id) + i), async () => {
            if (this.state.phase !== "WAGER_SELECTION") return;
            if (this.state.wagers[bot.id] !== undefined) return;
            await this.handle(
              {
                type: "submit_wager",
                amount,
                actionId: `bot-wager-${bot.id}-${this.state.phaseRevision}`,
              },
              bot.id,
            );
          });
        });
        return;
      }
      case "DICE": {
        if (this.state.diceSubphase !== "READY") {
          // Clear dice tap timers while tumbling / cooldown.
          for (const k of [...this.botTimers.keys()]) {
            if (k.startsWith("dice:")) this.clearBotTimer(k);
          }
          return;
        }
        const turnId = this.currentDicePlayerId();
        if (!turnId || !isBotId(turnId)) return;
        if (!this.state.diceActiveIds.includes(turnId)) return;
        const rolls = this.state.personalRollCounts[turnId] ?? 0;
        const pot = this.state.pots[turnId] ?? 0;
        // Key on turn + rolls only — not phaseRevision. Settings bumps
        // (Party Mode any-phase toggle) call nudgeBots; including revision
        // cleared the pending READY timer and restarted the full delay.
        const key = `dice:${turnId}:${rolls}`;
        if (this.botTimers.has(key)) return;
        for (const k of [...this.botTimers.keys()]) {
          if (k.startsWith("dice:") && k !== key) this.clearBotTimer(k);
        }
        const bank = botShouldBank({
          pot,
          personalRolls: rolls,
          botId: turnId,
        });
        this.queueBot(key, botDelayMs("dice", hashStr(turnId) + rolls), async () => {
          if (this.state.phase !== "DICE") return;
          if (this.state.diceSubphase !== "READY") return;
          if (this.currentDicePlayerId() !== turnId) return;
          if (bank && rolls > 0) {
            await this.handle(
              {
                type: "pull_out",
                actionId: `bot-pull-${turnId}-${rolls}-${this.state.phaseRevision}`,
              },
              turnId,
            );
          } else {
            await this.handle(
              {
                type: "roll",
                actionId: `bot-roll-${turnId}-${rolls}-${this.state.phaseRevision}`,
              },
              turnId,
            );
          }
        });
        return;
      }
      default:
        return;
    }
  }

  async handleAdminJumpPhase(
    actorId: string,
    pin: string | undefined,
    phase: Phase,
  ) {
    this.assertAdminAccess(actorId, pin);
    await this.adminEnsureRoster();
    await this.clearAlarm();
    this.clearAllBotTimers();
    this.state.notice = `Admin · jumped to ${phase}`;
    this.state.partyPrompt = null;
    this.state.pickPaused = false;

    switch (phase) {
      case "LOBBY":
        this.state.phase = "LOBBY";
        this.state.rosterLocked = false;
        this.state.seatOrder = [];
        this.state.players = this.state.players.map((p) => ({
          ...p,
          seat: null,
        }));
        this.state.phaseDeadlineAt = null;
        bump(this.state);
        break;
      case "TOPIC_SELECTION":
        await this.beginTopicSelection();
        break;
      case "DRAFT":
        await this.adminEnsureTopic();
        await this.beginDraft();
        break;
      case "CORRECTION":
        await this.adminEnsureTopic();
        await this.adminFillPicks();
        this.state.phase = "CORRECTION";
        this.state.correctionReason = "invalid";
        this.state.draftCursor = 0;
        bump(this.state);
        await this.startPickClock();
        break;
      case "REVIEW":
        // Admin jump: land on the draft-complete hold (Everyone’s in!).
        await this.adminEnsureTopic();
        await this.adminFillPicks();
        this.state.phase = "DRAFT";
        this.state.draftCursor = this.state.draftOrder.length;
        await this.beginReview();
        break;
      case "VOTING_AND_JUDGING":
        await this.adminEnsureTopic();
        await this.adminFillPicks();
        this.state.humanVotes = {};
        this.state.scores = [];
        this.state.scoresLocked = false;
        this.state.judgeStatus = "idle";
        this.state.judgeNotice = null;
        this.state.phase = "VOTING_AND_JUDGING";
        this.state.phaseDeadlineAt =
          Date.now() + RULES.humanVoteSeconds * 1000;
        this.adminSeedVoteWhys();
        bump(this.state);
        await this.setAlarmAt(this.state.phaseDeadlineAt, {
          kind: "phase",
          revision: this.state.phaseRevision,
        });
        break;
      case "SCORE_REVEAL":
        await this.adminEnsureTopic();
        await this.adminFillPicks();
        this.adminFillScores();
        this.state.phase = "SCORE_REVEAL";
        this.state.scoresLocked = true;
        this.state.judgeStatus = "ready";
        this.state.judgeNotice = null;
        this.state.phaseDeadlineAt = null;
        this.state.bankBeansReady = {};
        bump(this.state);
        break;
      case "WAGER_SELECTION":
        await this.adminEnsureTopic();
        await this.adminFillPicks();
        this.adminFillScores();
        await this.beginWagers();
        break;
      case "DICE":
        await this.adminEnsureTopic();
        await this.adminFillPicks();
        this.adminFillScores();
        this.adminSeedDice();
        await this.beginDice();
        // Skip cooldown for faster testing
        await this.unlockRoll();
        break;
      case "ROUND_RESULTS":
        await this.adminEnsureTopic();
        await this.adminFillPicks();
        this.adminFillScores();
        this.state.phase = "ROUND_RESULTS";
        this.state.diceSubphase = "SETTLED";
        this.state.phaseDeadlineAt = null;
        bump(this.state);
        break;
      case "GAME_RESULTS":
        await this.adminEnsureTopic();
        await this.adminFillPicks();
        this.adminFillScores();
        this.enterGameResults();
        this.state.phaseDeadlineAt = null;
        bump(this.state);
        break;
      default:
        throw new Error("Unknown phase");
    }
    this.nudgeBots();
  }

  async adminEnsureRoster() {
    // Need at least 2 players for most phases (caller already passed admin gate).
    while (
      this.state.players.filter((p) => p.role === "player").length <
      RULES.minPlayers
    ) {
      await this.handleAdminSpawnBots("", undefined, 1, undefined, {
        skipAuth: true,
      });
    }
    if (!this.state.rosterLocked || this.state.seatOrder.length === 0) {
      const hopeful = this.state.players.filter((p) => p.role === "player");
      const shuffled = [...hopeful];
      this.state.players = this.state.players.map((p) => {
        if (p.role !== "player") return { ...p, seat: null };
        const idx = shuffled.findIndex((s) => s.id === p.id);
        return { ...p, seat: idx };
      });
      this.state.seatOrder = shuffled.map((p) => p.id);
      this.state.rosterLocked = true;
      this.state.starterOffset = 0;
      this.state.topicRound = Math.max(0, this.state.topicRound);
      this.state.configuredTopicRounds = topicRoundsForPlayerCount(
        shuffled.length,
      );
      this.state.checkpoint = {
        stones: Object.fromEntries(
          seatedPlayers(this.state).map((p) => [p.id, p.stones]),
        ),
        topicRound: this.state.topicRound,
      };
    }
  }

  async adminEnsureTopic() {
    if (!this.state.selectedTopic) {
      this.spinShortlist();
      const opt = this.state.topicOptions[0];
      if (!opt) throw new Error("No topics");
      this.state.selectedTopic = opt;
      if (!opt.isCustom) this.state.usedTopicIds.push(opt.id);
    }
  }

  async adminFillPicks() {
    const topic = this.state.selectedTopic;
    let turn = 0;
    for (let pass = 0; pass < RULES.picksPerPlayer; pass++) {
      for (const pid of this.state.seatOrder) {
        const have = this.state.picks.filter((p) => p.playerId === pid).length;
        if (have > pass) {
          turn += 1;
          continue;
        }
        const text = chooseBotPick({
          topicId: topic?.id ?? "none",
          topicText: topic?.text ?? "",
          botId: pid,
          turnIndex: turn,
          takenNormalized: this.state.takenNormalized,
        });
        const norm = normalizePick(text);
        if (!this.state.takenNormalized.includes(norm)) {
          this.state.takenNormalized.push(norm);
        }
        this.state.picks.push({
          playerId: pid,
          text,
          pickIndex: pass,
          turnIndex: turn,
        });
        turn += 1;
      }
    }
    this.state.draftOrder = snakeDraftOrder(
      this.state.seatOrder.length,
      RULES.picksPerPlayer,
      this.state.starterOffset,
    );
    this.state.draftCursor = this.state.draftOrder.length;
  }

  adminFillScores() {
    const picksByPlayer: Record<string, string[]> = {};
    for (const pid of this.state.seatOrder) {
      picksByPlayer[pid] = this.state.picks
        .filter((pk) => pk.playerId === pid)
        .sort((a, b) => a.pickIndex - b.pickIndex)
        .map((pk) => pk.text);
    }
    const rosters = buildAnonymousRosters(this.state.seatOrder, picksByPlayer);
    const sampleWhys = [
      "Sharp range and clear topic fit — memorable Mount Rushmore.",
      "Solid variety with a few stretches; still fun to debate.",
      "Cohesive list that leans hard into the theme.",
      "Playful picks with good contrast across the four slots.",
    ];
    this.state.scores = neutralJudgments(rosters).map((s, i) => ({
      ...s,
      explanation: sampleWhys[i % sampleWhys.length]!,
      aiFallback: false,
      earned: 20 + (s.aiAward ?? 20),
      votes: i === 0 ? 1 : 0,
    }));
    this.state.earnedThisRound = Object.fromEntries(
      this.state.scores.map((s) => [s.playerId, s.earned]),
    );
    this.state.scoresLocked = true;
    this.state.judgeStatus = "ready";
    this.state.judgeNotice = null;
    this.state.lastJudgeOutcome = "ok";
    this.state.lastJudgeFallbackReason = null;
    this.state.lastJudgeModel = "admin";
    this.state.lastJudgeProvider = null;
    this.state.lastJudgeLatencyMs = null;
  }
  adminSeedVoteWhys() {
    if (this.state.scores.length > 0) return;
    const picksByPlayer: Record<string, string[]> = {};
    for (const pid of this.state.seatOrder) {
      picksByPlayer[pid] = this.state.picks
        .filter((pk) => pk.playerId === pid)
        .sort((a, b) => a.pickIndex - b.pickIndex)
        .map((pk) => pk.text);
    }
    const rosters = buildAnonymousRosters(this.state.seatOrder, picksByPlayer);
    const sampleWhys = [
      "Sharp range and clear topic fit — memorable Mount Rushmore.",
      "Solid variety with a few stretches; still fun to debate.",
      "Cohesive list that leans hard into the theme.",
      "Playful picks with good contrast across the four slots.",
    ];
    this.state.scores = neutralJudgments(rosters).map((s, i) => ({
      ...s,
      explanation: sampleWhys[i % sampleWhys.length]!,
      aiFallback: false,
      earned: 0,
      votes: 0,
    }));
    this.state.scoresLocked = false;
    this.state.judgeStatus = "ready";
  }

  adminSeedDice() {
    this.state.wagers = {};
    this.state.pots = {};
    this.state.protectedStones = {};
    this.state.personalRollCounts = {};
    this.state.diceActiveIds = [];
    this.state.lastDice = null;
    for (const pid of this.state.seatOrder) {
      const p = this.state.players.find((x) => x.id === pid)!;
      const E = this.state.earnedThisRound[pid] ?? 20;
      const B = p.stones;
      const W = Math.min(10, E + B);
      const locked = applyWager({ banked: B, earned: E, wager: W });
      this.state.wagers[pid] = W;
      this.state.protectedStones[pid] = locked.protected;
      this.state.pots[pid] = locked.pot;
      this.state.personalRollCounts[pid] = 0;
      p.stones = locked.bankedAfter;
      this.state.diceActiveIds.push(pid);
    }
  }

  handleVoidTopic(id: string) {
    if (!this.requireHost(id)) throw new Error("Host only");
    // After voting/scoring, topic is a required step — no void/skip escape.
    if (
      this.state.scoresLocked ||
      this.state.phase === "SCORE_REVEAL" ||
      this.state.phase === "WAGER_SELECTION" ||
      this.state.phase === "DICE" ||
      this.state.phase === "ROUND_RESULTS" ||
      this.state.phase === "VOTING_AND_JUDGING"
    ) {
      throw new Error("Topic is required — finish the round");
    }
    throw new Error("Cannot void topic now");
  }

  async onPhaseTimeout() {
    switch (this.state.phase) {
      case "TOPIC_SELECTION":
        // No auto-advance — topic pick has no timer.
        break;
      case "REVIEW":
        await this.beginVoting();
        break;
      case "VOTING_AND_JUDGING":
        await this.finalizeScores();
        break;
      default:
        break;
    }
  }

  async checkHostFailover() {
    const host = this.state.players.find((p) => p.isHost);
    if (
      host &&
      (host.connected ||
        this.leaveTimers.has(host.id) ||
        Date.now() - this.state.hostLastSeenAt < DISCONNECT_GRACE_MS)
    ) {
      return;
    }
    const elapsed = Date.now() - this.state.hostLastSeenAt;
    if (elapsed > RULES.hostFailoverSeconds * 1000) {
      const before = host?.id ?? null;
      this.ensureHost();
      const after = this.state.players.find((p) => p.isHost)?.id ?? null;
      if (after && after !== before) {
        bump(this.state);
        await this.persist();
        this.broadcastState();
      }
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/profiles" || url.pathname.startsWith("/profiles/")) {
      const id = env.Profiles.idFromName("hub");
      return env.Profiles.get(id).fetch(request);
    }
    return (
      (await routePartykitRequest(request, env)) ||
      new Response("Not Found", { status: 404 })
    );
  },
} satisfies ExportedHandler<Env>;
