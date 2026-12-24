/**
 * Escalating cue when the roller is about to miss (idle-bank timeout).
 * Web Audio warning ticks + optional SpeechSynthesis "Your roll".
 * Respects Sound setting; cancels speech on cleanup.
 */

import { isSoundEnabled } from "@/lib/sound-prefs";
import { playSfx } from "@/lib/sfx";

const URGENT_SECONDS = 5;
let lastSpokenKey = "";
let lastTickSecond = -1;
let spokenUtterance: SpeechSynthesisUtterance | null = null;

export function rollMissUrgentAt(): number {
  return URGENT_SECONDS;
}

export function isRollMissUrgent(secondsLeft: number): boolean {
  return secondsLeft > 0 && secondsLeft <= URGENT_SECONDS;
}

/** Cancel any in-flight "Your roll" utterance. */
export function cancelRollMissSpeech(): void {
  if (typeof window === "undefined") return;
  try {
    if (spokenUtterance && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  } catch {
    /* ignore */
  }
  spokenUtterance = null;
}

function speakYourRoll(turnKey: string): void {
  if (typeof window === "undefined") return;
  if (!isSoundEnabled()) return;
  if (!window.speechSynthesis) return;
  if (lastSpokenKey === turnKey) return;
  lastSpokenKey = turnKey;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance("Your roll");
    u.rate = 1.05;
    u.pitch = 1;
    u.volume = 0.9;
    u.lang = "en-US";
    spokenUtterance = u;
    u.onend = () => {
      if (spokenUtterance === u) spokenUtterance = null;
    };
    window.speechSynthesis.speak(u);
  } catch {
    spokenUtterance = null;
  }
}

/**
 * Fire once per whole second in the urgent window: warning tick + voice
 * on the first urgent second for this turn key.
 */
export function cueRollMissWarning(opts: {
  secondsLeft: number;
  turnKey: string;
  enabled: boolean;
}): void {
  if (!opts.enabled || !isSoundEnabled()) return;
  if (!isRollMissUrgent(opts.secondsLeft)) {
    lastTickSecond = -1;
    return;
  }
  if (lastTickSecond === opts.secondsLeft) return;
  lastTickSecond = opts.secondsLeft;
  playSfx("roll_warn");
  if (opts.secondsLeft === URGENT_SECONDS) {
    speakYourRoll(opts.turnKey);
  }
}

/** Test helper. */
export function resetRollMissCue(): void {
  cancelRollMissSpeech();
  lastSpokenKey = "";
  lastTickSecond = -1;
}
