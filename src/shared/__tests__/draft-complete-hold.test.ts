import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import type { Connection } from "partyserver";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RULES } from "../rules";
import { createTestServer } from "../../../test/party-server-harness";
import { lockCurrentPastGuard } from "../../../test/draft-lock";

const reviewPanel = readFileSync(
  resolve(__dirname, "../../components/ReviewPanel.tsx"),
  "utf8",
);
const draftPanel = readFileSync(
  resolve(__dirname, "../../components/DraftPanel.tsx"),
  "utf8",
);
const draftBoard = readFileSync(
  resolve(__dirname, "../../components/DraftBoard.tsx"),
  "utf8",
);
const room = readFileSync(
  resolve(__dirname, "../../components/RoomClient.tsx"),
  "utf8",
);
const css = readFileSync(resolve(__dirname, "../../app/globals.css"), "utf8");
const rulesSrc = readFileSync(resolve(__dirname, "../rules.ts"), "utf8");

const START = 1_900_000_000_000;

function draftGame() {
  const harness = createTestServer("HOLD");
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
  return {
    server,
    harness,
    async fire() {
      assert.notEqual(harness.deadline(), null, "expected a scheduled deadline");
      vi.setSystemTime(harness.deadline()!);
      // Storage consumes the physical alarm before invoking onAlarm.
      harness.setDeadline(null);
      await server.onAlarm();
    },
  };
}

describe("draft-complete hold before voting", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(START);
  });
  afterEach(() => vi.useRealTimers());

  it("uses a 1–1.5s server hold when reviewSeconds is 0", () => {
    expect(RULES.reviewSeconds).toBe(0);
    expect(RULES.draftCompleteHoldMs).toBeGreaterThanOrEqual(1000);
    expect(RULES.draftCompleteHoldMs).toBeLessThanOrEqual(1500);
    expect(rulesSrc).toMatch(/draftCompleteHoldMs:\s*1300/);
  });

  it("enters REVIEW with a deadline after the last lock-in", async () => {
    const { server, harness } = draftGame();
    await server.beginDraft();
    // Two seats × four picks = 8 turns.
    const texts = ["a", "b", "c", "d", "e", "f", "g", "h"];
    for (let i = 0; i < texts.length; i++) {
      await lockCurrentPastGuard(server, texts[i]!);
    }
    expect(server.state.phase).toBe("REVIEW");
    const expected = Date.now() + RULES.draftCompleteHoldMs;
    expect(server.state.phaseDeadlineAt).toBe(expected);
    expect(harness.deadline()).toBe(expected);
  });

  it("advances to voting together when the hold alarm fires", async () => {
    const { server } = draftGame();
    await server.beginDraft();
    const texts = ["a", "b", "c", "d", "e", "f", "g", "h"];
    for (let i = 0; i < texts.length; i++) {
      await lockCurrentPastGuard(server, texts[i]!);
    }
    expect(server.state.phase).toBe("REVIEW");
    const holdEnds = server.state.phaseDeadlineAt!;
    vi.setSystemTime(holdEnds + 1);
    await server.onPhaseTimeout();
    expect(server.state.phase).toBe("VOTING_AND_JUDGING");
  });

  it("is idempotent if beginReview is called twice", async () => {
    const { server, harness } = draftGame();
    server.state.phase = "DRAFT";
    server.state.draftOrder = [0, 1];
    server.state.draftCursor = 2;
    await server.beginReview();
    const firstDeadline = server.state.phaseDeadlineAt;
    const firstAlarm = harness.deadline();
    await server.beginReview();
    expect(server.state.phase).toBe("REVIEW");
    expect(server.state.phaseDeadlineAt).toBe(firstDeadline);
    expect(harness.deadline()).toBe(firstAlarm);
  });

  it("does not double-start voting if skip + beginVoting both fire", async () => {
    const { server } = draftGame();
    server.state.phase = "REVIEW";
    server.state.phaseDeadlineAt = START + RULES.draftCompleteHoldMs;
    server.state.selectedTopic = {
      id: "t1",
      text: "Best snacks",
      scope: "everyday",
      scopeBoundary: "food",
    };
    server.state.seatOrder = ["A", "B"];
    server.state.picks = [];
    await server.handleSkipReview("A");
    expect(server.state.phase).toBe("VOTING_AND_JUDGING");
    const jobId = server.state.judgeJobId;
    const deadline = server.state.phaseDeadlineAt;
    // Stale REVIEW wake that somehow calls beginVoting again must no-op.
    await server.beginVoting();
    expect(server.state.phase).toBe("VOTING_AND_JUDGING");
    expect(server.state.judgeJobId).toBe(jobId);
    expect(server.state.phaseDeadlineAt).toBe(deadline);
  });

  it("still advances if the last picker disconnects during the hold", async () => {
    const g = draftGame();
    const { server } = g;
    await server.beginDraft();
    const texts = ["a", "b", "c", "d", "e", "f", "g", "h"];
    for (let i = 0; i < texts.length; i++) {
      await lockCurrentPastGuard(server, texts[i]!);
    }
    expect(server.state.phase).toBe("REVIEW");
    expect(g.harness.deadline()).toBe(
      Date.now() + RULES.draftCompleteHoldMs,
    );
    // Soft-disconnect last seat mid-hold — REVIEW alarm stays room-owned.
    const conn = { id: "B", send() {} } as unknown as Connection;
    server.onClose(conn, 1000, "", true);
    expect(server.state.players.find((p) => p.id === "B")?.connected).toBe(false);
    expect(server.state.phase).toBe("REVIEW");
    await g.fire();
    expect(server.state.phase).toBe("VOTING_AND_JUDGING");
  });

  it("keeps everyone on the draft board for the quiet REVIEW hold", () => {
    expect(room).toMatch(/RULES\.reviewSeconds <= 0/);
    expect(room).toMatch(/case "REVIEW":/);
    expect(draftPanel).toMatch(/quietHold/);
    expect(draftPanel).toMatch(/highlightLastPick=\{quietHold\}/);
    expect(draftPanel).not.toMatch(/Everyone&apos;s in!|Everyone's in!/);
    expect(reviewPanel).toMatch(/draftCompleteHoldMs|reviewSeconds/);
    expect(rulesSrc).toMatch(/Quiet pause after the last draft lock-in/);
  });

  it("marks the just-filled cell softly — no banner / overlay / toast", () => {
    expect(draftBoard).toMatch(/draft-board-cell-fresh/);
    expect(draftBoard).toMatch(/highlightLastPick/);
    expect(css).toMatch(/\.draft-board-cell-fresh/);
    expect(css).not.toMatch(/\.draft-last-pick-text/);
    expect(css).not.toMatch(/\.draft-all-in-title/);
  });
});
