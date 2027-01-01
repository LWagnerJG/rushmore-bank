/**
 * Scale the draft board so every player row and pick cell fits in the
 * visible viewport — including when the iOS keyboard shrinks visualViewport.
 *
 * Layout is one row per player (name column + pick cells). Prefer shrinking
 * cell height / padding / type / gaps over scrolling. Never grows past the
 * comfortable base sizes (declutter contract).
 */

export type DraftBoardFit = {
  /** Body cell outer height (px) — one player row. */
  cellH: number;
  cellPadY: number;
  cellPadX: number;
  cellFs: number;
  /** Category header row budget (px), including padding. */
  thH: number;
  thPadY: number;
  thFs: number;
  gapX: number;
  gapY: number;
  /** Left player column width (px). */
  nameColW: number;
  /** Bean avatar size inside the name column (px). */
  avatarSize: number;
};

/** Comfortable phone sizes (~2–5 seats, keyboard closed). */
export const DRAFT_BOARD_FIT_BASE: DraftBoardFit = {
  cellH: 48,
  cellPadY: 5,
  cellPadX: 7,
  cellFs: 13,
  thH: 22,
  thPadY: 3,
  thFs: 11,
  gapX: 6,
  gapY: 3,
  nameColW: 96,
  avatarSize: 22,
};

/**
 * Smallest readable tiles on 10 seats + keyboard.
 * Vertical budget is the hard constraint (one row per seat).
 */
export const DRAFT_BOARD_FIT_FLOOR: DraftBoardFit = {
  cellH: 14,
  cellPadY: 0,
  cellPadX: 2,
  cellFs: 8,
  thH: 12,
  thPadY: 0,
  thFs: 8,
  gapX: 2,
  gapY: 1,
  nameColW: 56,
  avatarSize: 12,
};

/** Tallest comfortable player rows — soak unused vertical space (still no scroll). */
export const DRAFT_BOARD_FIT_CEIL_CELL_H = 72;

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
    nameColW: lerp(from.nameColW, to.nameColW, u),
    avatarSize: lerp(from.avatarSize, to.avatarSize, u),
  };
}

/**
 * Vertical space consumed by category header + player rows + border-spacing.
 * `seatCount` is the body row count (one row per player).
 */
export function draftBoardFitHeight(
  fit: DraftBoardFit,
  seatCount: number,
): number {
  const seats = Math.max(1, Math.floor(seatCount));
  // 1 header + N body rows → N vertical border-spacing gaps.
  return fit.thH + seats * fit.cellH + seats * fit.gapY;
}

/**
 * Seat-count densify before height pressure. Many player rows tighten
 * first so 7–10 seats stay no-scroll without waiting for keyboard shrink.
 */
export function seatDensifyT(seatCount: number): number {
  const n = Math.max(1, Math.floor(seatCount));
  if (n <= 4) return 0;
  if (n <= 6) return 0.28;
  if (n <= 8) return 0.55;
  if (n <= 9) return 0.72;
  return 0.88;
}

/**
 * Pick sizes that fit `availableHeight` without scrolling.
 * When height is unknown / non-positive, return the seat-densified base.
 */
