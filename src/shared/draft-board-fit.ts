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
  cellPadX: 2,
  cellFs: 9,
  thH: 20,
  thPadY: 2,
  thFs: 11,
  gapX: 2,
  gapY: 2,
};

/** Tallest comfortable cells — soak unused vertical space (still no scroll). */
export const DRAFT_BOARD_FIT_CEIL_CELL_H = 104;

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
  // 7–10 columns on a phone need tighter type/padding so cells ellipsize
  // whole words ("Albatro…") instead of showing a clipped fragment.
  if (n <= 7) return 0.55;
  if (n <= 9) return 0.78;
  return 0.92;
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

  const comfortableH = draftBoardFitHeight(comfortable, picks);
  if (comfortableH <= avail) {
    // Grow cell height into leftover viewport so 7p boards aren't a short
    // strip over a huge empty cream field — still no scroll.
    const leftover = avail - comfortableH;
    if (leftover < 4) return roundFit(comfortable);
    const perRow = leftover / picks;
    const grownH = Math.min(
      DRAFT_BOARD_FIT_CEIL_CELL_H,
      comfortable.cellH + perRow,
    );
    const grown: DraftBoardFit = {
      ...comfortable,
      cellH: grownH,
      cellPadY: Math.min(10, comfortable.cellPadY + (grownH >= 54 ? 2 : 0)),
      cellFs: Math.min(14, comfortable.cellFs + (grownH >= 56 ? 1 : 0)),
      gapY: Math.min(8, comfortable.gapY + (grownH >= 58 ? 1 : 0)),
      thH: Math.min(32, comfortable.thH + (grownH >= 56 ? 2 : 0)),
      thFs: Math.min(13, Math.max(comfortable.thFs, grownH >= 56 ? 12 : comfortable.thFs)),
    };
    // If growth overshoots (padding/gap), pull cellH back.
    if (draftBoardFitHeight(grown, picks) > avail) {
      const over = draftBoardFitHeight(grown, picks) - avail;
      grown.cellH = Math.max(
        comfortable.cellH,
        grown.cellH - over / picks,
      );
    }
    return clampFitToAvail(roundFit(grown), picks, avail);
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
  return clampFitToAvail(roundFit(best), picks, avail);
}

/** After 0.1px rounding, pull cellH back if height overshoots avail. */
function clampFitToAvail(
  fit: DraftBoardFit,
  picks: number,
  avail: number,
): DraftBoardFit {
  let next = { ...fit };
  for (let i = 0; i < 8; i++) {
    const h = draftBoardFitHeight(next, picks);
    if (h <= avail) return next;
    // Floor (not round) so 0.05px reductions don't bounce back up.
    next = {
      ...next,
      cellH: Math.max(
        DRAFT_BOARD_FIT_FLOOR.cellH,
        Math.floor((next.cellH - (h - avail) / picks) * 10) / 10,
      ),
    };
  }
  return next;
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
