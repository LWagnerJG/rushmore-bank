import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cancelRollMissSpeech,
  isRollMissUrgent,
  resetRollMissCue,
  rollMissUrgentAt,
} from "@/lib/roll-miss-cue";
import { setSoundEnabled } from "@/lib/sound-prefs";

const css = readFileSync(
  resolve(__dirname, "../../app/globals.css"),
  "utf8",
);
const dice = readFileSync(
  resolve(__dirname, "../../components/DicePanel.tsx"),
  "utf8",
);
const sfx = readFileSync(resolve(__dirname, "../../lib/sfx.ts"), "utf8");

describe("roll miss warning", () => {
  afterEach(() => {
    resetRollMissCue();
    setSoundEnabled(false);
    vi.unstubAllGlobals();
  });

  it("treats the final 5 seconds as urgent", () => {
    expect(rollMissUrgentAt()).toBe(5);
    expect(isRollMissUrgent(5)).toBe(true);
    expect(isRollMissUrgent(1)).toBe(true);
    expect(isRollMissUrgent(6)).toBe(false);
    expect(isRollMissUrgent(0)).toBe(false);
  });

  it("wires blink + cue into DicePanel and CSS", () => {
    expect(dice).toMatch(/cueRollMissWarning/);
    expect(dice).toMatch(/dice-stage-timer-urgent/);
    expect(dice).toMatch(/cancelRollMissSpeech/);
    expect(css).toMatch(/@keyframes\s+dice-miss-blink/);
    expect(css).toMatch(/\.dice-stage-timer-urgent/);
    // Timer pill itself stays color-only (no pulse on .timer-pill).
    expect(css).not.toMatch(/\.timer-pill-urgent\s*\{[^}]*animation/);
  });

  it("synthesizes a roll_warn SFX under 250ms", () => {
    expect(sfx).toMatch(/case "roll_warn"/);
    const warnBlock =
      sfx.match(/case "roll_warn":[\s\S]*?break;/)?.[0] ?? "";
    const durs = [...warnBlock.matchAll(/dur:\s*(0\.\d+)/g)].map((m) =>
      Number(m[1]),
    );
    expect(durs.length).toBeGreaterThan(0);
    for (const d of durs) expect(d).toBeLessThanOrEqual(0.25);
  });

  it("uses SpeechSynthesis Your roll and cancels on cleanup", () => {
    const cueSrc = readFileSync(
      resolve(__dirname, "../../lib/roll-miss-cue.ts"),
      "utf8",
    );
    expect(cueSrc).toMatch(/SpeechSynthesisUtterance\("Your roll"\)/);
    expect(cueSrc).toMatch(/speechSynthesis\.cancel/);
    expect(cueSrc).toMatch(/lastSpokenKey === turnKey/);
    cancelRollMissSpeech();
  });

  it("supports foldable / Duo viewport CSS without touching desktop defaults", () => {
    expect(css).toMatch(/horizontal-viewport-segments:\s*2/);
    expect(css).toMatch(/viewport-segment-width/);
    expect(css).toMatch(
      /min-width:\s*650px\)\s*and\s*\(max-width:\s*840px\)\s*and\s*\(pointer:\s*coarse\)/,
    );
  });
});
