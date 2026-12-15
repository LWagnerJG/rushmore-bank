/**
 * No-op client messages must not bump stateVersion or wake the whole room.
 * actionId is still burned; sender gets a snapshot ack.
 */
import assert from "node:assert/strict";
import type { Connection } from "partyserver";
import { describe, it } from "vitest";
import { createTestServer } from "../../../test/party-server-harness";
import { BEAN_AVATAR_IDS } from "../bean-avatars";

function conn(id: string, sent: unknown[] = []) {
  return {
    id,
    send(payload: string) {
      sent.push(JSON.parse(payload));
    },
  } as unknown as Connection;
}

describe("noop fanout skip", () => {
  it("dice_ready_ack does not bump stateVersion or room-broadcast", async () => {
    const sentA: unknown[] = [];
    const sentB: unknown[] = [];
    const a = conn("A", sentA);
    const b = conn("B", sentB);
    const { server } = createTestServer("NOOP1", { connections: [a, b] });
    server.state.players = [
      {
        id: "A",
        name: "Ada",
        seat: 0,
        connected: true,
        isHost: true,
        role: "player",
        stones: 0,
        joinedAt: 1,
      },
      {
        id: "B",
        name: "Bea",
        seat: 1,
        connected: true,
        isHost: false,
        role: "player",
        stones: 0,
        joinedAt: 2,
      },
    ];
    server.state.seatOrder = ["A", "B"];
    server.state.phase = "DICE";
    server.state.stateVersion = 7;

    await server.onMessage(
      a,
      JSON.stringify({ type: "dice_ready_ack", actionId: "ack-1" }),
    );

    assert.equal(server.state.stateVersion, 7);
    assert.equal(sentB.length, 0);
    assert.ok(sentA.length >= 1);
    const last = sentA[sentA.length - 1] as { type: string };
    assert.equal(last.type, "state");
  });

  it("unchanged set_avatar burns actionId without room fanout", async () => {
    const sentA: unknown[] = [];
    const sentB: unknown[] = [];
    const a = conn("A", sentA);
    const b = conn("B", sentB);
    const avatar = BEAN_AVATAR_IDS[0]!;
    const { server } = createTestServer("NOOP2", { connections: [a, b] });
    server.state.players = [
      {
        id: "A",
        name: "Ada",
        seat: 0,
        connected: true,
        isHost: true,
        role: "player",
        stones: 0,
        joinedAt: 1,
        avatarId: avatar,
      },
      {
        id: "B",
        name: "Bea",
        seat: 1,
        connected: true,
        isHost: false,
        role: "player",
        stones: 0,
        joinedAt: 2,
      },
    ];
    server.state.seatOrder = ["A", "B"];
    server.state.phase = "LOBBY";
    server.state.stateVersion = 3;
    const rev = server.state.phaseRevision;

    await server.onMessage(
      a,
      JSON.stringify({
        type: "set_avatar",
        avatarId: avatar,
        actionId: "avatar-noop",
      }),
    );

    assert.equal(server.state.stateVersion, 3);
    assert.equal(server.state.phaseRevision, rev);
    assert.equal(server.seenAction("avatar-noop"), true);
    assert.equal(sentB.length, 0);
  });
});
