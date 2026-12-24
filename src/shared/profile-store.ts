/**
 * Shared all-time profile stats shape + merge helpers.
 * Used by the client and the PartyServer ProfileHub Durable Object.
 */

/** One finished game — kept so All-Time Beans can be recomputed later. */
export type StoredGameLedgerEntry = {
  gameId: string;
  score: number;
  /** Competition rank (1-based); ties share a rank. */
  rank: number;
  /** Weighted beans: score / rank, one decimal. */
  beans: number;
};

export type StoredProfileStats = {
  wins: number;
  gamesPlayed: number;
  bestScore: number;
  winStreak: number;
  recordedGameIds: string[];
  /** Sum of final stone totals across recorded games. */
  totalBeans: number;
  /**
   * Place-weighted all-time beans (1st=100%, 2nd=50%, 3rd≈33.3%, …).
   * Distinct from totalBeans (raw sum of scores).
   */
  allTimeBeans: number;
  /** Recent finished games with place — for audit / recomputation. */
  gameLedger?: StoredGameLedgerEntry[];
  /** Last known display name (for Safari↔PWA merge hints). */
  nickname?: string;
  /** ISO time of last server write. */
  updatedAt?: string;
  /** True when any values came from a recovered/imported source. */
  imported?: boolean;
};

export type NicknameSighting = {
  deviceId: string;
  nickname: string;
  seenAt: number;
  roomCode?: string;
  wins: number;
  gamesPlayed: number;
};

export type MergeCandidate = {
  deviceId: string;
  nickname: string;
  wins: number;
  gamesPlayed: number;
  bestScore: number;
  seenAt: number;
};

const MAX_RECORDED_IDS = 80;

export function emptyStoredProfileStats(): StoredProfileStats {
  return {
    wins: 0,
    gamesPlayed: 0,
    bestScore: 0,
    winStreak: 0,
    recordedGameIds: [],
    totalBeans: 0,
    allTimeBeans: 0,
    gameLedger: [],
  };
}

export function normalizeNickname(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function mergeGameLedgers(
  a: StoredGameLedgerEntry[] | undefined,
  b: StoredGameLedgerEntry[] | undefined,
): StoredGameLedgerEntry[] {
  const byId = new Map<string, StoredGameLedgerEntry>();
  for (const e of [...(a ?? []), ...(b ?? [])]) {
    if (!e?.gameId) continue;
    if (!byId.has(e.gameId)) byId.set(e.gameId, e);
  }
  return Array.from(byId.values()).slice(-MAX_RECORDED_IDS);
}

/** Prefer higher totals; union game ids; keep the longer streak when games match. */
export function mergeStoredProfileStats(
  a: StoredProfileStats,
  b: StoredProfileStats,
): StoredProfileStats {
  const ids = Array.from(
    new Set([...(a.recordedGameIds ?? []), ...(b.recordedGameIds ?? [])]),
  ).slice(-MAX_RECORDED_IDS);
  const gamesPlayed = Math.max(a.gamesPlayed, b.gamesPlayed, ids.length);
  const wins = Math.max(a.wins, b.wins);
  const bestScore = Math.max(a.bestScore, b.bestScore);
  const totalBeans = Math.max(a.totalBeans ?? 0, b.totalBeans ?? 0);
  const gameLedger = mergeGameLedgers(a.gameLedger, b.gameLedger);
  // Prefer ledger recompute when either side has place history; else max.
  const fromLedger = gameLedger.reduce((sum, e) => sum + (e.beans || 0), 0);
  const allTimeBeans =
    gameLedger.length > 0
      ? Math.round(fromLedger * 10) / 10
      : Math.max(a.allTimeBeans ?? 0, b.allTimeBeans ?? 0);
  const winStreak =
    a.gamesPlayed === b.gamesPlayed
      ? Math.max(a.winStreak, b.winStreak)
      : a.gamesPlayed > b.gamesPlayed
        ? a.winStreak
        : b.winStreak;
  const nickname =
    (a.updatedAt ?? "") >= (b.updatedAt ?? "")
      ? a.nickname || b.nickname
      : b.nickname || a.nickname;
  return {
    wins,
    gamesPlayed,
    bestScore,
    winStreak,
    recordedGameIds: ids,
    totalBeans,
    allTimeBeans,
    gameLedger,
    nickname,
    updatedAt: new Date().toISOString(),
    imported: Boolean(a.imported || b.imported),
  };
}

export function applyGameToStoredStats(
  prev: StoredProfileStats,
  input: {
    gameId: string;
    score: number;
    won: boolean;
    rank?: number;
    beans?: number;
  },
): StoredProfileStats | null {
  if (prev.recordedGameIds.includes(input.gameId)) return null;
  const recordedGameIds = [...prev.recordedGameIds, input.gameId].slice(
    -MAX_RECORDED_IDS,
  );
  const rank = Math.max(1, Math.floor(input.rank ?? (input.won ? 1 : 2)));
  const beans =
    input.beans != null
      ? Math.round(Math.max(0, input.beans) * 10) / 10
      : Math.round((Math.max(0, input.score) / rank) * 10) / 10;
  const gameLedger = [
    ...(prev.gameLedger ?? []),
    { gameId: input.gameId, score: Math.max(0, input.score), rank, beans },
  ].slice(-MAX_RECORDED_IDS);
  return {
    ...prev,
    wins: prev.wins + (input.won ? 1 : 0),
    gamesPlayed: prev.gamesPlayed + 1,
    bestScore: Math.max(prev.bestScore, input.score),
    winStreak: input.won ? prev.winStreak + 1 : 0,
    recordedGameIds,
    totalBeans: (prev.totalBeans ?? 0) + Math.max(0, input.score),
    allTimeBeans: Math.round(((prev.allTimeBeans ?? 0) + beans) * 10) / 10,
    gameLedger,
    updatedAt: new Date().toISOString(),
  };
}

export function isValidDeviceId(id: string | null | undefined): boolean {
  if (!id || typeof id !== "string") return false;
  if (id === "ssr" || id === "local") return false;
  if (id.length < 8 || id.length > 80) return false;
  return /^[A-Za-z0-9:_-]+$/.test(id);
}
