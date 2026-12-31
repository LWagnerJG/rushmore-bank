import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyRoomState } from "../types";
import { projectPublicState } from "../engine/public-state";
import { RULES } from "../rules";
import { createTestServer } from "../../../test/party-server-harness";
import {
  emptyProfileStats,
  isNewPersonalAllTimeHigh,
  loadProfileStats,
  personalBestStatusForGame,
  recordGameResult,
} from "@/lib/profile-stats";

const panel = readFileSync(
  resolve(__dirname, "../../components/ResultsPanel.tsx"),
  "utf8",
);
const hook = readFileSync(
  resolve(__dirname, "../../hooks/useGameRoom.ts"),
  "utf8",
);
const css = readFileSync(resolve(__dirname, "../../app/globals.css"), "utf8");

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

function seatPlayers(
  rows: Array<{ id: string; name: string; stones: number; host?: boolean }>,
) {
  return rows.map((r, seat) => ({
    id: r.id,
    name: r.name,
    stones: r.stones,
    connected: true,
    isHost: Boolean(r.host),
    role: "player" as const,
    seat,
    joinedAt: 1,
  }));
}

describe("personal all-time high", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("window", {
      localStorage: globalThis.localStorage,
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("celebrates the first finished game", () => {
    expect(isNewPersonalAllTimeHigh(40, 0, 0)).toBe(true);
    expect(isNewPersonalAllTimeHigh(1, 0, 0)).toBe(true);
  });

  it("requires a strict beat of the prior personal best", () => {
    expect(isNewPersonalAllTimeHigh(501, 500, 1)).toBe(true);
    expect(isNewPersonalAllTimeHigh(500, 500, 1)).toBe(false);
    expect(isNewPersonalAllTimeHigh(400, 500, 1)).toBe(false);
  });

  it("regression: 500 then 400 does not celebrate again", () => {
    const clientId = "friend-phone";
    const first = recordGameResult({
      clientId,
      gameId: "ROOM1:1",
      score: 512,
      won: true,
      rank: 1,
    });
    expect(first?.newPersonalBest).toBe(true);
    expect(first?.bestScore).toBe(512);

    const second = recordGameResult({
      clientId,
      gameId: "ROOM1:2",
      score: 400,
      won: false,
      rank: 2,
    });
    expect(second?.newPersonalBest).toBe(false);
    expect(second?.bestScore).toBe(512);
    expect(loadProfileStats(clientId).bestScore).toBe(512);

    // Reconnect / already-recorded path must agree.
    expect(
      personalBestStatusForGame(loadProfileStats(clientId), "ROOM1:2", 400),
    ).toBe(false);
    expect(
      personalBestStatusForGame(loadProfileStats(clientId), "ROOM1:1", 512),
    ).toBe(true);
  });

  it("ties with the prior best are not a new high", () => {
    const clientId = "tie-phone";
    expect(
      recordGameResult({
        clientId,
        gameId: "T1",
        score: 220,
        won: true,
      })?.newPersonalBest,
    ).toBe(true);
    expect(
      recordGameResult({
        clientId,
        gameId: "T2",
        score: 220,
        won: true,
      })?.newPersonalBest,
    ).toBe(false);
  });

  it("rename / rejoin keeps the same device bestScore identity", () => {
    const clientId = "stable-device";
    recordGameResult({
      clientId,
      gameId: "A:1",
      score: 300,
      won: true,
      nickname: "Sam",
    });
    const next = recordGameResult({
      clientId,
      gameId: "B:1",
      score: 280,
      won: false,
      nickname: "Sammy",
    });
    expect(next?.newPersonalBest).toBe(false);
    expect(loadProfileStats(clientId).bestScore).toBe(300);
  });

  it("separate devices keep separate personal highs", () => {
    expect(
      recordGameResult({
        clientId: "phone-a",
        gameId: "G:1",
        score: 100,
        won: true,
      })?.newPersonalBest,
    ).toBe(true);
    expect(
      recordGameResult({
        clientId: "phone-b",
        gameId: "G:1",
        score: 80,
        won: false,
      })?.newPersonalBest,
    ).toBe(true);
    expect(loadProfileStats("phone-a").bestScore).toBe(100);
    expect(loadProfileStats("phone-b").bestScore).toBe(80);
  });

  it("reconnect status stays false for a non-best when ledger exists", () => {
    const stats = {
      ...emptyProfileStats(),
      gamesPlayed: 2,
      bestScore: 512,
      recordedGameIds: ["g1", "g2"],
      gameLedger: [
        { gameId: "g1", score: 512, rank: 1, beans: 512 },
        { gameId: "g2", score: 400, rank: 2, beans: 200 },
      ],
    };
    expect(personalBestStatusForGame(stats, "g2", 400)).toBe(false);
    expect(personalBestStatusForGame(stats, "g1", 512)).toBe(true);
  });
});

describe("room all-time high (server mark)", () => {
  it("projects ATH onto public state", () => {
    const state = emptyRoomState("ATH1");
    state.phase = "GAME_RESULTS";
    state.gameOver = true;
    state.players = seatPlayers([
      { id: "a", name: "Luke", stones: 120, host: true },
      { id: "b", name: "Sam", stones: 80 },
    ]);
    state.allTimeHigh = { score: 120, name: "Luke", at: 99 };
    state.newAllTimeHigh = true;
    const pub = projectPublicState(state, "a");
    expect(pub.allTimeHigh).toEqual({ score: 120, name: "Luke", at: 99 });
    expect(pub.newAllTimeHigh).toBe(true);
  });

  it("records a new room ATH when standings beat the previous mark", () => {
    const { server } = createTestServer("ATHN");
    server.state.players = seatPlayers([
      { id: "A", name: "Luke", stones: 142, host: true },
      { id: "B", name: "Sam", stones: 90 },
    ]);
    server.state.allTimeHigh = { score: 100, name: "Sam", at: 1 };
    server.enterGameResults();
    expect(server.state.phase).toBe("GAME_RESULTS");
    expect(server.state.allTimeHigh).toEqual({
      score: 142,
      name: "Luke",
      at: expect.any(Number),
    });
    expect(server.state.newAllTimeHigh).toBe(true);
  });

  it("keeps the prior room ATH when nobody beats it", () => {
    const { server } = createTestServer("ATHK");
    server.state.players = seatPlayers([
      { id: "A", name: "Luke", stones: 80, host: true },
      { id: "B", name: "Sam", stones: 70 },
    ]);
    server.state.allTimeHigh = { score: 160, name: "Sam", at: 5 };
    server.enterGameResults();
    expect(server.state.allTimeHigh).toEqual({
      score: 160,
      name: "Sam",
      at: 5,
    });
    expect(server.state.newAllTimeHigh).toBe(false);
  });

  it("preserves room ATH across rematch and clears the new-record flag", async () => {
    const { server } = createTestServer("ATHR");
    server.state.phase = "GAME_RESULTS";
    server.state.gameOver = true;
    server.state.code = "ATHR";
    server.state.players = seatPlayers([
      { id: "A", name: "Luke", stones: 120, host: true },
      { id: "B", name: "Sam", stones: 80 },
    ]);
    server.state.allTimeHigh = { score: 120, name: "Luke", at: 9 };
    server.state.newAllTimeHigh = true;
    await server.handlePlayAgain("A");
    await server.handlePlayAgain("B");
    expect(server.state.phase).toBe("LOBBY");
    expect(server.state.allTimeHigh).toEqual({
      score: 120,
      name: "Luke",
      at: 9,
    });
    expect(server.state.newAllTimeHigh).toBe(false);
    expect(
      server.state.players.every((p) => p.stones === RULES.startBalance),
    ).toBe(true);
  });
});

describe("all-time high UI wiring", () => {
  it("gates the badge on personal best — not room newAllTimeHigh", () => {
    expect(panel).toMatch(/newPersonalBest/);
    expect(panel).toMatch(/New all-time high!/);
    expect(panel).toMatch(/you\.stones/);
    expect(panel).not.toMatch(/state\.newAllTimeHigh/);
    expect(panel).not.toMatch(/state\.allTimeHigh/);
    expect(panel).not.toMatch(/All-time high:/);
    expect(hook).toMatch(/newPersonalBest/);
    expect(hook).toMatch(/personalBestStatusForGame/);
    expect(hook).toMatch(/recordGameResult/);
    expect(css).toMatch(/\.endgame-ath-badge/);
    expect(css).toMatch(/var\(--coral\)/);
  });
});
