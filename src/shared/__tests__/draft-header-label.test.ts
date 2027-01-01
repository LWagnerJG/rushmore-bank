import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  draftCategoryLabel,
  draftHeaderLabel,
} from "../draft-header-label";

const board = readFileSync(
  resolve(__dirname, "../../components/DraftBoard.tsx"),
  "utf8",
);
const css = readFileSync(resolve(__dirname, "../../app/globals.css"), "utf8");

describe("draftHeaderLabel + draftCategoryLabel (row board)", () => {
  it("keeps You for the local seat", () => {
    expect(
      draftHeaderLabel("Christopher", { mine: true, seatCount: 7 }),
    ).toBe("You");
  });

  it("uses full names below 8 seats", () => {
    expect(
      draftHeaderLabel("Genevieve", { mine: false, seatCount: 6 }),
    ).toBe("Genevieve");
    expect(
      draftHeaderLabel("Genevieve", { mine: false, seatCount: 7 }),
    ).toBe("Genevieve");
  });

  it("shortens at 8–9 seats and further at 10 so the name column stays readable", () => {
    expect(
      draftHeaderLabel("Genevieve", { mine: false, seatCount: 8 }),
    ).toBe("Geneviev");
    expect(
      draftHeaderLabel("Christopher", { mine: false, seatCount: 8 }),
    ).toBe("Christop");
    expect(
      draftHeaderLabel("Genevieve", { mine: false, seatCount: 10 }),
    ).toBe("Genevi");
  });

  it("labels pick categories as short 1…N headers", () => {
    expect(draftCategoryLabel(0)).toBe("1");
    expect(draftCategoryLabel(3)).toBe("4");
  });

  it("wires row names + category headers + no mid-word cell breaks", () => {
    expect(board).toMatch(/draftHeaderLabel/);
    expect(board).toMatch(/draftCategoryLabel/);
    expect(board).toMatch(/draft-board-name-short/);
    expect(board).toMatch(/denseNames/);
    expect(board).toMatch(/draft-board-player/);
    expect(board).toMatch(/BeanAvatar/);
    expect(css).toMatch(/\.draft-board-name-short/);
    expect(css).toMatch(/\.draft-board-player/);
    expect(css).toMatch(
      /\.draft-board-cell-text\s*\{[\s\S]*?overflow-wrap:\s*normal/,
    );
  });
});
