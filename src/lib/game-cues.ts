/**
 * Pure trigger logic for Beans sound + haptic moments.
 * UI calls decideCue → applyCue; tests assert decisions without WebAudio.
 */

import { isCueFresh, shouldPlayRollCue } from "@/lib/cue-freshness";
import type { FeedbackKind } from "@/lib/feedback";
import { isSoundEnabled } from "@/lib/sound-prefs";
import { playSfx, primeAudioSync, type SfxKind } from "@/lib/sfx";
import { haptic, type HapticKind } from "@/lib/haptics";

export type GameCueEvent =
  | {
      type: "roll_tumble";
      local: boolean;
      rollId: string;
      animStartedAt: number;
      animSettleAt?: number;
      revealed?: boolean;
    }
  | {
      type: "roll_settle";
      local: boolean;
      rollId: string;
      animStartedAt: number;
      animSettleAt?: number;
      revealed?: boolean;
      busted: boolean;
      /** Doubles or high total (10–12). */
      special: boolean;
    }
  | { type: "pick_lock" }
  | {
      type: "pick_fill";
      /** True when the filled cell belongs to this client. */
      ownPick: boolean;
      /** Quiet REVIEW last-pick hold. */
      lastPickHold: boolean;
    }
  | { type: "vote_submit" }
  | { type: "win"; isWinner: boolean }
  | { type: "roll_miss_tick" };

export type CueDecision = {
  sfx: SfxKind | null;
  haptic: HapticKind | null;
  /** Soft / remote — quieter gain path in playSfx. */
  soft: boolean;
};

export function isSpecialDiceResult(opts: {
  busted?: boolean;
  isDoubles?: boolean;
  total?: number | null;
}): boolean {
  if (opts.busted) return false; // bust has its own cue
  if (opts.isDoubles) return true;
  if (opts.total != null && opts.total >= 10) return true;
  return false;
}

/**
 * Decide which cue to fire. Returns null when the event should stay silent
 * (stale reconnect snapshot, own non-hold fill already confirmed, etc.).
 */
export function decideCue(
  event: GameCueEvent,
  opts?: { now?: number; soundEnabled?: boolean },
): CueDecision | null {
  const soundOn = opts?.soundEnabled ?? true;
  // Decisions are independent of the live pref so tests stay pure; applyCue
  // still no-ops when sound is off.
  void soundOn;
  const now = opts?.now ?? Date.now();

  switch (event.type) {
    case "roll_tumble": {
      if (
        !shouldPlayRollCue({
          rollId: event.rollId,
          animStartedAt: event.animStartedAt,
          animSettleAt: event.animSettleAt,
          revealed: event.revealed,
          now,
        })
      ) {
        return null;
      }
      // Continuous rattle only for the local roller — spectators stay quiet
      // until settle (so a full table doesn't become a maraca room).
      if (!event.local) return null;
      return { sfx: "dice_tick", haptic: null, soft: false };
    }
    case "roll_settle": {
      if (
        !shouldPlayRollCue({
          rollId: event.rollId,
          animStartedAt: event.animStartedAt,
          animSettleAt: event.animSettleAt,
          revealed: true,
          now,
        })
      ) {
        return null;
      }
      if (event.busted) {
        return {
          sfx: "bust",
          haptic: event.local ? "bust" : null,
          soft: !event.local,
        };
      }
      if (event.special) {
        return {
          sfx: "dice_settle_rich",
          haptic: event.local ? "dice_settle" : null,
          soft: !event.local,
        };
      }
      return {
        sfx: "dice_settle",
        haptic: event.local ? "dice_settle" : null,
        soft: !event.local,
      };
    }
    case "pick_lock":
      return { sfx: "pick_lock", haptic: "confirm", soft: false };
    case "pick_fill": {
      // Own lock already got pick_lock; only soft-tick remote fills + the
      // quiet last-pick hold (same soft tick, never a louder fanfare).
      if (event.ownPick && !event.lastPickHold) return null;
      return { sfx: "pick_remote", haptic: null, soft: true };
    }
    case "vote_submit":
      return { sfx: "vote_confirm", haptic: "confirm", soft: false };
    case "win":
      return event.isWinner
        ? { sfx: "winner", haptic: "winner", soft: false }
        : { sfx: "winner_soft", haptic: "winner", soft: true };
    case "roll_miss_tick":
      return { sfx: "roll_warn", haptic: null, soft: false };
    default:
      return null;
  }
}

/** Apply a decision through shared SFX + haptic (fail-soft). */
export function applyCue(decision: CueDecision | null): void {
  if (!decision) return;
  if (!isSoundEnabled()) return;
  // Best-effort sync prime — critical when called from a tap handler (iOS).
  primeAudioSync();
  if (decision.sfx) {
    playSfx(decision.sfx, { soft: decision.soft });
  }
  if (decision.haptic) {
    haptic(decision.haptic);
  }
}

/** Convenience: decide + apply in one call. */
export function triggerGameCue(
  event: GameCueEvent,
  opts?: { now?: number },
): CueDecision | null {
  const decision = decideCue(event, {
    now: opts?.now,
    soundEnabled: isSoundEnabled(),
  });
  applyCue(decision);
  return decision;
}

/** Map FeedbackKind leftovers used outside game-cues. */
export function feedbackKindFromDecision(
  decision: CueDecision,
): FeedbackKind | null {
  if (!decision.sfx) return null;
  switch (decision.sfx) {
    case "dice_tick":
      return "dice_tick";
    case "dice_settle":
    case "dice_settle_rich":
      return "dice_settle";
    case "bust":
      return "bust";
    case "winner":
    case "winner_soft":
      return "winner";
    default:
      return null;
  }
}

/** Exported for reconnect tests — same age gate as roll cues. */
export function isHistoricalRoll(
  animStartedAt: number,
  now = Date.now(),
): boolean {
  return !isCueFresh(animStartedAt, now);
}
