/**
 * Combined sound + haptic cue for game moments.
 * Both respect the Sounds & haptics toggle (on by default).
 * Debounce lives in sfx; haptic uses the same kind keys so callers stay one-liners.
 */

import { haptic, type HapticKind } from "@/lib/haptics";
import { isSoundEnabled } from "@/lib/sound-prefs";
import {
  armGestureUnlock,
  playSfx,
  primeAudioSync,
  type SfxKind,
} from "@/lib/sfx";

export type FeedbackKind =
  | "your_turn"
  | "dice_tick"
  | "dice_settle"
  | "beans_land"
  | "bust"
  | "bank"
  | "winner"
  | "confirm"
  | "pick_lock"
  | "vote_confirm";

const HAPTIC_MAP: Record<FeedbackKind, HapticKind> = {
  your_turn: "your_turn",
  dice_tick: "dice_tick",
  dice_settle: "dice_settle",
  beans_land: "beans_land",
  bust: "bust",
  bank: "bank",
  winner: "winner",
  confirm: "confirm",
  pick_lock: "confirm",
  vote_confirm: "confirm",
};

const SFX_MAP: Record<FeedbackKind, SfxKind> = {
  your_turn: "your_turn",
  dice_tick: "dice_tick",
  dice_settle: "dice_settle",
  beans_land: "beans_land",
  bust: "bust",
  bank: "bank",
  winner: "winner",
  confirm: "confirm",
  pick_lock: "pick_lock",
  vote_confirm: "vote_confirm",
};

/**
 * Fire sound + short vibrate when Sounds & haptics is on. Fail-soft.
 * When called from a tap handler, primes AudioContext in-gesture (iOS).
 */
export function feedback(kind: FeedbackKind): void {
  if (!isSoundEnabled()) {
    armGestureUnlock();
    return;
  }
  // Sync prime — no-ops harmlessly if already unlocked; critical on first tap.
  primeAudioSync();
  playSfx(SFX_MAP[kind]);
  haptic(HAPTIC_MAP[kind]);
}
