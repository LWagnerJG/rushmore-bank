/**
 * Buttery draft-board fit updates that track the software keyboard.
 *
 * Writes CSS vars directly (no React re-render per frame). Follows
 * visualViewport **resize** (height) and VirtualKeyboard geometrychange when
 * the browser exposes it — never visualViewport scroll / offsetTop.
 * prefers-reduced-motion snaps immediately.
 *
 * While the keyboard moves, only vertical metrics change (row height, Y
 * padding, gaps, header budget). Type size, name column width, and avatar
 * size stay locked to the roomy chrome so glyphs never scaleY-squish and
 * name truncation does not change mid-slide.
 */

import {
  computeDraftBoardFit,
  DRAFT_BOARD_FIT_BASE,
  DRAFT_BOARD_FIT_FLOOR,
  draftBoardFitHeight,
  draftBoardFitStyle,
  type DraftBoardFit,
} from "./draft-board-fit";

/**
 * Per-frame blend when easing into leftover space (keyboard closing).
 * Opening tracks the live viewport 1:1 (see stepDraftBoardFitDisplay).
 */
export const DRAFT_FIT_FOLLOW = 0.72;

/** Stop the rAF loop once every field is this close to target. */
export const DRAFT_FIT_EPS = 0.08;

export function prefersReducedMotion(
  matchMedia: ((q: string) => MediaQueryList) | undefined = globalThis.matchMedia,
): boolean {
  if (typeof matchMedia !== "function") return false;
  try {
    return matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export function applyDraftBoardFitVars(
  el: HTMLElement,
  fit: DraftBoardFit,
): void {
  const vars = draftBoardFitStyle(fit);
  for (const key of Object.keys(vars) as Array<keyof typeof vars>) {
    el.style.setProperty(key, vars[key]!);
  }
}

function clamp01(t: number): number {
  return Math.min(1, Math.max(0, t));
}

export function lerpDraftBoardFit(
  from: DraftBoardFit,
  to: DraftBoardFit,
  t: number,
): DraftBoardFit {
  const u = clamp01(t);
  const L = (a: number, b: number) => a + (b - a) * u;
  return {
    cellH: L(from.cellH, to.cellH),
    cellPadY: L(from.cellPadY, to.cellPadY),
    cellPadX: L(from.cellPadX, to.cellPadX),
    cellFs: L(from.cellFs, to.cellFs),
    thH: L(from.thH, to.thH),
    thPadY: L(from.thPadY, to.thPadY),
    thFs: L(from.thFs, to.thFs),
    gapX: L(from.gapX, to.gapX),
    gapY: L(from.gapY, to.gapY),
    nameColW: L(from.nameColW, to.nameColW),
    avatarSize: Math.round(L(from.avatarSize, to.avatarSize)),
  };
}

/**
 * Take vertical budget from `measured`. Keep name-column width from `chrome`
 * so truncation stays put. Type + avatar may shrink uniformly with row height
 * (never scaleY) so glyphs keep their proportions inside short rows.
 */
export function applyKeyboardHeightFit(
  chrome: DraftBoardFit,
  measured: DraftBoardFit,
): DraftBoardFit {
  const cellH = measured.cellH;
  // Square avatar that fits the row — width === height, no vertical squash.
  const avatarSize = Math.max(
    10,
    Math.min(chrome.avatarSize, Math.floor(Math.max(10, cellH - 2))),
  );
  // Uniform type shrink only when the row is shorter than the chrome type needs.
  const maxFs = Math.max(
    DRAFT_BOARD_FIT_FLOOR.cellFs,
    Math.min(chrome.cellFs, cellH / 1.3),
  );
  return {
    cellH,
    cellPadY: measured.cellPadY,
    gapY: measured.gapY,
    thH: measured.thH,
    thPadY: measured.thPadY,
    cellFs: maxFs,
    thFs: Math.min(chrome.thFs, Math.max(DRAFT_BOARD_FIT_FLOOR.thFs, maxFs)),
    cellPadX: chrome.cellPadX,
    gapX: chrome.gapX,
    nameColW: chrome.nameColW,
    avatarSize,
  };
}

/**
 * After chrome-lock, pull cellH down if the board would still exceed the
 * visible budget (border-spacing / rounding / mid-frame lag).
 */
export function clampFitHeightToAvailable(
  fit: DraftBoardFit,
  seatCount: number,
  availableHeight: number,
): DraftBoardFit {
  const seats = Math.max(1, Math.floor(seatCount));
  const avail = availableHeight;
  if (!(typeof avail === "number") || !Number.isFinite(avail) || avail <= 0) {
    return fit;
  }
  let next = { ...fit };
  for (let i = 0; i < 24; i++) {
    if (draftBoardFitHeight(next, seats) <= avail) return next;
    next = {
      ...next,
      cellH: Math.max(
        DRAFT_BOARD_FIT_FLOOR.cellH,
        Math.floor((next.cellH - 0.5) * 10) / 10,
      ),
    };
  }
  return next;
}

export function fitNearlyEqual(
  a: DraftBoardFit,
  b: DraftBoardFit,
  eps: number = DRAFT_FIT_EPS,
): boolean {
  return (
    Math.abs(a.cellH - b.cellH) <= eps &&
    Math.abs(a.cellPadY - b.cellPadY) <= eps &&
    Math.abs(a.cellPadX - b.cellPadX) <= eps &&
    Math.abs(a.cellFs - b.cellFs) <= eps &&
    Math.abs(a.thH - b.thH) <= eps &&
    Math.abs(a.thPadY - b.thPadY) <= eps &&
    Math.abs(a.thFs - b.thFs) <= eps &&
    Math.abs(a.gapX - b.gapX) <= eps &&
    Math.abs(a.gapY - b.gapY) <= eps &&
    Math.abs(a.nameColW - b.nameColW) <= eps &&
    Math.abs(a.avatarSize - b.avatarSize) <= 0.5
  );
}

/**
 * One animation frame of displayed → target.
 *
 * Keyboard opening (target shorter): snap vertical metrics to the live
 * viewport target so each visualViewport frame is followed 1:1 — smoothness
 * comes from the keyboard slide itself, not a lagging tween that would clip.
 * Keyboard closing (target taller): ease vertical metrics up.
 * Type / name chrome should already be locked equal on both sides.
 */
export function stepDraftBoardFitDisplay(
  displayed: DraftBoardFit,
  target: DraftBoardFit,
  opts: { reducedMotion: boolean; follow?: number } = {
    reducedMotion: false,
  },
): DraftBoardFit {
  if (opts.reducedMotion || fitNearlyEqual(displayed, target)) {
    return { ...target };
  }

  // Opening / compressing with the keyboard — track this frame's target.
  if (target.cellH < displayed.cellH - DRAFT_FIT_EPS) {
    return { ...target };
  }

  // Closing — ease into leftover height.
  const follow = opts.follow ?? DRAFT_FIT_FOLLOW;
  const lerped = lerpDraftBoardFit(displayed, target, follow);
  return {
    ...target,
    cellH: lerped.cellH,
    cellPadY: lerped.cellPadY,
    gapY: lerped.gapY,
    thH: lerped.thH,
    thPadY: lerped.thPadY,
  };
}

/** Safe initial fit before the first viewport measure. */
export function initialDraftBoardFit(seatCount: number): DraftBoardFit {
  return computeDraftBoardFit({
    availableHeight: 0,
    seatCount,
    picksPerPlayer: 4,
  });
}

/**
 * Visible bottom edge accounting for VirtualKeyboard overlay geometry when
 * the browser reports it (Android Chrome). Uses visualViewport **height**
 * only — never offsetTop — so a scroll/pan with the keyboard up cannot look
 * like the keyboard closed.
 */
export function keyboardAwareViewportBottomPx(input: {
  innerHeight: number;
  visualViewportHeight?: number | null;
  /** Ignored for sizing — see visualViewportBottomPx. */
  visualViewportOffsetTop?: number | null;
  /** navigator.virtualKeyboard.boundingRect.height when overlays content. */
  virtualKeyboardHeight?: number | null;
}): number {
  const vkH = input.virtualKeyboardHeight;
  const vvH = input.visualViewportHeight;
  const vvBottom =
    typeof vvH === "number" && Number.isFinite(vvH) && vvH > 0
      ? vvH
      : input.innerHeight;

  if (typeof vkH === "number" && Number.isFinite(vkH) && vkH > 0) {
    const vkBottom = Math.max(0, input.innerHeight - vkH);
    return Math.min(vvBottom, vkBottom);
  }

  return vvBottom;
}

/** Gap (layout − visual) that counts as the software keyboard being up. */
export const DRAFT_KB_OPEN_GAP_PX = 24;

/**
 * Keyboard open/closed from visualViewport **height** vs the layout viewport.
 * Scroll/offsetTop never factor in. While open, callers should freeze boardTop
 * (see latchBoardTopPx) and keep tracking live height 1:1 for the slide.
 * Treat as closed only when height recovers near innerHeight.
 */
export function keyboardVisualViewportState(input: {
  innerHeight: number;
  visualViewportHeight?: number | null;
  openGapPx?: number;
}): { bottomPx: number; keyboardOpen: boolean } {
  const full = input.innerHeight;
  const gap = input.openGapPx ?? DRAFT_KB_OPEN_GAP_PX;
  const vvH = input.visualViewportHeight;
  if (!(typeof vvH === "number") || !Number.isFinite(vvH) || vvH <= 0) {
    return { bottomPx: full, keyboardOpen: false };
  }
  return {
    bottomPx: vvH,
    keyboardOpen: vvH < full - gap,
  };
}

/**
 * While the keyboard is open, never let boardTop shrink (scroll/pan moves the
 * board up in visual coords and would otherwise inflate available height).
 */
export function latchBoardTopPx(input: {
  measuredTop: number;
  latchedTop: number | null;
  keyboardOpen: boolean;
}): { boardTop: number; latchedTop: number | null } {
  if (!input.keyboardOpen) {
    return { boardTop: input.measuredTop, latchedTop: null };
  }
  const top =
    input.latchedTop == null
      ? input.measuredTop
      : Math.max(input.latchedTop, input.measuredTop);
  return { boardTop: top, latchedTop: top };
}

export function readVirtualKeyboardHeightPx(
  vk: { boundingRect?: { height: number } } | null | undefined,
): number | null {
  const h = vk?.boundingRect?.height;
  if (typeof h === "number" && Number.isFinite(h) && h > 0) return h;
  return null;
}

/** Apply base CSS vars for SSR / first paint before measure runs. */
export function draftBoardFitStyleOrBase(
  fit: DraftBoardFit | null | undefined,
): Record<`--draft-${string}`, string> {
  return draftBoardFitStyle(fit ?? DRAFT_BOARD_FIT_BASE);
}
