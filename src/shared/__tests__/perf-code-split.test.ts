import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (rel: string) =>
  readFileSync(resolve(__dirname, "../..", rel), "utf8");

describe("perf code splitting", () => {
  it("lazy-loads dice/results/diag off RoomClient critical path", () => {
    const room = read("components/RoomClient.tsx");
    expect(room).toMatch(/next\/dynamic/);
    expect(room).toMatch(/components\/DicePanel/);
    expect(room).toMatch(/components\/ResultsPanel/);
    expect(room).toMatch(/components\/DiagPanel/);
    expect(room).not.toMatch(
      /import \{ DicePanel \} from ["']@\/components\/DicePanel["']/,
    );
    expect(room).not.toMatch(
      /import \{ ResultsPanel \} from ["']@\/components\/ResultsPanel["']/,
    );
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
