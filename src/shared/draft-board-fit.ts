/**
 * Scale the draft board so every seat column and pick row fits in the
 * visible viewport — including when the iOS keyboard shrinks visualViewport.
 *
 * Prefer shrinking cell height / padding / type / gaps over scrolling.
 * Never grows past the comfortable base sizes (declutter contract).
 */

export type DraftBoardFit = {
  /** Body cell outer height (px). */
  cellH: number;
  cellPadY: number;
  cellPadX: number;
  cellFs: number;
  /** Header row budget (px), including padding. */
  thH: number;
  thPadY: number;
  thFs: number;
  gapX: number;
  gapY: number;
};

/** Comfortable phone sizes (~2–5 seats, keyboard closed). */
export const DRAFT_BOARD_FIT_BASE: DraftBoardFit = {
  cellH: 46,
  cellPadY: 6,
  cellPadX: 9,
  cellFs: 13,
  thH: 28,
  thPadY: 5,
  thFs: 12,
  gapX: 8,
  gapY: 4,
};

/** Smallest readable tiles on SE + keyboard + 8–9 seats. */
export const DRAFT_BOARD_FIT_FLOOR: DraftBoardFit = {
  cellH: 28,
  cellPadY: 2,
  cellPadX: 3,
  cellFs: 10,
  thH: 18,
  thPadY: 1,
  thFs: 9,
  gapX: 2,
  gapY: 2,
};

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mixFit(from: DraftBoardFit, to: DraftBoardFit, t: number): DraftBoardFit {
  const u = clamp(t, 0, 1);
  return {
    cellH: lerp(from.cellH, to.cellH, u),
    cellPadY: lerp(from.cellPadY, to.cellPadY, u),
    cellPadX: lerp(from.cellPadX, to.cellPadX, u),
    cellFs: lerp(from.cellFs, to.cellFs, u),
    thH: lerp(from.thH, to.thH, u),
    thPadY: lerp(from.thPadY, to.thPadY, u),
    thFs: lerp(from.thFs, to.thFs, u),
    gapX: lerp(from.gapX, to.gapX, u),
    gapY: lerp(from.gapY, to.gapY, u),
  };
}

/** Vertical space consumed by header + pick rows + border-spacing. */
export function draftBoardFitHeight(
  fit: DraftBoardFit,
  picksPerPlayer: number,
): number {
  const picks = Math.max(1, Math.floor(picksPerPlayer));
  // 1 header + N body rows → N vertical border-spacing gaps.
  return fit.thH + picks * fit.cellH + picks * fit.gapY;
}

/**
 * Seat-count densify before height pressure. Wide tables tighten first so
 * equal-width columns stay readable without horizontal scroll.
 */
export function seatDensifyT(seatCount: number): number {
  const n = Math.max(1, Math.floor(seatCount));
  if (n <= 5) return 0;
  if (n <= 7) return 0.35;
  if (n <= 9) return 0.62;
  return 0.78;
}

/**
 * Pick sizes that fit `availableHeight` without scrolling.
 * When height is unknown / non-positive, return the seat-densified base.
 */
export function computeDraftBoardFit(input: {
  availableHeight: number;
  seatCount: number;
  picksPerPlayer: number;
}): DraftBoardFit {
  const picks = Math.max(1, Math.floor(input.picksPerPlayer));
  const seatT = seatDensifyT(input.seatCount);
  const comfortable = mixFit(
    DRAFT_BOARD_FIT_BASE,
    DRAFT_BOARD_FIT_FLOOR,
    seatT,
  );

  const avail = input.availableHeight;
  if (!(typeof avail === "number") || !Number.isFinite(avail) || avail <= 0) {
    return roundFit(comfortable);
  }

  if (draftBoardFitHeight(comfortable, picks) <= avail) {
    return roundFit(comfortable);
  }

  const floorH = draftBoardFitHeight(DRAFT_BOARD_FIT_FLOOR, picks);
  if (avail <= floorH) {
    return { ...DRAFT_BOARD_FIT_FLOOR };
  }

  // Binary-search mix from comfortable → floor until it fits.
  let lo = 0;
  let hi = 1;
  let best = DRAFT_BOARD_FIT_FLOOR;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    const candidate = mixFit(comfortable, DRAFT_BOARD_FIT_FLOOR, mid);
    if (draftBoardFitHeight(candidate, picks) <= avail) {
      best = candidate;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return roundFit(best);
}

function roundFit(fit: DraftBoardFit): DraftBoardFit {
  return {
    cellH: Math.round(fit.cellH * 10) / 10,
    cellPadY: Math.round(fit.cellPadY * 10) / 10,
    cellPadX: Math.round(fit.cellPadX * 10) / 10,
    cellFs: Math.round(fit.cellFs * 10) / 10,
    thH: Math.round(fit.thH * 10) / 10,
    thPadY: Math.round(fit.thPadY * 10) / 10,
    thFs: Math.round(fit.thFs * 10) / 10,
    gapX: Math.round(fit.gapX * 10) / 10,
    gapY: Math.round(fit.gapY * 10) / 10,
  };
}

/** CSS custom properties applied on `.draft-board`. */
export function draftBoardFitStyle(
  fit: DraftBoardFit,
): Record<`--draft-${string}`, string> {
  return {
    "--draft-cell-h": `${fit.cellH}px`,
    "--draft-cell-pad-y": `${fit.cellPadY}px`,
    "--draft-cell-pad-x": `${fit.cellPadX}px`,
    "--draft-cell-fs": `${fit.cellFs}px`,
    "--draft-th-h": `${fit.thH}px`,
    "--draft-th-pad-y": `${fit.thPadY}px`,
    "--draft-th-fs": `${fit.thFs}px`,
    "--draft-gap-x": `${fit.gapX}px`,
    "--draft-gap-y": `${fit.gapY}px`,
  };
}

/**
 * Visible bottom edge of the visual viewport in layout coordinates.
 * Matches iOS keyboard: layout viewport stays tall; visualViewport shrinks.
 */
export function visualViewportBottomPx(input: {
  innerHeight: number;
  visualViewportHeight?: number | null;
  visualViewportOffsetTop?: number | null;
}): number {
  const vvH = input.visualViewportHeight;
  const vvTop = input.visualViewportOffsetTop;
  if (
    typeof vvH === "number" &&
    Number.isFinite(vvH) &&
    vvH > 0 &&
    typeof vvTop === "number" &&
    Number.isFinite(vvTop)
  ) {
    return vvTop + vvH;
  }
  if (typeof vvH === "number" && Number.isFinite(vvH) && vvH > 0) {
    return vvH;
  }
  return input.innerHeight;
}

/** Pixels from element top to the visible viewport bottom, minus a small pad. */
export function availableDraftBoardHeightPx(input: {
  boardTop: number;
  innerHeight: number;
  visualViewportHeight?: number | null;
  visualViewportOffsetTop?: number | null;
  /** Keep a little air above the keyboard / home indicator. */
  bottomPad?: number;
}): number {
  const bottom = visualViewportBottomPx(input);
  const pad = input.bottomPad ?? 8;
  return Math.max(0, bottom - input.boardTop - pad);
}
