import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DRAFT_BOARD_FIT_BASE,
  DRAFT_BOARD_FIT_FLOOR,
} from "../draft-board-fit";
import {
  applyDraftBoardFitVars,
  applyKeyboardHeightFit,
  clampFitHeightToAvailable,
  DRAFT_FIT_FOLLOW,
  fitNearlyEqual,
  keyboardAwareViewportBottomPx,
  keyboardVisualViewportState,
  latchBoardTopPx,
  lerpDraftBoardFit,
  prefersReducedMotion,
  stepDraftBoardFitDisplay,
} from "../draft-board-smooth";

const board = readFileSync(
  resolve(__dirname, "../../components/DraftBoard.tsx"),
  "utf8",
);
const css = readFileSync(resolve(__dirname, "../../app/globals.css"), "utf8");
const layout = readFileSync(
  resolve(__dirname, "../../app/layout.tsx"),
  "utf8",
);
const iosKeyboardE2e = readFileSync(
  resolve(__dirname, "../../../scripts/verify-ios-keyboard.ts"),
  "utf8",
);

describe("draft board keyboard-smooth fit", () => {
  it("lerps cell height toward the keyboard-compressed target", () => {
    const mid = lerpDraftBoardFit(
      DRAFT_BOARD_FIT_BASE,
      DRAFT_BOARD_FIT_FLOOR,
      0.5,
    );
    expect(mid.cellH).toBeGreaterThan(DRAFT_BOARD_FIT_FLOOR.cellH);
    expect(mid.cellH).toBeLessThan(DRAFT_BOARD_FIT_BASE.cellH);
    expect(DRAFT_FIT_FOLLOW).toBeGreaterThan(0.3);
    expect(DRAFT_FIT_FOLLOW).toBeLessThan(1);
  });

  it("tracks compress 1:1 and eases expand; chrome lock keeps type/name", () => {
    // Expanding (keyboard closing): ease up, may lag below target.
    const expanding = stepDraftBoardFitDisplay(
      DRAFT_BOARD_FIT_FLOOR,
      DRAFT_BOARD_FIT_BASE,
      { reducedMotion: false, follow: 0.5 },
    );
    expect(expanding.cellH).toBeGreaterThan(DRAFT_BOARD_FIT_FLOOR.cellH);
    expect(expanding.cellH).toBeLessThanOrEqual(DRAFT_BOARD_FIT_BASE.cellH);

    // Compressing: follow this frame's target (keyboard slide supplies steps).
    const compressing = stepDraftBoardFitDisplay(
      DRAFT_BOARD_FIT_BASE,
      DRAFT_BOARD_FIT_FLOOR,
      { reducedMotion: false, follow: 0.5 },
    );
    expect(compressing.cellH).toBe(DRAFT_BOARD_FIT_FLOOR.cellH);

    const locked = applyKeyboardHeightFit(
      DRAFT_BOARD_FIT_BASE,
      DRAFT_BOARD_FIT_FLOOR,
    );
    expect(locked.cellH).toBe(DRAFT_BOARD_FIT_FLOOR.cellH);
    // Name column stays put; type/avatar may shrink uniformly into the row.
    expect(locked.nameColW).toBe(DRAFT_BOARD_FIT_BASE.nameColW);
    expect(locked.avatarSize).toBeLessThanOrEqual(locked.cellH);
    expect(locked.cellFs).toBeLessThanOrEqual(DRAFT_BOARD_FIT_BASE.cellFs);
    expect(locked.cellFs).toBeGreaterThanOrEqual(DRAFT_BOARD_FIT_FLOOR.cellFs);

    const clamped = clampFitHeightToAvailable(
      { ...DRAFT_BOARD_FIT_BASE, cellH: 40 },
      10,
      180,
    );
    expect(clamped.cellH).toBeLessThan(40);
    expect(clamped.cellFs).toBe(DRAFT_BOARD_FIT_BASE.cellFs);

    const snapped = stepDraftBoardFitDisplay(
      DRAFT_BOARD_FIT_BASE,
      DRAFT_BOARD_FIT_FLOOR,
      { reducedMotion: true },
    );
    expect(snapped.cellH).toBe(DRAFT_BOARD_FIT_FLOOR.cellH);
    expect(fitNearlyEqual(snapped, DRAFT_BOARD_FIT_FLOOR)).toBe(true);
  });

  it("applies CSS vars onto an element without React", () => {
    const el = { style: { setProperty: new Map<string, string>() } };
    const fake = {
      style: {
        setProperty(k: string, v: string) {
          el.style.setProperty.set(k, v);
        },
      },
    } as unknown as HTMLElement;
    applyDraftBoardFitVars(fake, DRAFT_BOARD_FIT_BASE);
    expect(el.style.setProperty.get("--draft-cell-h")).toMatch(/px$/);
    expect(el.style.setProperty.get("--draft-avatar-size")).toMatch(/px$/);
  });

  it("tightens the visible bottom when VirtualKeyboard occludes more", () => {
    expect(
      keyboardAwareViewportBottomPx({
        innerHeight: 844,
        visualViewportHeight: 844,
        visualViewportOffsetTop: 0,
        virtualKeyboardHeight: 380,
      }),
    ).toBe(464);
    expect(
      keyboardAwareViewportBottomPx({
        innerHeight: 844,
        visualViewportHeight: 460,
        visualViewportOffsetTop: 0,
        virtualKeyboardHeight: 0,
      }),
    ).toBe(460);
    // Pan/scroll offsetTop must not look like the keyboard closed.
    expect(
      keyboardAwareViewportBottomPx({
        innerHeight: 844,
        visualViewportHeight: 464,
        visualViewportOffsetTop: 300,
        virtualKeyboardHeight: 0,
      }),
    ).toBe(464);
  });

  it("keys keyboard open off height only; freezes boardTop while open", () => {
    const open = keyboardVisualViewportState({
      innerHeight: 844,
      visualViewportHeight: 464,
    });
    expect(open.keyboardOpen).toBe(true);
    expect(open.bottomPx).toBe(464);

    // Same height after a pan — still open; bottom unchanged.
    const scrolled = keyboardVisualViewportState({
      innerHeight: 844,
      visualViewportHeight: 464,
    });
    expect(scrolled.keyboardOpen).toBe(true);
    expect(scrolled.bottomPx).toBe(464);

    // Closing slide: follow live height 1:1 (smooth expand).
    const midClose = keyboardVisualViewportState({
      innerHeight: 844,
      visualViewportHeight: 600,
    });
    expect(midClose.keyboardOpen).toBe(true);
    expect(midClose.bottomPx).toBe(600);

    // Height recovered → closed.
    const closed = keyboardVisualViewportState({
      innerHeight: 844,
      visualViewportHeight: 844,
    });
    expect(closed.keyboardOpen).toBe(false);
    expect(closed.bottomPx).toBe(844);

    const topOpen = latchBoardTopPx({
      measuredTop: 210,
      latchedTop: null,
      keyboardOpen: true,
    });
    expect(topOpen.boardTop).toBe(210);
    // Board slides up in visual coords (scroll) — keep the larger top.
    const topScrolled = latchBoardTopPx({
      measuredTop: 40,
      latchedTop: topOpen.latchedTop,
      keyboardOpen: true,
    });
    expect(topScrolled.boardTop).toBe(210);
    const topClosed = latchBoardTopPx({
      measuredTop: 40,
      latchedTop: topScrolled.latchedTop,
      keyboardOpen: false,
    });
    expect(topClosed.latchedTop).toBeNull();
    expect(topClosed.boardTop).toBe(40);
  });

  it("wires rAF smooth tracking + chrome lock + reduced-motion", () => {
    expect(board).toMatch(/data-draft-fit-smooth/);
    expect(board).toMatch(/applyDraftBoardFitVars/);
    expect(board).toMatch(/applyKeyboardHeightFit/);
    expect(board).toMatch(/clampFitHeightToAvailable/);
    expect(board).toMatch(/keyboardVisualViewportState/);
    expect(board).toMatch(/latchBoardTopPx/);
    expect(board).toMatch(/chromeFitRef/);
    expect(board).toMatch(/stepDraftBoardFitDisplay/);
    expect(board).toMatch(/prefersReducedMotion/);
    expect(board).toMatch(/geometrychange/);
    expect(board).toMatch(/virtualKeyboard/);
    expect(board).toMatch(/requestAnimationFrame/);
    expect(board).toMatch(/draft-kb-scroll-lock/);
    // Must not size on visualViewport scroll / offsetTop pans.
    expect(board).not.toMatch(/addEventListener\("scroll"/);
    expect(board).not.toMatch(/setFit\(/);
    expect(css).toMatch(/data-draft-fit-smooth/);
    expect(css).toMatch(/draft-kb-scroll-lock/);
    expect(css).toMatch(
      /prefers-reduced-motion:\s*reduce[\s\S]*?data-draft-fit-smooth/,
    );
    expect(layout).toMatch(/interactiveWidget:\s*"resizes-visual"/);
    expect(iosKeyboardE2e).toMatch(/board stays compressed after page scroll/);
    expect(iosKeyboardE2e).toMatch(/window\.scrollTo\(0, 180\)/);
    expect(prefersReducedMotion(() => ({ matches: true }) as MediaQueryList)).toBe(
      true,
    );
  });
});
