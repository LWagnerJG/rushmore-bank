/**
 * Best-effort haptics via navigator.vibrate (10–20ms pulses).
 *
 * iOS Safari / PWA: Vibration API is unsupported. We investigated the
 * Safari 17.4+/18 `<input type="checkbox" switch>` tap trick (native Taptic
 * when a switch is toggled). Programmatic label.click() is fragile and has
 * been restricted toward requiring a trusted user gesture; overlaying a
 * hidden switch on every control risks scroll/a11y side effects. Beans
 * therefore degrades to sound-only on iOS — no switch hack.
 *
 * Respects Sounds & haptics toggle + prefers-reduced-motion.
 * Never blocks gameplay.
 */

import { isSoundEnabled } from "@/lib/sound-prefs";

export type HapticKind =
  | "your_turn"
  | "dice_tick"
  | "dice_settle"
  | "beans_land"
  | "bust"
  | "bank"
  | "winner"
  | "confirm"
  /** @deprecated use dice_tick */
  | "tap_roll"
  /** @deprecated use dice_settle */
  | "settle";

const PATTERNS: Record<HapticKind, number | number[]> = {
  your_turn: 18,
  dice_tick: 10,
  dice_settle: 16,
  beans_land: 14,
  // Double-hit stamp pulse (Android; iOS ignores vibrate).
  bust: [18, 40, 22],
  bank: 16,
  winner: 20,
  confirm: 12,
  tap_roll: 10,
  settle: 16,
};

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

export function haptic(kind: HapticKind): void {
  if (!isSoundEnabled()) return;
  if (prefersReducedMotion()) return;
  if (typeof navigator === "undefined") return;
  const vibrate = navigator.vibrate?.bind(navigator);
  if (!vibrate) return;
  try {
    vibrate(PATTERNS[kind]);
  } catch {
    // Unsupported or blocked — ignore.
  }
}

/** First pulse duration (ms) — used by tests that assert 10–20ms cues. */
export function hapticPattern(kind: HapticKind): number {
  const p = PATTERNS[kind];
  return Array.isArray(p) ? p[0]! : p;
}

/** Documented outcome for tests / PR notes. */
export const IOS_SWITCH_HAPTIC_USED = false;
