import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  cleanHonorableMentions,
  filterHonorableMentions,
  picksMatchFuzzy,
} from "../honorable-mentions";
import { emptyRoomState } from "../types";
import {
  projectPublicState,
  publicStateLeaksBallots,
} from "../engine/public-state";

describe("honorable mentions helpers", () => {
  it("cleans and caps ranked candidates", () => {
    expect(
      cleanHonorableMentions([
        "  Jordan  ",
        "jordan",
        "LeBron James",
        "",
        12,
        "x".repeat(60),
        "Kobe",
      ]),
    ).toEqual(["Jordan", "LeBron James", "Kobe"]);
  });

  it("matches fuzzy / case-insensitive drafted picks", () => {
    expect(picksMatchFuzzy("The Beatles", "beatles")).toBe(true);
    expect(picksMatchFuzzy("Michael Jordan", "michael jordan")).toBe(true);
    expect(picksMatchFuzzy("MJ", "Michael Jordan")).toBe(false);
    expect(picksMatchFuzzy("Heat", "The Heat")).toBe(true);
  });

  it("filters drafted answers while keeping AI rank order", () => {
    const ranked = [
      "Michael Jordan",
      "LeBron James",
      "Kobe Bryant",
      "Magic Johnson",
      "Larry Bird",
    ];
    expect(
      filterHonorableMentions(ranked, ["lebron james", "The Kobe Bryant"], 3),
    ).toEqual(["Michael Jordan", "Magic Johnson", "Larry Bird"]);
  });
});

describe("honorable mentions projection privacy", () => {
  function roomWithMentions() {
    const state = emptyRoomState("HM01");
    state.players = [
      {
        id: "a",
        name: "Ada",
        stones: 0,
        connected: true,
        isHost: true,
        role: "player",
        seat: 0,
        joinedAt: 1,
      },
      {
        id: "b",
        name: "Bea",
        stones: 0,
        connected: true,
        isHost: false,
        role: "player",
        seat: 1,
        joinedAt: 1,
      },
    ];
    state.seatOrder = ["a", "b"];
    state.selectedTopic = {
      id: "nba",
      text: "Greatest NBA players of all time",
      scope: "sports",
      scopeBoundary: "Pro basketball players only — any era, any team.",
    };
    state.picks = [
      { playerId: "a", text: "Michael Jordan", pickIndex: 0, turnIndex: 0 },
      { playerId: "b", text: "LeBron James", pickIndex: 0, turnIndex: 1 },
    ];
    state.honorableMentionsRanked = [
      "Michael Jordan",
      "Kobe Bryant",
      "Magic Johnson",
      "Larry Bird",
      "Tim Duncan",
    ];
    return state;
  }

  it("hides mentions during draft and voting", () => {
    const state = roomWithMentions();
    state.phase = "DRAFT";
    state.scoresLocked = false;
    expect(projectPublicState(state, "a").honorableMentions).toEqual([]);

    state.phase = "VOTING_AND_JUDGING";
    state.scoresLocked = false;
    expect(projectPublicState(state, "a").honorableMentions).toEqual([]);
  });

  it("reveals filtered mentions only after voting ends", () => {
    const state = roomWithMentions();
    state.phase = "SCORE_REVEAL";
    state.scoresLocked = true;
    const pub = projectPublicState(state, "a");
    expect(pub.honorableMentions).toEqual([
      "Kobe Bryant",
      "Magic Johnson",
      "Larry Bird",
      "Tim Duncan",
    ]);
    expect(publicStateLeaksBallots(pub)).toBe(false);
    expect(
      Object.prototype.hasOwnProperty.call(pub, "honorableMentionsRanked"),
    ).toBe(false);
  });

  it("keeps mentions available on slim dice payloads", () => {
    const state = roomWithMentions();
    state.phase = "DICE";
    state.scoresLocked = true;
    const pub = projectPublicState(state, "a");
    expect(pub.picks).toEqual([]);
    expect(pub.honorableMentions[0]).toBe("Kobe Bryant");
  });
});

describe("score panel wiring", () => {
  it("renders HonorableMentions on the score reveal panel", () => {
    const root = join(process.cwd(), "src/components");
    const panel = readFileSync(join(root, "ScorePanel.tsx"), "utf8");
    const card = readFileSync(join(root, "HonorableMentions.tsx"), "utf8");
    expect(panel).toMatch(/HonorableMentions/);
    expect(panel).toMatch(/state\.honorableMentions/);
    expect(card).toMatch(/Honorable mentions/);
    expect(card).toMatch(/aria-expanded/);
  });
});
