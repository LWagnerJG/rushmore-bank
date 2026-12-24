import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatAllTimeBeans,
  weightedBeansForPlace,
} from "@/lib/all-time-beans";
import {
  emptyProfileStats,
  recordGameResult,
  standingRankForPlayer,
} from "@/lib/profile-stats";

const sheet = readFileSync(
  resolve(__dirname, "../../components/SettingsSheet.tsx"),
  "utf8",
);
const room = readFileSync(
  resolve(__dirname, "../../components/RoomClient.tsx"),
  "utf8",
);
const home = readFileSync(
  resolve(__dirname, "../../components/HomePage.tsx"),
  "utf8",
);
const dice = readFileSync(
  resolve(__dirname, "../../components/DicePanel.tsx"),
  "utf8",
);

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

describe("weightedBeansForPlace", () => {
  it("gives full / half / third by rank and rounds to 1 decimal", () => {
    expect(weightedBeansForPlace(100, 1)).toBe(100);
    expect(weightedBeansForPlace(100, 2)).toBe(50);
    expect(weightedBeansForPlace(100, 3)).toBe(33.3);
    expect(weightedBeansForPlace(90, 4)).toBe(22.5);
  });

  it("formats display values", () => {
    expect(formatAllTimeBeans(100)).toBe("100");
    expect(formatAllTimeBeans(33.3)).toBe("33.3");
  });
});

describe("standingRankForPlayer", () => {
  it("uses competition ranks so ties share a place", () => {
    const players = [
      { id: "a", name: "Ada", stones: 40, role: "player" },
      { id: "b", name: "Bea", stones: 40, role: "player" },
      { id: "c", name: "Cy", stones: 10, role: "player" },
      { id: "s", name: "Spec", stones: 99, role: "spectator" },
    ];
    expect(standingRankForPlayer(players, "a")).toBe(1);
    expect(standingRankForPlayer(players, "b")).toBe(1);
    expect(standingRankForPlayer(players, "c")).toBe(3);
    expect(standingRankForPlayer(players, "s")).toBeNull();
  });
});

describe("all-time beans persistence", () => {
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

  it("accumulates place-weighted beans and keeps a ledger", () => {
    const clientId = "beans-client";
    const first = recordGameResult({
      clientId,
      gameId: "G1",
      score: 100,
      won: true,
      rank: 1,
    });
    expect(first?.allTimeBeans).toBe(100);
    const second = recordGameResult({
      clientId,
      gameId: "G2",
      score: 100,
      won: false,
      rank: 3,
    });
    expect(second?.allTimeBeans).toBe(133.3);
    expect(second?.gameLedger).toHaveLength(2);
    expect(second?.gameLedger[1]).toMatchObject({
      score: 100,
      rank: 3,
      beans: 33.3,
    });
  });

  it("starts at zero when no historical ledger existed", () => {
    expect(emptyProfileStats().allTimeBeans).toBe(0);
    expect(emptyProfileStats().gameLedger).toEqual([]);
  });
});

describe("all-time beans UI placement", () => {
  it("shows All-time beans only in Settings — not lobby or dice", () => {
    expect(sheet).toMatch(/profile-alltime-beans/);
    expect(sheet).toMatch(/All-time beans/);
    expect(sheet).toMatch(/formatAllTimeBeans/);
    // Always visible (even at 0) with place-weighting hint
    expect(sheet).toMatch(/1st 100% · 2nd 50% · 3rd 33%/);
    expect(sheet).toMatch(/profile-alltime-beans-hint/);
    expect(sheet).toMatch(/stats\.allTimeBeans \?\? 0/);
    expect(room).not.toMatch(/All-time beans|allTimeBeans|profile-alltime/);
    expect(home).not.toMatch(/All-time beans|profile-alltime-beans/);
    expect(dice).not.toMatch(/All-time beans|allTimeBeans/);
  });
});
