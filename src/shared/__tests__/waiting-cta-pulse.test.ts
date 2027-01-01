import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");
const css = read("../../app/globals.css");
const draft = read("../../components/DraftPanel.tsx");
const score = read("../../components/ScorePanel.tsx");
const wager = read("../../components/WagerPanel.tsx");
const results = read("../../components/ResultsPanel.tsx");
const lobby = read("../../components/LobbyPanel.tsx");
const rushmore = read("../../components/RushmoreCard.tsx");
const vote = read("../../components/VotePanel.tsx");
const dicePanel = read("../../components/DicePanel.tsx");
const diceScene = read("../../components/dice/DiceScene.tsx");
const room = read("../../components/RoomClient.tsx");

describe("waiting-on-you coral CTA pulse — scoped allowlist", () => {
  it("defines a gentle ~1.5–2s glow loop with reduced-motion fallback", () => {
    expect(css).toMatch(/@keyframes\s+coral-waiting-glow/);
    expect(css).toMatch(/\.btn-waiting-pulse/);
    const glow =
      css.match(/@keyframes\s+coral-waiting-glow\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(glow).toMatch(/opacity/);
    expect(glow).toMatch(/scale\(1/);
    // Breathe lives on ::after — the control box stays transform-static
    // so Playwright clicks stay stable (no “element is not stable”).
    expect(css).toMatch(
      /\.btn-waiting-pulse::after\s*\{[\s\S]*?animation:\s*coral-waiting-glow\s+1\.75s/,
    );
    expect(css).toMatch(
      /prefers-reduced-motion:\s*reduce[\s\S]*?\.btn-waiting-pulse::after/,
    );
  });

  it("keeps the control transform-static; glow stops when done/active", () => {
    const btnRule =
      css.match(/\.btn-waiting-pulse\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(btnRule).not.toMatch(/animation:/);
    expect(btnRule).toMatch(/box-shadow:/);
    // Clip inset glow to the button radius — never overflow:visible
    // (that painted a square slab over the Start label).
    expect(btnRule).toMatch(/overflow:\s*hidden/);
    expect(btnRule).not.toMatch(/overflow:\s*visible/);
    expect(btnRule).not.toMatch(/border-radius:\s*inherit/);
    expect(css).toMatch(
      /\.btn-waiting-pulse::after\s*\{[\s\S]*?inset:\s*0/,
    );
    expect(css).toMatch(/\.btn-waiting-pulse:active::after[\s\S]*?animation:\s*none/);
    expect(css).toMatch(/\.btn-waiting-pulse\.btn-done/);
  });

  it("wraps pulsing primary CTA labels so ::before cannot cover them", () => {
    // .btn-your-turn::before is z-index 0; only element children get z-index 1.
    expect(lobby).toMatch(
      /btn-your-turn btn-waiting-pulse[\s\S]*?<span>[\s\S]*?Start game/,
    );
    expect(draft).toMatch(
      /btn-your-turn btn-waiting-pulse w-full[\s\S]*?<span>Start voting<\/span>/,
    );
    expect(draft).toMatch(/showAsLock[\s\S]*?<span>[\s\S]*?Lock in/);
  });

  it("pulses only the five blocked-on-you CTAs", () => {
    // 1. Roll — dice tray when canRoll
    expect(diceScene).toMatch(/canRoll \? "btn-waiting-pulse"/);
    expect(dicePanel).not.toMatch(/btn-waiting-pulse/);

    // 2. Lock in — your turn + typed/ready
    expect(draft).toMatch(/showAsLock && canLock \? "btn-waiting-pulse"/);

    // 3. Submit vote — last non-voter only (cards via waitingPulse prop)
    expect(vote).toMatch(/waitingCount === 1/);
    expect(vote).toMatch(/lastVoterPulse/);
    expect(vote).toMatch(/waitingPulse=\{lastVoterPulse && interactive\}/);
    expect(rushmore).toMatch(/waitingPulse && !selected && !disabled/);
    expect(rushmore).toMatch(/rushmore-card-waiting-pulse/);

    // 4. Start game — host when lobby can start
    expect(lobby).toMatch(/canStart \? " btn-your-turn btn-waiting-pulse"/);

    // 5. Start voting — host during post-draft quiet hold
    expect(draft).toMatch(/quietHold && you\.isHost/);
    expect(draft).toMatch(
      /btn-primary btn-your-turn btn-waiting-pulse w-full/,
    );
    expect(draft).toMatch(/>\s*Start voting\s*</);
    expect(draft).toMatch(/phase-sticky-cta draft-hold-cta/);
  });

  it("does not pulse optional or non-blocking actions", () => {
    expect(score).not.toMatch(/btn-waiting-pulse/);
    expect(wager).not.toMatch(/btn-waiting-pulse/);
    expect(results).not.toMatch(/btn-waiting-pulse/);
    expect(dicePanel).not.toMatch(/btn-waiting-pulse/);
    // Stash stays secondary — never the waiting pulse
    expect(draft).toMatch(/btn-secondary draft-pick-submit/);
    expect(draft).not.toMatch(
      /btn-secondary draft-pick-submit[^"]*btn-waiting-pulse/,
    );
  });

  it("keeps waiting CTAs pinned in view (sticky composer / phase dock)", () => {
    const composer =
      css.match(/\.draft-composer\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(composer).toMatch(/position:\s*sticky/);
    expect(composer).toMatch(/top:\s*0/);
    expect(css).toMatch(/\.phase-sticky-cta\s*\{[\s\S]*?position:\s*sticky/);
    expect(lobby).toMatch(/lobby-start-slot phase-sticky-cta/);
    expect(draft).toMatch(/phase-sticky-cta draft-hold-cta/);
  });

  it("shows a quiet Round X of N in the dice-phase chrome header", () => {
    expect(room).toMatch(/phase === "DICE"/);
    expect(room).toMatch(/room-chrome-round/);
    expect(room).toMatch(/displayTopicRound/);
    expect(room).toMatch(/Round\{["']\s*["']\}|Round\s*\{/);
    expect(css).toMatch(/\.room-chrome-round/);
    const round = css.match(/\.room-chrome-round\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(round).toMatch(/font-size:\s*0\.72rem/);
    expect(round).toMatch(/muted/);
  });
});
