import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  draftEntryGuardActive,
  draftEntryGuardRemainingMs,
} from "@/lib/draft-turn-guard";
import { RULES } from "../rules";
import { createTestServer } from "../../../test/party-server-harness";
import { isAlwaysQuietRaceError, isBenignRaceError } from "@/hooks/useGameRoom";

const draftPanel = readFileSync(
  resolve(__dirname, "../../components/DraftPanel.tsx"),
  "utf8",
);
const css = readFileSync(resolve(__dirname, "../../app/globals.css"), "utf8");
const rulesSrc = readFileSync(resolve(__dirname, "../rules.ts"), "utf8");

const START = 1_900_000_000_000;

function twoSeatDraft() {
  const harness = createTestServer("STASH");
  const { server } = harness;
  server.state.players = ["A", "B"].map((id, seat) => ({
    id,
    name: id,
    seat,
    connected: true,
    isHost: seat === 0,
    role: "player" as const,
    stones: 20,
    joinedAt: START,
  }));
  server.state.seatOrder = ["A", "B"];
  server.state.rosterLocked = true;
  server.state.selectedTopic = {
    id: "t1",
    text: "Best snacks",
    scope: "everyday",
    scopeBoundary: "food",
  };
  return { server, harness };
}

describe("draft turn stash/entry guard", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
  });
  afterEach(() => vi.useRealTimers());

  it("uses a ~0.5–1s server guard window", () => {
    expect(RULES.draftTurnEntryGuardMs).toBeGreaterThanOrEqual(500);
    expect(RULES.draftTurnEntryGuardMs).toBeLessThanOrEqual(1000);
    expect(rulesSrc).toMatch(/draftTurnEntryGuardMs:\s*900/);
  });

  it("helper: active until the window elapses", () => {
    expect(draftEntryGuardActive(START, START)).toBe(true);
    expect(draftEntryGuardActive(START, START + 899)).toBe(true);
    expect(draftEntryGuardActive(START, START + 900)).toBe(false);
    expect(draftEntryGuardActive(null, START)).toBe(false);
    expect(draftEntryGuardRemainingMs(START, START + 100)).toBe(800);
    expect(draftEntryGuardRemainingMs(START, START + 900)).toBe(0);
  });

  it("stamps draftTurnStartedAt when a seat’s clock starts", async () => {
    const { server } = twoSeatDraft();
    await server.beginDraft();
    expect(server.state.phase).toBe("DRAFT");
    expect(server.state.draftTurnStartedAt).toBe(START);
    expect(server.currentDraftPlayerId()).toBe("A");
  });

  it("rejects lock_in during the guard, then accepts after", async () => {
    const { server } = twoSeatDraft();
    await server.beginDraft();
    await expect(server.handleLockIn("A", "chips")).rejects.toThrow(
      /Turn just started/,
    );
    expect(server.state.picks).toHaveLength(0);
    expect(server.state.draftCursor).toBe(0);

    vi.setSystemTime(START + RULES.draftTurnEntryGuardMs);
    await server.handleLockIn("A", "chips");
    expect(server.state.picks).toHaveLength(1);
    expect(server.state.draftCursor).toBe(1);
    // Next seat gets a fresh stamp.
    expect(server.state.draftTurnStartedAt).toBe(
      START + RULES.draftTurnEntryGuardMs,
    );
  });

  it("lets bots lock in during the guard (no stash UI / fastBots)", async () => {
    const { server } = twoSeatDraft();
    server.state.players = [
      {
        id: "bot-ana",
        name: "Ana",
        seat: 0,
        connected: true,
        isHost: true,
        role: "player",
        stones: 20,
        joinedAt: START,
      },
      {
        id: "B",
        name: "B",
        seat: 1,
        connected: true,
        isHost: false,
        role: "player",
        stones: 20,
        joinedAt: START,
      },
    ];
    server.state.seatOrder = ["bot-ana", "B"];
    await server.beginDraft();
    expect(server.state.draftTurnStartedAt).toBe(START);
    await server.handleLockIn("bot-ana", "chips");
    expect(server.state.picks).toHaveLength(1);
    expect(server.state.draftCursor).toBe(1);
  });

  it("restamps on each advance and clears on REVIEW", async () => {
    const { server } = twoSeatDraft();
    await server.beginDraft();
    vi.setSystemTime(START + RULES.draftTurnEntryGuardMs);
    await server.handleLockIn("A", "a");
    expect(server.state.draftTurnStartedAt).toBe(
      START + RULES.draftTurnEntryGuardMs,
    );

    // Still guarded for B right after the handoff.
    vi.setSystemTime(START + RULES.draftTurnEntryGuardMs + 50);
    await expect(server.handleLockIn("B", "b")).rejects.toThrow(
      /Turn just started/,
    );

    // Finish the remaining 7 picks (2×4 − 1), advancing past each guard.
    let t = START + RULES.draftTurnEntryGuardMs * 2;
    const texts = ["b", "c", "d", "e", "f", "g", "h"];
    for (const text of texts) {
      vi.setSystemTime(t);
      const turnId = server.currentDraftPlayerId();
      assert.ok(turnId);
      await server.handleLockIn(turnId, text);
      t += RULES.draftTurnEntryGuardMs;
    }
    expect(server.state.phase).toBe("REVIEW");
    expect(server.state.draftTurnStartedAt).toBeNull();
  });

  it("swallows Turn just started as a quiet race error", () => {
    expect(isBenignRaceError("Turn just started")).toBe(true);
    expect(isAlwaysQuietRaceError("Turn just started")).toBe(true);
  });

  it("DraftPanel stashes during the guard and dims Lock in", () => {
    expect(draftPanel).toMatch(/draftEntryGuardActive/);
    expect(draftPanel).toMatch(/draftTurnStartedAt/);
    expect(draftPanel).toMatch(/draft-pick-submit-guard/);
    expect(draftPanel).toMatch(/entryGuarded/);
    expect(draftPanel).toMatch(/addToQueue\(selection\)/);
    expect(css).toMatch(/\.draft-pick-submit\.draft-pick-submit-guard/);
  });
});