export function computeDraftBoardFit(input: {
  availableHeight: number;
  seatCount: number;
  /** Kept for call-site symmetry; height is driven by seat rows. */
  picksPerPlayer: number;
}): DraftBoardFit {
  const seats = Math.max(1, Math.floor(input.seatCount));
  const seatT = seatDensifyT(seats);
  const comfortable = mixFit(
    DRAFT_BOARD_FIT_BASE,
    DRAFT_BOARD_FIT_FLOOR,
    seatT,
  );

  const avail = input.availableHeight;
  if (!(typeof avail === "number") || !Number.isFinite(avail) || avail <= 0) {
    return roundFit(comfortable);
  }

  const comfortableH = draftBoardFitHeight(comfortable, seats);
  if (comfortableH <= avail) {
    // Grow row height into leftover viewport so sparse boards aren't a short
    // strip over a huge empty cream field — still no scroll.
    const leftover = avail - comfortableH;
    if (leftover < 4) return roundFit(comfortable);
    const perRow = leftover / seats;
    const grownH = Math.min(
      DRAFT_BOARD_FIT_CEIL_CELL_H,
      comfortable.cellH + perRow,
    );
    const grown: DraftBoardFit = {
      ...comfortable,
      cellH: grownH,
      cellPadY: Math.min(8, comfortable.cellPadY + (grownH >= 40 ? 1 : 0)),
      cellFs: Math.min(14, comfortable.cellFs + (grownH >= 44 ? 1 : 0)),
      gapY: Math.min(6, comfortable.gapY + (grownH >= 48 ? 1 : 0)),
      thH: Math.min(26, comfortable.thH + (grownH >= 44 ? 2 : 0)),
      thFs: Math.min(
        12,
        Math.max(comfortable.thFs, grownH >= 44 ? 11 : comfortable.thFs),
      ),
      nameColW: Math.min(110, comfortable.nameColW + (grownH >= 44 ? 4 : 0)),
      avatarSize: Math.min(
        26,
        comfortable.avatarSize + (grownH >= 44 ? 2 : 0),
      ),
    };
    // If growth overshoots (padding/gap), pull cellH back.
    if (draftBoardFitHeight(grown, seats) > avail) {
      const over = draftBoardFitHeight(grown, seats) - avail;
      grown.cellH = Math.max(comfortable.cellH, grown.cellH - over / seats);
    }
    return clampFitToAvail(roundFit(grown), seats, avail);
  }

  const floorH = draftBoardFitHeight(DRAFT_BOARD_FIT_FLOOR, seats);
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
    if (draftBoardFitHeight(candidate, seats) <= avail) {
      best = candidate;
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return clampFitToAvail(roundFit(best), seats, avail);
}

/** After 0.1px rounding, pull cellH back if height overshoots avail. */
function clampFitToAvail(
  fit: DraftBoardFit,
  seats: number,
  avail: number,
): DraftBoardFit {
  let next = { ...fit };
  for (let i = 0; i < 8; i++) {
    const h = draftBoardFitHeight(next, seats);
    if (h <= avail) return next;
    // Floor (not round) so 0.05px reductions don't bounce back up.
    next = {
      ...next,
      cellH: Math.max(
        DRAFT_BOARD_FIT_FLOOR.cellH,
        Math.floor((next.cellH - (h - avail) / seats) * 10) / 10,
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
    nameColW: Math.round(fit.nameColW * 10) / 10,
    avatarSize: Math.round(fit.avatarSize),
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
    "--draft-name-col-w": `${fit.nameColW}px`,
    "--draft-avatar-size": `${fit.avatarSize}px`,
  };
}

/**
 * Visible bottom for board fit from visualViewport **height** vs the layout
 * viewport. Intentionally ignores `offsetTop` / scroll: on iOS Safari a page
 * pan with the keyboard still up raises offsetTop until offsetTop+height ≈
 * innerHeight, which falsely looks like the keyboard closed.
 *
 * Keyboard occlusion = innerHeight − visualViewport.height.
 * `visualViewportOffsetTop` is accepted for call-site compat and ignored.
 */
export function visualViewportBottomPx(input: {
  innerHeight: number;
  visualViewportHeight?: number | null;
  /** Ignored — kept so callers can pass the live sample without branching. */
  visualViewportOffsetTop?: number | null;
}): number {
  const vvH = input.visualViewportHeight;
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
  /** Ignored for sizing — see visualViewportBottomPx. */
  visualViewportOffsetTop?: number | null;
  /** navigator.virtualKeyboard.boundingRect.height when present. */
  virtualKeyboardHeight?: number | null;
  /** Keep a little air above the keyboard / home indicator. */
  bottomPad?: number;
}): number {
  const vvBottom = visualViewportBottomPx(input);
  const vkH = input.virtualKeyboardHeight;
  let bottom = vvBottom;
  if (typeof vkH === "number" && Number.isFinite(vkH) && vkH > 0) {
    const vkBottom = Math.max(0, input.innerHeight - vkH);
    // Prefer the tighter (higher) occlusion so the board clears the keyboard.
    bottom = Math.min(vvBottom, vkBottom);
  }
  // A bit more air above the keyboard so mid-slide frames never clip the
  // last player row (border-spacing / subpixel).
  const pad = input.bottomPad ?? 12;
  return Math.max(0, bottom - input.boardTop - pad);
}

