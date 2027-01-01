import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { draftHeaderLabel } from "../draft-header-label";

const board = readFileSync(
  resolve(__dirname, "../../components/DraftBoard.tsx"),
  "utf8",
);
const css = readFileSync(resolve(__dirname, "../../app/globals.css"), "utf8");

describe("draftHeaderLabel", () => {
  it("keeps You for the local seat", () => {
    expect(
      draftHeaderLabel("Christopher", { mine: true, seatCount: 7 }),
    ).toBe("You");
  });

  it("uses full names below 7 seats", () => {
    expect(
      draftHeaderLabel("Genevieve", { mine: false, seatCount: 6 }),
    ).toBe("Genevieve");
  });

  it("shortens to ~4 chars at 7–9 seats and ~3 at 10 so headers stay readable", () => {
    expect(
      draftHeaderLabel("Genevieve", { mine: false, seatCount: 7 }),
    ).toBe("Gene");
    expect(
      draftHeaderLabel("Christopher", { mine: false, seatCount: 8 }),
    ).toBe("Chri");
    expect(
      draftHeaderLabel("Genevieve", { mine: false, seatCount: 10 }),
    ).toBe("Gen");
  });

  it("wires short headers + no mid-word cell breaks on the board", () => {
    expect(board).toMatch(/draftHeaderLabel/);
    expect(board).toMatch(/draft-board-name-short/);
    expect(board).toMatch(/denseHeaders/);
    expect(css).toMatch(/\.draft-board-name-short/);
    expect(css).toMatch(
      /\.draft-board-cell-text\s*\{[\s\S]*?overflow-wrap:\s*normal/,
    );
  });
});
