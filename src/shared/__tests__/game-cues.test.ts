import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  decideCue,
  isSpecialDiceResult,
  type GameCueEvent,
} from "@/lib/game-cues";
import { CUE_STALE_MS, shouldPlayRollCue } from "@/lib/cue-freshness";
import { IOS_SWITCH_HAPTIC_USED } from "@/lib/haptics";

const settings = readFileSync(
  resolve(__dirname, "../../components/SettingsSheet.tsx"),
  "utf8",
);
const draft = readFileSync(
  resolve(__dirname, "../../components/DraftPanel.tsx"),
  "utf8",
);
const vote = readFileSync(
  resolve(__dirname, "../../components/VotePanel.tsx"),
  "utf8",
);
const results = readFileSync(
  resolve(__dirname, "../../components/ResultsRevealList.tsx"),
  "utf8",
);
const diceScene = readFileSync(
  resolve(__dirname, "../../components/dice/DiceScene.tsx"),
  "utf8",
);

describe("game cue triggers", () => {
  it("maps roll tumble to local rattle only", () => {
    const now = 10_000;
    const local = decideCue(
      {
        type: "roll_tumble",
        local: true,
        rollId: "r1",
        animStartedAt: now - 100,
      },
      { now },
    );
    expect(local).toEqual({
      sfx: "dice_tick",
      haptic: null,
      soft: false,
    });
    const remote = decideCue(
      {
        type: "roll_tumble",
        local: false,
        rollId: "r1",
        animStartedAt: now - 100,
      },
      { now },
    );
    expect(remote).toBeNull();
  });

  it("maps settle: normal / rich / bust with softer remote", () => {
    const now = 10_000;
    const base = {
      type: "roll_settle" as const,
      rollId: "r2",
      animStartedAt: now - 200,
      revealed: true,
    };
    expect(
      decideCue({ ...base, local: true, busted: false, special: false }, { now })
        ?.sfx,
    ).toBe("dice_settle");
    expect(
      decideCue({ ...base, local: true, busted: false, special: true }, { now })
        ?.sfx,
    ).toBe("dice_settle_rich");
    expect(
      decideCue({ ...base, local: true, busted: true, special: false }, { now }),
    ).toMatchObject({ sfx: "bust", soft: false });
    expect(
      decideCue(
        { ...base, local: false, busted: false, special: false },
        { now },
      ),
    ).toMatchObject({ sfx: "dice_settle", soft: true, haptic: null });
  });

  it("treats doubles and high totals as special", () => {
    expect(isSpecialDiceResult({ isDoubles: true, total: 8 })).toBe(true);
    expect(isSpecialDiceResult({ total: 11 })).toBe(true);
    expect(isSpecialDiceResult({ total: 9 })).toBe(false);
    expect(isSpecialDiceResult({ busted: true, isDoubles: true })).toBe(false);
  });

  it("maps pick lock, remote fill, and last-pick hold", () => {
    expect(decideCue({ type: "pick_lock" })).toMatchObject({
      sfx: "pick_lock",
      haptic: "confirm",
    });
    expect(
      decideCue({ type: "pick_fill", ownPick: true, lastPickHold: false }),
    ).toBeNull();
    expect(
      decideCue({ type: "pick_fill", ownPick: false, lastPickHold: false }),
    ).toMatchObject({ sfx: "pick_remote", soft: true });
    expect(
      decideCue({ type: "pick_fill", ownPick: true, lastPickHold: true }),
    ).toMatchObject({ sfx: "pick_remote", soft: true });
  });

  it("maps vote submit and win variants", () => {
    expect(decideCue({ type: "vote_submit" })).toMatchObject({
      sfx: "vote_confirm",
      haptic: "confirm",
    });
    expect(decideCue({ type: "win", isWinner: true })?.sfx).toBe("winner");
    expect(decideCue({ type: "win", isWinner: false })?.sfx).toBe(
      "winner_soft",
    );
  });

  it("keeps roll-miss warning as roll_warn", () => {
    expect(decideCue({ type: "roll_miss_tick" })?.sfx).toBe("roll_warn");
  });
});

describe("no replay on reconnect", () => {
  it("rejects stale roll cues", () => {
    const now = 50_000;
    expect(
      shouldPlayRollCue({
        rollId: "old",
        animStartedAt: now - CUE_STALE_MS - 1,
        revealed: true,
        now,
      }),
    ).toBe(false);
    expect(
      decideCue(
        {
          type: "roll_settle",
          local: true,
          rollId: "old",
          animStartedAt: now - CUE_STALE_MS - 1,
          revealed: true,
          busted: false,
          special: false,
        },
        { now },
      ),
    ).toBeNull();
  });

  it("allows live rolls within the freshness window", () => {
    const now = 50_000;
    expect(
      shouldPlayRollCue({
        rollId: "live",
        animStartedAt: now - 400,
        revealed: false,
        now,
      }),
    ).toBe(true);
  });

  it("seeds draft picks from the first snapshot before cueing fills", () => {
    expect(draft).toMatch(/picksPrimed/);
    expect(draft).toMatch(/seenPickIds/);
    expect(draft).toMatch(/triggerGameCue\(\{\s*type: "pick_fill"/);
  });

  it("winner reveal still uses sessionStorage completion to skip replay", () => {
    expect(results).toMatch(/hasRevealCompleted/);
    expect(results).toMatch(/triggerGameCue\(\{\s*type: "win"/);
  });
});

describe("settings toggle wiring", () => {
  it("labels the toggle Sounds & haptics and defaults on", () => {
    expect(settings).toMatch(/>Sounds & haptics</);
    expect(settings).toMatch(/aria-label="Sounds and haptics"/);
    expect(settings).toMatch(/isSoundEnabled\(\) : true/);
  });

  it("wires lock / vote / dice / win call sites", () => {
    expect(draft).toMatch(/triggerGameCue\(\{\s*type: "pick_lock"/);
    expect(vote).toMatch(/triggerGameCue\(\{\s*type: "vote_submit"/);
    expect(diceScene).toMatch(/triggerGameCue/);
    expect(diceScene).toMatch(/localRoller/);
    expect(results).toMatch(/isWinner/);
  });

  it("does not ship the iOS checkbox-switch haptic hack", () => {
    expect(IOS_SWITCH_HAPTIC_USED).toBe(false);
  });
});

describe("sound prefs default on", () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("defaults to enabled when unset", async () => {
    const { isSoundEnabled, setSoundEnabled, SOUND_ENABLED_KEY } =
      await import("@/lib/sound-prefs");
    expect(isSoundEnabled()).toBe(true);
    setSoundEnabled(false);
    expect(store.get(SOUND_ENABLED_KEY)).toBe("0");
    expect(isSoundEnabled()).toBe(false);
    setSoundEnabled(true);
    expect(isSoundEnabled()).toBe(true);
  });
});

describe("decideCue exhaustiveness helper", () => {
  it("returns null for unknown event shapes via default", () => {
    const bogus = { type: "nope" } as unknown as GameCueEvent;
    expect(decideCue(bogus)).toBeNull();
  });
});
