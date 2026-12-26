import { describe, expect, it } from "vitest";
import { diceStarterSeatIndex } from "../engine/dice-starter";
import { createTestServer } from "../../../test/party-server-harness";

describe("diceStarterSeatIndex", () => {
  it("rotates first roller by starterOffset (3+ seats)", () => {
    const seats = ["A", "B", "C", "D"];
    const active = ["A", "B", "C", "D"];
    expect(diceStarterSeatIndex(seats, active, 0)).toBe(0); // A
    expect(diceStarterSeatIndex(seats, active, 1)).toBe(1); // B
    expect(diceStarterSeatIndex(seats, active, 2)).toBe(2); // C
    expect(diceStarterSeatIndex(seats, active, 3)).toBe(3); // D
    expect(diceStarterSeatIndex(seats, active, 4)).toBe(0); // wrap
  });

  it("rotates cleanly for 2-player Duo", () => {
    const seats = ["A", "B"];
    const active = ["A", "B"];
    expect(diceStarterSeatIndex(seats, active, 0)).toBe(0); // A
    expect(diceStarterSeatIndex(seats, active, 1)).toBe(1); // B
    expect(diceStarterSeatIndex(seats, active, 2)).toBe(0);
    expect(diceStarterSeatIndex(seats, active, 3)).toBe(1);
  });

  it("skips empty-pot seats forward to the next active player", () => {
    const seats = ["A", "B", "C"];
    // B sat out (pot 0) — offset 1 should walk B → C
    expect(diceStarterSeatIndex(seats, ["A", "C"], 1)).toBe(2);
    // Offset 0 still A
    expect(diceStarterSeatIndex(seats, ["A", "C"], 0)).toBe(0);
    // Offset 2 is C (active)
    expect(diceStarterSeatIndex(seats, ["A", "C"], 2)).toBe(2);
  });

  it("handles negative / empty edge cases", () => {
    expect(diceStarterSeatIndex([], [], 0)).toBe(0);
    expect(diceStarterSeatIndex(["A"], ["A"], -1)).toBe(0);
    expect(diceStarterSeatIndex(["A", "B"], [], 0)).toBe(0);
  });
});

describe("beginDice multi-round starter rotation", () => {
  function diceRoom(code: string, ids: string[]) {
    const { server } = createTestServer(code);
    server.state.players = ids.map((id, seat) => ({
      id,
      name: id,
      seat,
      connected: true,
      isHost: seat === 0,
      role: "player" as const,
      stones: 20,
      joinedAt: 1,
    }));
    server.state.seatOrder = [...ids];
    server.state.rosterLocked = true;
    server.state.starterOffset = 0;
    server.state.pots = Object.fromEntries(ids.map((id) => [id, 10]));
    server.state.protectedStones = Object.fromEntries(ids.map((id) => [id, 10]));
    server.state.diceActiveIds = [...ids];
    return server;
  }

  it("3-player: each new dice round starts with the next seat", async () => {
    const server = diceRoom("ROT3", ["A", "B", "C"]);
    const starters: string[] = [];
    for (let round = 0; round < 6; round++) {
      server.state.starterOffset = round % 3;
      server.state.diceActiveIds = ["A", "B", "C"];
      server.state.pots = { A: 10, B: 10, C: 10 };
      const beforeOrder = [...server.state.seatOrder];
      await server.beginDice();
      // Seat order must stay stable (no per-round reshuffle).
      expect(server.state.seatOrder).toEqual(beforeOrder);
      starters.push(server.currentDicePlayerId()!);
    }
    expect(starters).toEqual(["A", "B", "C", "A", "B", "C"]);
  });

  it("2-player Duo: alternates who opens each round", async () => {
    const server = diceRoom("DUO", ["A", "B"]);
    const starters: string[] = [];
    for (let round = 0; round < 4; round++) {
      server.state.starterOffset = round % 2;
      server.state.diceActiveIds = ["A", "B"];
      server.state.pots = { A: 10, B: 10 };
      await server.beginDice();
      starters.push(server.currentDicePlayerId()!);
    }
    expect(starters).toEqual(["A", "B", "A", "B"]);
  });

  it("tracks starterOffset through beginRoundResults → next beginDice", async () => {
    const server = diceRoom("CHAIN", ["A", "B", "C"]);
    server.state.starterOffset = 0;
    await server.beginDice();
    expect(server.currentDicePlayerId()).toBe("A");

    // Mimic end-of-round: pots cleared, then round results rotates offset.
    server.state.pots = { A: 0, B: 0, C: 0 };
    server.state.diceActiveIds = [];
    await server.beginRoundResults();
    expect(server.state.starterOffset).toBe(1);

    server.state.diceActiveIds = ["A", "B", "C"];
    server.state.pots = { A: 10, B: 10, C: 10 };
    await server.beginDice();
    expect(server.currentDicePlayerId()).toBe("B");

    server.state.pots = { A: 0, B: 0, C: 0 };
    server.state.diceActiveIds = [];
    await server.beginRoundResults();
    expect(server.state.starterOffset).toBe(2);

    server.state.diceActiveIds = ["A", "B", "C"];
    server.state.pots = { A: 10, B: 10, C: 10 };
    await server.beginDice();
    expect(server.currentDicePlayerId()).toBe("C");
  });

  it("skips a left-out seat when that player has no pot", async () => {
    const server = diceRoom("SKIP", ["A", "B", "C"]);
    server.state.starterOffset = 1; // would be B
    server.state.diceActiveIds = ["A", "C"]; // B empty pot
    server.state.pots = { A: 10, B: 0, C: 10 };
    await server.beginDice();
    expect(server.currentDicePlayerId()).toBe("C");
  });
});
