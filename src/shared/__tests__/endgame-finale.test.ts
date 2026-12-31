import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResultsPanel } from "@/components/ResultsPanel";
import { markRevealCompleted, resultsRevealKey, standingRankLabel } from "@/lib/results-reveal";
import type { ClientMessage, Player, PublicRoomState } from "@/shared/types";

const panel = readFileSync(
  resolve(__dirname, "../../components/ResultsPanel.tsx"),
  "utf8",
);
const list = readFileSync(
  resolve(__dirname, "../../components/ResultsRevealList.tsx"),
  "utf8",
);
const room = readFileSync(
  resolve(__dirname, "../../components/RoomClient.tsx"),
  "utf8",
);
const css = readFileSync(resolve(__dirname, "../../app/globals.css"), "utf8");
const review = readFileSync(
  resolve(__dirname, "../../components/ReviewPanel.tsx"),
  "utf8",
);

function player(
  id: string,
  name: string,
  stones: number,
  seat: number,
  host = false,
): Player {
  return {
    id,
    name,
    role: "player",
    isHost: host,
    connected: true,
    stones,
    seat,
    joinedAt: 1,
  };
}

function finaleState(players: Player[]): PublicRoomState {
  return {
    code: "FIN1",
    phase: "GAME_RESULTS",
    phaseRevision: 1,
    players,
    rosterLocked: true,
    settings: {
      topicCountOverride: null,
      scopeMix: [],
      topicVibe: "all",
      partyMode: false,
    },
    createdAt: 100,
    topicRound: 3,
    configuredTopicRounds: 3,
    topicOptions: [],
    topicVoteCounts: {},
    myTopicVote: null,
    selectedTopic: null,
    topicRerollsUsed: 0,
    seenTopicCount: 3,
    seatOrder: players.map((p) => p.id),
    starterOffset: 0,
    draftCursor: 0,
    draftOrder: [],
    picks: [],
    takenNormalized: [],
    draftOptionsStatus: "idle",
  honorableMentions: [],
    pickDeadlineAt: null,
    pickPaused: false,
    pickPauseRemainingMs: null,
    draftTurnStartedAt: null,
    correctionTargetPickId: null,
    correctionReason: null,
    correctionPickIndex: null,
    humanVotesCast: 0,
    humanVotesNeeded: 0,
    humanVotedIds: [],
    myHumanVote: null,
    scores: [],
    scoresLocked: true,
    judgeStatus: "idle",
    judgeNotice: null,
    rushmoreWhy: {},
    bankBeansReadyCast: 0,
    bankBeansReadyNeeded: 0,
    bankBeansReadyIds: [],
    myBankBeansReady: false,
    rematchReadyCast: 0,
    rematchReadyNeeded: players.length,
    rematchReadyIds: [],
    myRematchReady: false,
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
    bustedPlayerIdsThisRound: [],
    phaseDeadlineAt: null,
    hostLastSeenAt: Date.now(),
    stateVersion: 1,
    gameOver: true,
    notice: null,
    allTimeHigh: null,
    newAllTimeHigh: false,
  };
}

describe("full-screen final standings", () => {
  it("formats clear 1st/2nd/3rd ordinals", () => {
    expect(standingRankLabel(1)).toBe("1st");
    expect(standingRankLabel(2)).toBe("2nd");
    expect(standingRankLabel(3)).toBe("3rd");
    expect(standingRankLabel(4)).toBe("4");
  });

  it("takes over the phone shell on GAME_RESULTS", () => {
    expect(room).toMatch(/endgame-shell/);
    expect(room).toMatch(/finale = phase === "GAME_RESULTS"/);
    expect(room).toMatch(/!finale \? \(/);
    expect(css).toMatch(/\.endgame-shell/);
    expect(css).toMatch(/\.endgame-finale/);
    expect(css).toMatch(/\.results-reveal-finale/);
    expect(css).toMatch(/results-reveal-row-place-1/);
  });

  it("renders a dedicated finale panel with Rematch + Home", () => {
    expect(panel).toMatch(/endgame-finale/);
    expect(panel).toMatch(/finale/);
    expect(list).toMatch(/standingRankLabel/);
    expect(list).toMatch(/results-reveal-finale/);

    const players = [
      player("you", "Luke", 120, 0, true),
      player("p2", "Sam", 80, 1),
      player("p3", "Alex", 40, 2),
    ];
    const state = finaleState(players);
    const key = resultsRevealKey({
      code: state.code,
      createdAt: state.createdAt,
      phase: state.phase,
      topicRound: state.topicRound,
    });
    markRevealCompleted(key);
    const send = (_m: ClientMessage) => {};
    const html = renderToStaticMarkup(
      createElement(ResultsPanel, {
        state,
        you: players[0]!,
        send,
      }),
    );
    expect(html).toMatch(/endgame-finale/);
    expect(html).toMatch(/Final standings/);
    expect(html).toMatch(/1st/);
    expect(html).toMatch(/2nd/);
    expect(html).toMatch(/3rd/);
    expect(html).toMatch(/Rematch/);
    expect(html).toMatch(/>Home</);
  });
});

describe("draft-complete last-pick callout", () => {
  it("surfaces the last lock-in on the Everyone’s in! beat", () => {
    expect(review).toMatch(/draft-last-pick/);
    expect(review).toMatch(/locked in/);
    expect(review).toMatch(/highlightTurnIndex/);
    expect(css).toMatch(/\.draft-last-pick-text/);
    expect(css).toMatch(/rushmore-list-item-fresh/);
  });
});
