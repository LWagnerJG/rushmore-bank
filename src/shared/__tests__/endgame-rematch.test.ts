import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { emptyRoomState } from "../types";
import { projectPublicState } from "../engine/public-state";
import { RULES } from "../rules";
import { createTestServer } from "../../../test/party-server-harness";

const panel = readFileSync(
  resolve(__dirname, "../../components/ResultsPanel.tsx"),
  "utf8",
);
const list = readFileSync(
  resolve(__dirname, "../../components/ResultsRevealList.tsx"),
  "utf8",
);
const css = readFileSync(
  resolve(__dirname, "../../app/globals.css"),
  "utf8",
);

describe("endgame winner + rematch", () => {
  it("projects rematch ready counts without leaking maps", () => {
    const state = emptyRoomState("END");
    state.phase = "GAME_RESULTS";
    state.gameOver = true;
    state.players = [
      {
        id: "a",
        name: "Ada",
        stones: 90,
        connected: true,
        isHost: true,
        role: "player",
        seat: 0,
        joinedAt: 1,
      },
      {
        id: "b",
        name: "Bea",
        stones: 40,
        connected: true,
        isHost: false,
        role: "player",
        seat: 1,
        joinedAt: 1,
      },
    ];
    state.rematchReady = { a: true };
    const pub = projectPublicState(state, "a");
    expect(pub.rematchReadyCast).toBe(1);
    expect(pub.rematchReadyNeeded).toBe(2);
    expect(pub.rematchReadyIds).toEqual(["a"]);
    expect(pub.myRematchReady).toBe(true);
    expect(JSON.stringify(pub)).not.toMatch(/"rematchReady":\{/);
  });

  it("resets same room/players when everyone taps rematch", async () => {
    const { server } = createTestServer("ABCD");
    server.state.phase = "GAME_RESULTS";
    server.state.gameOver = true;
    server.state.code = "ABCD";
    server.state.players = [
      {
        id: "A",
        name: "Ada",
        stones: 80,
        connected: true,
        isHost: true,
        role: "player",
        seat: 0,
        joinedAt: 1,
      },
      {
        id: "B",
        name: "Bea",
        stones: 50,
        connected: true,
        isHost: false,
        role: "player",
        seat: 1,
        joinedAt: 1,
      },
    ];
    await server.handlePlayAgain("A");
    expect(server.state.phase).toBe("GAME_RESULTS");
    expect(server.state.rematchReady.A).toBe(true);
    await server.handlePlayAgain("B");
    expect(server.state.phase).toBe("LOBBY");
    expect(server.state.code).toBe("ABCD");
    expect(server.state.players.map((p) => p.id).sort()).toEqual(["A", "B"]);
    expect(
      server.state.players.every((p) => p.stones === RULES.startBalance),
    ).toBe(true);
    expect(server.state.gameOver).toBe(false);
  });

  it("keeps stateVersion monotonic across rematch so clients accept LOBBY", async () => {
    const { server } = createTestServer("RMVV");
    server.state.phase = "GAME_RESULTS";
    server.state.gameOver = true;
    server.state.stateVersion = 12;
    server.state.code = "RMVV";
    server.state.players = [
      {
        id: "A",
        name: "Ada",
        stones: 80,
        connected: true,
        isHost: true,
        role: "player",
        seat: 0,
        joinedAt: 1,
      },
      {
        id: "B",
        name: "Bea",
        stones: 50,
        connected: true,
        isHost: false,
        role: "player",
        seat: 1,
        joinedAt: 1,
      },
    ];
    await server.handlePlayAgain("A");
    await server.handlePlayAgain("B");
    expect(server.state.phase).toBe("LOBBY");
    // emptyRoomState used to zero this; clients then dropped LOBBY as stale.
    expect(server.state.stateVersion).toBe(12);
  });

  it("shows winner sweep on reveal rows + big Rematch with X ready (no confetti)", () => {
    expect(list).toMatch(/endgame-winner-sweep/);
    expect(list).toMatch(/showWinnerSweep/);
    expect(list).toMatch(/results-reveal-row-winner/);
    expect(panel).toMatch(/Rematch/);
    expect(panel).toMatch(/rematchReadyCast/);
    expect(panel).toMatch(/play_again/);
    expect(panel).toMatch(/endgame-home/);
    expect(panel).toMatch(/newPersonalBest/);
    expect(panel).toMatch(/endgame-ath/);
    expect(panel).toMatch(/New all-time high/);
    expect(panel).not.toMatch(/state\.allTimeHigh|state\.newAllTimeHigh/);
    expect(panel).not.toMatch(/confetti|canvas-confetti|particle/i);
    expect(panel).not.toMatch(/endgame-winner-kicker|endgame-winner-name/);
    expect(css).toMatch(/@keyframes\s+endgame-green-sweep/);
    const sweep =
      css.match(/@keyframes\s+endgame-green-sweep\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(sweep).toMatch(/transform:\s*translateX/);
    expect(sweep).toMatch(/opacity/);
    expect(sweep).not.toMatch(/filter|blur/);
    expect(css).toMatch(/animation:\s*endgame-green-sweep\s+280ms/);
    expect(css).toMatch(/\.endgame-rematch-btn[\s\S]*min-height:\s*calc\(var\(--tap-min\)/);
  });

  it("keeps Rematch/Next gated until reveal finishes", () => {
    expect(list).toMatch(/onRevealDone/);
    expect(panel).toMatch(/onRevealDone=\{\(\) => setRevealDone\(true\)\}/);
    expect(panel).toMatch(/revealDone && final && you\.role === "player"/);
    expect(panel).toMatch(/revealDone && you\.isHost && !final/);
    // Button markup must sit after the revealDone gate.
    const rematchBtn = panel.indexOf("endgame-rematch-btn");
    const gateIdx = panel.indexOf('revealDone && final && you.role === "player"');
    expect(gateIdx).toBeGreaterThan(-1);
    expect(rematchBtn).toBeGreaterThan(gateIdx);
  });

  it("counts soft-disconnect grace seats in rematch needed", () => {
    const state = emptyRoomState("GRCE");
    state.phase = "GAME_RESULTS";
    state.gameOver = true;
    state.players = [
      {
        id: "a",
        name: "Ada",
        stones: 90,
        connected: true,
        isHost: true,
        role: "player",
        seat: 0,
        joinedAt: 1,
      },
      {
        id: "b",
        name: "Bea",
        stones: 40,
        connected: false,
        isHost: false,
        role: "player",
        seat: 1,
        joinedAt: 1,
      },
    ];
    state.rematchReady = { a: true };
    const withoutGrace = projectPublicState(state, "a");
    expect(withoutGrace.rematchReadyNeeded).toBe(1);
    const withGrace = projectPublicState(state, "a", {
      gracePlayerIds: ["b"],
    });
    expect(withGrace.rematchReadyNeeded).toBe(2);
    expect(withGrace.rematchReadyCast).toBe(1);
  });

  it("does not rematch while a grace seat is still needed", async () => {
    const { server } = createTestServer("GRMT");
    server.state.phase = "GAME_RESULTS";
    server.state.gameOver = true;
    server.state.code = "GRMT";
    server.state.players = [
      {
        id: "A",
        name: "Ada",
        stones: 80,
        connected: true,
        isHost: true,
        role: "player",
        seat: 0,
        joinedAt: 1,
      },
      {
        id: "B",
        name: "Bea",
        stones: 50,
        connected: false,
        isHost: false,
        role: "player",
        seat: 1,
        joinedAt: 1,
      },
    ];
    // Soft-disconnect grace: B still counts for rematch quorum.
    server.armLeaveTimer("B", 45_000);
    await server.handlePlayAgain("A");
    expect(server.state.phase).toBe("GAME_RESULTS");
    expect(server.state.rematchReady.A).toBe(true);
    // B taps while still in grace (reconnect race) — rematch should fire.
    await server.handlePlayAgain("B");
    expect(server.state.phase).toBe("LOBBY");
    expect(server.state.players.map((p) => p.id).sort()).toEqual(["A", "B"]);
  });

  it("keeps a grace seat through rematch reset until they reconnect or leave", async () => {
    const { server } = createTestServer("GRKP");
    server.state.phase = "GAME_RESULTS";
    server.state.gameOver = true;
    server.state.code = "GRKP";
    server.state.players = [
      {
        id: "A",
        name: "Ada",
        stones: 80,
        connected: true,
        isHost: true,
        role: "player",
        seat: 0,
        joinedAt: 1,
      },
      {
        id: "B",
        name: "Bea",
        stones: 50,
        connected: false,
        isHost: false,
        role: "player",
        seat: 1,
        joinedAt: 1,
      },
    ];
    server.armLeaveTimer("B", 45_000);
    server.state.rematchReady = { A: true, B: true };
    await server.maybeRematchFromReady();
    expect(server.state.phase).toBe("LOBBY");
    expect(server.state.players.map((p) => p.id).sort()).toEqual(["A", "B"]);
    expect(server.state.players.find((p) => p.id === "B")?.connected).toBe(false);
  });
});
