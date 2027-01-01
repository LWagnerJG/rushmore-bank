import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  availableDraftBoardHeightPx,
  computeDraftBoardFit,
  DRAFT_BOARD_FIT_BASE,
  DRAFT_BOARD_FIT_FLOOR,
  draftBoardFitHeight,
  draftBoardFitStyle,
  seatDensifyT,
  visualViewportBottomPx,
} from "../draft-board-fit";
import { RULES } from "../rules";

const board = readFileSync(
  resolve(__dirname, "../../components/DraftBoard.tsx"),
  "utf8",
);
const panel = readFileSync(
  resolve(__dirname, "../../components/DraftPanel.tsx"),
  "utf8",
);
const room = readFileSync(
  resolve(__dirname, "../../components/RoomClient.tsx"),
  "utf8",
);
const css = readFileSync(resolve(__dirname, "../../app/globals.css"), "utf8");

describe("draft board fit (no scroll, one row per player)", () => {
  it("grows cell height into leftover viewport when there is room", () => {
    const fit = computeDraftBoardFit({
      availableHeight: 420,
      seatCount: 4,
      picksPerPlayer: RULES.picksPerPlayer,
    });
    expect(fit.cellH).toBeGreaterThan(DRAFT_BOARD_FIT_BASE.cellH);
    expect(draftBoardFitHeight(fit, 4)).toBeLessThanOrEqual(420);
  });

  it("densifies vertically for 7–10 seats while keeping the board in budget", () => {
    const fit7 = computeDraftBoardFit({
      availableHeight: 480,
      seatCount: 7,
      picksPerPlayer: 4,
    });
    const fit4 = computeDraftBoardFit({
      availableHeight: 480,
      seatCount: 4,
      picksPerPlayer: 4,
    });
    expect(fit7.gapY).toBeLessThanOrEqual(fit4.gapY);
    expect(fit7.nameColW).toBeLessThanOrEqual(fit4.nameColW);
    expect(draftBoardFitHeight(fit7, 7)).toBeLessThanOrEqual(480);
  });

  it("shrinks under keyboard-sized height without going below the floor", () => {
    // iPhone SE visual remainder above a ~304px keyboard is tight.
    const fit = computeDraftBoardFit({
      availableHeight: 160,
      seatCount: 4,
      picksPerPlayer: RULES.picksPerPlayer,
    });
    expect(draftBoardFitHeight(fit, 4)).toBeLessThanOrEqual(160);
    expect(fit.cellH).toBeGreaterThanOrEqual(DRAFT_BOARD_FIT_FLOOR.cellH);
    expect(fit.cellFs).toBeGreaterThanOrEqual(DRAFT_BOARD_FIT_FLOOR.cellFs);
    expect(fit.cellH).toBeLessThan(DRAFT_BOARD_FIT_BASE.cellH);
  });

  it("fits 10 player rows under a keyboard-sized budget", () => {
    const fit = computeDraftBoardFit({
      availableHeight: 220,
      seatCount: 10,
      picksPerPlayer: 4,
    });
    expect(draftBoardFitHeight(fit, 10)).toBeLessThanOrEqual(220);
    expect(fit.cellH).toBeGreaterThanOrEqual(DRAFT_BOARD_FIT_FLOOR.cellH);
  });

  it("densifies for many seats before height pressure", () => {
    expect(seatDensifyT(4)).toBe(0);
    expect(seatDensifyT(7)).toBeGreaterThan(0);
    expect(seatDensifyT(9)).toBeGreaterThan(seatDensifyT(7));
    const cozy = computeDraftBoardFit({
      availableHeight: 500,
      seatCount: 4,
      picksPerPlayer: 4,
    });
    const packed = computeDraftBoardFit({
      availableHeight: 500,
      seatCount: 9,
      picksPerPlayer: 4,
    });
    expect(packed.cellFs).toBeLessThan(cozy.cellFs);
    expect(packed.nameColW).toBeLessThan(cozy.nameColW);
  });

  it("reads visualViewport height for keyboard-aware available height", () => {
    expect(
      visualViewportBottomPx({
        innerHeight: 667,
        visualViewportHeight: 360,
        visualViewportOffsetTop: 0,
      }),
    ).toBe(360);
    // offsetTop must NOT inflate the bottom (iOS pan-with-keyboard bug).
    expect(
      visualViewportBottomPx({
        innerHeight: 844,
        visualViewportHeight: 464,
        visualViewportOffsetTop: 300,
      }),
    ).toBe(464);
    expect(
      availableDraftBoardHeightPx({
        boardTop: 200,
        innerHeight: 667,
        visualViewportHeight: 360,
        visualViewportOffsetTop: 200,
        bottomPad: 8,
      }),
    ).toBe(152);
    // Default pad is 12 so mid-keyboard frames keep a little air.
    expect(
      availableDraftBoardHeightPx({
        boardTop: 200,
        innerHeight: 667,
        visualViewportHeight: 360,
        visualViewportOffsetTop: 0,
      }),
    ).toBe(148);
  });

  it("exposes CSS vars and wires the board to measure visualViewport", () => {
    const style = draftBoardFitStyle(DRAFT_BOARD_FIT_BASE);
    expect(style["--draft-cell-h"]).toMatch(/px$/);
    expect(style["--draft-name-col-w"]).toMatch(/px$/);
    expect(board).toMatch(/computeDraftBoardFit/);
    expect(board).toMatch(/visualViewport/);
    expect(board).toMatch(/availableDraftBoardHeightPx/);
    expect(board).toMatch(/applyDraftBoardFitVars/);
    expect(board).toMatch(/data-draft-fit-smooth/);
    expect(board).toMatch(/draft-board-cell-fresh/);
    expect(board).toMatch(/draft-board-rows/);
    expect(board).toMatch(/draft-board-player/);
    expect(board).toMatch(/draftCategoryLabel/);
    expect(css).toMatch(/overflow:\s*hidden/);
    expect(css).toMatch(/--draft-cell-h/);
    expect(css).toMatch(/--draft-name-col-w/);
    expect(css).toMatch(/\.draft-board-cell-fresh/);
    expect(css).not.toMatch(
      /\.draft-board-scroll-snug,\s*\n\.draft-board-scroll-dense\s*\{[\s\S]*?max-height:\s*min\(50vh/,
    );
    // No forced horizontal minWidth / sideways scroll path.
    expect(board).not.toMatch(/minWidth:\s*Math\.max/);
    expect(board).toMatch(/minWidth:\s*0/);
  });

  it("keeps the quiet REVIEW hold on the draft board (no loud banner)", () => {
    expect(room).toMatch(/RULES\.reviewSeconds <= 0/);
    expect(room).toMatch(/DraftPanel state=\{state\}/);
    expect(panel).toMatch(/quietHold/);
    expect(panel).toMatch(/highlightLastPick=\{quietHold\}/);
    expect(panel).not.toMatch(/Everyone&apos;s in!|Everyone's in!/);
    expect(board).toMatch(/highlightLastPick/);
  });
});
