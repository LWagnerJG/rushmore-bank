import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (rel: string) =>
  readFileSync(resolve(__dirname, "../..", rel), "utf8");

describe("perf code splitting", () => {
  it("lazy-loads post-draft phases off RoomClient critical path", () => {
    const room = read("components/RoomClient.tsx");
    expect(room).toMatch(/next\/dynamic/);
    expect(room).toMatch(/components\/DicePanel/);
    expect(room).toMatch(/components\/ResultsPanel/);
    expect(room).toMatch(/components\/DiagPanel/);
    expect(room).toMatch(/components\/TopicPanel/);
    expect(room).toMatch(/components\/VotePanel/);
    expect(room).toMatch(/components\/ScorePanel/);
    expect(room).toMatch(/components\/WagerPanel/);
    expect(room).toMatch(/components\/ReviewPanel/);
    expect(room).not.toMatch(
      /import \{ DicePanel \} from ["']@\/components\/DicePanel["']/,
    );
    expect(room).not.toMatch(
      /import \{ ResultsPanel \} from ["']@\/components\/ResultsPanel["']/,
    );
    expect(room).not.toMatch(
      /import \{ VotePanel \} from ["']@\/components\/VotePanel["']/,
    );
    expect(room).not.toMatch(
      /import \{ TopicPanel \} from ["']@\/components\/TopicPanel["']/,
    );
    expect(room).not.toMatch(
      /import \{ SettingsSheet \} from ["']@\/components\/SettingsSheet["']/,
    );
    expect(room).toMatch(/components\/SettingsSheet/);
    // Lobby + Draft stay eager for the join/draft critical path.
    expect(room).toMatch(
      /import \{ LobbyPanel \} from ["']@\/components\/LobbyPanel["']/,
    );
    expect(room).toMatch(
      /import \{ DraftPanel \} from ["']@\/components\/DraftPanel["']/,
    );
  });

  it("memoizes hot draft/vote surfaces and coalesces board fit to rAF", () => {
    const board = read("components/DraftBoard.tsx");
    const card = read("components/RushmoreCard.tsx");
    expect(board).toMatch(/memo\(function DraftBoard/);
    expect(board).toMatch(/requestAnimationFrame/);
    expect(card).toMatch(/memo\(function RushmoreCard/);
  });

  it("lazy-loads qrcode via InviteQr from lobby + settings", () => {
    const lobby = read("components/LobbyPanel.tsx");
    const settings = read("components/SettingsSheet.tsx");
    const invite = read("components/InviteQr.tsx");
    expect(invite).toMatch(/qrcode\.react/);
    expect(lobby).toMatch(/InviteQr/);
    expect(lobby).not.toMatch(/from ["']qrcode\.react["']/);
    expect(settings).toMatch(/InviteQr/);
    expect(settings).not.toMatch(/from ["']qrcode\.react["']/);
    expect(settings).toMatch(/AdminPanel/);
    expect(settings).toMatch(/readAdminUnlocked/);
  });

  it("keeps dice-result-readout transitions compositor-only", () => {
    const css = read("app/globals.css");
    // Prefer the transition-bearing rule (tray readout), not the stage min-height stub.
    const blocks = [
      ...css.matchAll(/\.dice-result-readout\s*\{([\s\S]*?)\n\}/g),
    ].map((m) => m[0] ?? "");
    const withTransition =
      blocks.find((b) => /transition\s*:/.test(b)) ?? blocks.join("\n");
    expect(withTransition).toMatch(/transform/);
    expect(withTransition).toMatch(/opacity/);
    expect(withTransition).not.toMatch(/padding\s+220ms/);
    expect(css).not.toMatch(/padding 220ms ease/);
  });
});
