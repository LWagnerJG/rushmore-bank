/**
 * Buttery draft-board fit updates that track the software keyboard.
 *
 * Writes CSS vars directly (no React re-render per frame). Follows
 * visualViewport resize/scroll; also VirtualKeyboard geometrychange when
 * the browser exposes it. prefers-reduced-motion snaps immediately.
 */

import {
  computeDraftBoardFit,
  DRAFT_BOARD_FIT_BASE,
  draftBoardFitStyle,
  type DraftBoardFit,
} from "./draft-board-fit";

/** Per-frame blend toward the viewport target (~60fps). High = snappy track. */
export const DRAFT_FIT_FOLLOW = 0.58;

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
 * Reduced motion (or identical values) snaps; otherwise exponential follow.
 *
 * While the keyboard is opening (target shorter than displayed), vertical
 * metrics never lag *above* the target — that would clip the bottom rows.
 * Expanding (keyboard closing) may ease up into leftover space.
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
  const follow = opts.follow ?? DRAFT_FIT_FOLLOW;
  const lerped = lerpDraftBoardFit(displayed, target, follow);
  if (target.cellH < displayed.cellH - DRAFT_FIT_EPS) {
    // Compressing with the keyboard — stay at or below the live target.
    return {
      ...lerped,
      cellH: Math.min(lerped.cellH, target.cellH),
      gapY: Math.min(lerped.gapY, target.gapY),
      thH: Math.min(lerped.thH, target.thH),
      cellPadY: Math.min(lerped.cellPadY, target.cellPadY),
      cellFs: Math.min(lerped.cellFs, target.cellFs),
    };
  }
  return lerped;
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
 * the browser reports it (Android Chrome). Falls back to visualViewport.
 */
export function keyboardAwareViewportBottomPx(input: {
  innerHeight: number;
  visualViewportHeight?: number | null;
  visualViewportOffsetTop?: number | null;
  /** navigator.virtualKeyboard.boundingRect.height when overlays content. */
  virtualKeyboardHeight?: number | null;
}): number {
  const vkH = input.virtualKeyboardHeight;
  const vvH = input.visualViewportHeight;
  const vvTop = input.visualViewportOffsetTop ?? 0;

  if (
    typeof vvH === "number" &&
    Number.isFinite(vvH) &&
    vvH > 0 &&
    typeof vvTop === "number" &&
    Number.isFinite(vvTop)
  ) {
    const vvBottom = vvTop + vvH;
    // When VK overlays and reports a height, visible content ends above it.
    if (
      typeof vkH === "number" &&
      Number.isFinite(vkH) &&
      vkH > 0 &&
      // Only tighten if VK claims more occlusion than visualViewport alone.
      input.innerHeight - vkH < vvBottom - 1
    ) {
      return Math.max(0, input.innerHeight - vkH);
    }
    return vvBottom;
  }

  if (typeof vkH === "number" && Number.isFinite(vkH) && vkH > 0) {
    return Math.max(0, input.innerHeight - vkH);
  }

  if (typeof vvH === "number" && Number.isFinite(vvH) && vvH > 0) {
    return vvH;
  }
  return input.innerHeight;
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
