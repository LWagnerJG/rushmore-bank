import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const layout = readFileSync(
  resolve(__dirname, "../../app/layout.tsx"),
  "utf8",
);
const board = readFileSync(
  resolve(__dirname, "../../components/DraftBoard.tsx"),
  "utf8",
);
const css = readFileSync(resolve(__dirname, "../../app/globals.css"), "utf8");

describe("you-label + font trim", () => {
  it("shows You on the draft board row for the local player", () => {
    expect(board).toMatch(/draftHeaderLabel/);
    expect(board).toMatch(/mine,\s*\n\s*seatCount:/);
    expect(board).toMatch(/draft-board-player/);
    expect(board).toMatch(/is-you/);
    // Live cell uses a Pick N placeholder — no duplicated "Your pick" text
    expect(board).toMatch(/draft-board-cell-placeholder/);
    expect(board).not.toMatch(/draft-board-cell-caret/);
    expect(board).not.toMatch(/"Your pick"/);
  });

  it("drops Nunito 400 from the font load list", () => {
    const nunito = layout.match(/Nunito\(\{[\s\S]*?\}\)/)?.[0] ?? "";
    expect(nunito).toMatch(/weight:\s*\["600",\s*"700",\s*"800"\]/);
    expect(nunito).not.toMatch(/"400"/);
    expect(css).toMatch(/body\s*\{[\s\S]*font-weight:\s*600/);
  });
});
