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
const dice = read("../../components/DicePanel.tsx");
const room = read("../../components/RoomClient.tsx");

describe("waiting-on-you coral CTA pulse + pin", () => {
  it("defines a gentle ~1.5–2s breathe loop with reduced-motion fallback", () => {
    expect(css).toMatch(/@keyframes\s+coral-waiting-scale/);
    expect(css).toMatch(/\.btn-waiting-pulse/);
    const scale =
      css.match(/@keyframes\s+coral-waiting-scale\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(scale).toMatch(/scale\(1/);
    expect(scale).not.toMatch(/box-shadow|filter:\s*blur|opacity/);
    expect(css).toMatch(
      /animation:\s*coral-waiting-scale\s+1\.75s\s+ease-in-out\s+infinite/,
    );
    expect(css).toMatch(
      /prefers-reduced-motion:\s*reduce[\s\S]*?\.btn-waiting-pulse/,
    );
  });

  it("stops pulsing when disabled, done, or active", () => {
    expect(css).toMatch(
      /\.btn-waiting-pulse:not\(:disabled\):not\(\[aria-disabled="true"\]\):not\(\.btn-done\)/,
    );
    expect(css).toMatch(/\.btn-waiting-pulse[^\{]*:active[\s\S]*?animation:\s*none/);
  });

  it("wires pulse onto every waiting-on-you coral CTA", () => {
    expect(draft).toMatch(/btn-waiting-pulse/);
    expect(score).toMatch(/btn-waiting-pulse/);
    expect(wager).toMatch(/btn-waiting-pulse/);
    expect(results).toMatch(/btn-waiting-pulse/);
    expect(lobby).toMatch(/btn-waiting-pulse/);
    expect(rushmore).toMatch(/rushmore-card-waiting-pulse/);
    expect(dice).toMatch(/btn-waiting-pulse/);
  });

  it("keeps waiting CTAs pinned in view (sticky composer / phase dock)", () => {
    const composer =
      css.match(/\.draft-composer\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(composer).toMatch(/position:\s*sticky/);
    expect(composer).toMatch(/top:\s*0/);
    expect(css).toMatch(/\.phase-sticky-cta\s*\{[\s\S]*?position:\s*sticky/);
    expect(score).toMatch(/phase-sticky-cta/);
    expect(wager).toMatch(/phase-sticky-cta/);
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
