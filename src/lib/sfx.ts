/**
 * Tiny warm WebAudio SFX — lazy-init only when Sounds & haptics is enabled.
 *
 * iOS Safari / installed PWA requirements:
 * - Create + resume AudioContext inside a user gesture (sync path).
 * - Play a silent buffer + silent <audio> in that same gesture so the
 *   media session opens (works with the hardware silent switch).
 * - Prefer navigator.audioSession.type = "playback" when available (iOS 17+).
 * - Resume again on visibilitychange / pageshow and after "interrupted".
 * Never plays when the document is hidden. Never throws into gameplay.
 */

import { isSoundEnabled } from "@/lib/sound-prefs";

export type SfxKind =
  | "your_turn"
  | "dice_tick"
  | "dice_settle"
  | "dice_settle_rich"
  | "beans_land"
  | "bust"
  | "bank"
  | "winner"
  | "winner_soft"
  | "confirm"
  | "pick_lock"
  | "pick_remote"
  | "vote_confirm"
  | "roll_warn";

/** Per-kind debounce so identical events never stack (ticks/settles/etc.). */
const KIND_DEBOUNCE_MS: Record<SfxKind, number> = {
  your_turn: 400,
  dice_tick: 120,
  dice_settle: 200,
  dice_settle_rich: 220,
  beans_land: 200,
  bust: 250,
  bank: 300,
  winner: 1200,
  winner_soft: 1200,
  confirm: 200,
  pick_lock: 180,
  pick_remote: 140,
  vote_confirm: 180,
  roll_warn: 450,
};

/** Soft (remote) cues play at this fraction of the authored gain. */
const SOFT_GAIN = 0.45;

/** Minimal silent WAV — opens the iOS media channel from a gesture. */
const SILENT_WAV =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=";

let ctx: AudioContext | null = null;
let gestureBound = false;
let lifecycleBound = false;
/** True after a successful in-gesture prime (required on iOS). */
let unlocked = false;
let silentEl: HTMLAudioElement | null = null;
const lastKindAt: Partial<Record<SfxKind, number>> = {};

type AudioSessionNavigator = Navigator & {
  audioSession?: { type: string };
};

function hidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function debounceOk(kind: SfxKind): boolean {
  const prev = lastKindAt[kind];
  // Important: unset must not fall back to 0 — performance.now() is often
  // < debounce window right after load, which would block the first cue.
  if (prev == null) return true;
  return nowMs() - prev >= KIND_DEBOUNCE_MS[kind];
}

function markDebounce(kind: SfxKind): void {
  lastKindAt[kind] = nowMs();
}

function audioCtor(): (typeof AudioContext) | null {
  if (typeof window === "undefined") return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext ||
    null
  );
}

/** Prefer playback session so cues aren't killed by the iOS silent switch. */
function preferPlaybackSession(): void {
  if (typeof navigator === "undefined") return;
  try {
    const session = (navigator as AudioSessionNavigator).audioSession;
    if (session && typeof session === "object") {
      session.type = "playback";
    }
  } catch {
    /* unsupported */
  }
}

function ensureSilentElement(): HTMLAudioElement | null {
  if (typeof document === "undefined") return null;
  if (silentEl) return silentEl;
  try {
    const el = document.createElement("audio");
    el.setAttribute("playsinline", "true");
    el.setAttribute("preload", "auto");
    el.src = SILENT_WAV;
    el.volume = 0.01;
    el.style.display = "none";
    document.documentElement.appendChild(el);
    silentEl = el;
    return el;
  } catch {
    return null;
  }
}

/** Play near-silent HTML audio — must run inside a user gesture on iOS. */
function playSilentHtmlAudio(): void {
  const el = ensureSilentElement();
  if (!el) return;
  try {
    el.currentTime = 0;
    const p = el.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        /* autoplay blocked — ignore */
      });
    }
  } catch {
    /* ignore */
  }
}

/** One-sample silent buffer — sync WebAudio unlock inside the gesture. */
function playSilentBuffer(audio: AudioContext): void {
  try {
    const buffer = audio.createBuffer(1, 1, audio.sampleRate || 22050);
    const src = audio.createBufferSource();
    src.buffer = buffer;
    src.connect(audio.destination);
    src.start(0);
    src.onended = () => {
      try {
        src.disconnect();
      } catch {
        /* ignore */
      }
    };
  } catch {
    /* ignore */
  }
}

function bindLifecycle(): void {
  if (lifecycleBound || typeof document === "undefined") return;
  lifecycleBound = true;
  const resume = () => {
    if (!isSoundEnabled() || hidden()) return;
    resumeAudioSync();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") resume();
  });
  window.addEventListener("pageshow", resume);
}

function ctxState(): string {
  return ctx?.state ?? "";
}

function onContextStateChange(): void {
  if (!ctx) return;
  // iOS uses "interrupted" when backgrounded / call / Siri.
  const state = ctxState();
  if (state === "interrupted" || state === "suspended") {
    unlocked = false;
    // Listeners were dropped after the first unlock — re-arm so the next
    // tap can prime again after an interrupt (call / Siri / background).
    gestureBound = false;
    if (isSoundEnabled()) armGestureUnlock();
  }
  if (state === "running") {
    unlocked = true;
  }
}

/**
 * Synchronous prime — MUST be called from a user gesture on iOS.
 * Creates context, opens media channel, resumes, marks unlocked.
 */
export function primeAudioSync(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!isSoundEnabled()) return null;
  preferPlaybackSession();
  bindLifecycle();
  armGestureUnlock();
  try {
    const AC = audioCtor();
    if (!AC) return null;
    ctx ??= new AC();
    try {
      ctx.removeEventListener("statechange", onContextStateChange);
    } catch {
      /* ignore */
    }
    ctx.addEventListener("statechange", onContextStateChange);

    // Kick resume without awaiting — awaiting would leave the gesture stack.
    const state = ctxState();
    if (state === "suspended" || state === "interrupted") {
      void ctx.resume().then(() => {
        if (ctx?.state === "running") unlocked = true;
      });
    }

    playSilentHtmlAudio();
    playSilentBuffer(ctx);

    // Silent buffer + html audio ran in-gesture even if resume is still settling.
    unlocked = true;
    return ctx;
  } catch {
    return null;
  }
}

/** Best-effort resume after backgrounding (may no-op outside a gesture). */
export function resumeAudioSync(): AudioContext | null {
  if (!isSoundEnabled() || hidden()) return ctx;
  if (!ctx) return null;
  preferPlaybackSession();
  try {
    const state = ctxState();
    if (state === "suspended" || state === "interrupted") {
      void ctx.resume().then(() => {
        if (ctx?.state === "running") unlocked = true;
      });
    }
    if (ctxState() === "running") unlocked = true;
  } catch {
    /* ignore */
  }
  return ctx;
}

/**
 * Attach capture-phase gesture listeners so the next tap unlocks audio
 * (needed when Sounds & haptics was already on from a prior visit).
 */
export function armGestureUnlock(): void {
  if (typeof window === "undefined" || gestureBound) return;
  gestureBound = true;
  const types = ["pointerup", "touchend", "click"] as const;
  const unlock = () => {
    if (!isSoundEnabled()) return;
    primeAudioSync();
    // Drop capture listeners after the first successful unlock — they were
    // sticky for the whole session and fired on every tap.
    for (const type of types) {
      window.removeEventListener(type, unlock, { capture: true });
    }
  };
  // touchend/pointerup/click — iOS is picky about which event carries the gesture.
  for (const type of types) {
    window.addEventListener(type, unlock, { capture: true, passive: true });
  }
}

/** @deprecated alias — prefer armGestureUnlock / primeAudioSync */
export function unlockAudioOnGesture(): void {
  armGestureUnlock();
}

/**
 * Lazy AudioContext. Prefer primeAudioSync() from a user gesture on iOS.
 * Safe to call later for resume attempts.
 */
export async function ensureAudio(): Promise<AudioContext | null> {
  if (typeof window === "undefined") return null;
  if (!isSoundEnabled()) return null;
  armGestureUnlock();
  bindLifecycle();
  if (!ctx) {
    // Creating outside a gesture often stays suspended on iOS — still try.
    try {
      const AC = audioCtor();
      if (!AC) return null;
      preferPlaybackSession();
      ctx = new AC();
      ctx.addEventListener("statechange", onContextStateChange);
    } catch {
      return null;
    }
  }
  try {
    const state = ctxState();
    if (state === "suspended" || state === "interrupted") {
      await ctx.resume();
    }
    if (ctxState() === "running") unlocked = true;
    return ctx;
  } catch {
    return null;
  }
}

function tone(
  audio: AudioContext,
  opts: {
    type?: OscillatorType;
    freq: number;
    freqEnd?: number;
    start: number;
    dur: number;
    gain: number;
    gainEnd?: number;
    gainScale?: number;
  },
) {
  const scale = opts.gainScale ?? 1;
  const osc = audio.createOscillator();
  const g = audio.createGain();
  osc.type = opts.type ?? "triangle";
  osc.frequency.setValueAtTime(opts.freq, opts.start);
  if (opts.freqEnd != null) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(20, opts.freqEnd),
      opts.start + opts.dur,
    );
  }
  g.gain.setValueAtTime(opts.gain * scale, opts.start);
  g.gain.exponentialRampToValueAtTime(
    Math.max(0.0001, (opts.gainEnd ?? 0.0001) * scale),
    opts.start + opts.dur,
  );
  osc.connect(g);
  g.connect(audio.destination);
  osc.start(opts.start);
  osc.stop(opts.start + opts.dur + 0.02);
  osc.onended = () => {
    try {
      osc.disconnect();
      g.disconnect();
    } catch {
      /* ignore */
    }
  };
}

/**
 * Warm / soft / short cues (under ~400ms) except win chimes (~1s).
 * Cream/green/coral brand → soft triangle + sine, no harsh buzz except bust.
 */
function synthesize(
  audio: AudioContext,
  kind: SfxKind,
  gainScale = 1,
): void {
  const t = audio.currentTime;
  const g = (gain: number) => gain * gainScale;
  switch (kind) {
    case "confirm":
    case "vote_confirm":
      tone(audio, {
        type: "sine",
        freq: 640,
        start: t,
        dur: 0.06,
        gain: g(0.032),
      });
      tone(audio, {
        type: "triangle",
        freq: 860,
        start: t + 0.045,
        dur: 0.08,
        gain: g(0.022),
      });
      break;
    case "pick_lock":
      tone(audio, {
        type: "triangle",
        freq: 720,
        freqEnd: 540,
        start: t,
        dur: 0.05,
        gain: g(0.028),
      });
      tone(audio, {
        type: "sine",
        freq: 980,
        start: t + 0.03,
        dur: 0.06,
        gain: g(0.016),
      });
      break;
    case "pick_remote":
      tone(audio, {
        type: "sine",
        freq: 520,
        freqEnd: 400,
        start: t,
        dur: 0.045,
        gain: g(0.012),
      });
      break;
    case "your_turn":
      tone(audio, {
        type: "sine",
        freq: 440,
        freqEnd: 660,
        start: t,
        dur: 0.12,
        gain: g(0.028),
      });
      tone(audio, {
        type: "triangle",
        freq: 660,
        start: t + 0.06,
        dur: 0.1,
        gain: g(0.018),
      });
      break;
    case "dice_tick":
      // Soft wooden rattle tick — random-ish pitch within a warm band.
      tone(audio, {
        type: "triangle",
        freq: 480 + Math.random() * 140,
        freqEnd: 200,
        start: t,
        dur: 0.038,
        gain: g(0.01),
      });
      break;
    case "dice_settle":
      tone(audio, {
        type: "triangle",
        freq: 280,
        freqEnd: 110,
        start: t,
        dur: 0.1,
        gain: g(0.04),
      });
      tone(audio, {
        type: "sine",
        freq: 600,
        freqEnd: 380,
        start: t + 0.03,
        dur: 0.1,
        gain: g(0.02),
      });
      break;
    case "dice_settle_rich":
      // Slightly richer land for doubles / high totals — still under 400ms.
      tone(audio, {
        type: "triangle",
        freq: 260,
        freqEnd: 100,
        start: t,
        dur: 0.1,
        gain: g(0.042),
      });
      tone(audio, {
        type: "sine",
        freq: 520,
        start: t + 0.04,
        dur: 0.1,
        gain: g(0.024),
      });
      tone(audio, {
        type: "triangle",
        freq: 780,
        freqEnd: 620,
        start: t + 0.1,
        dur: 0.14,
        gain: g(0.018),
      });
      break;
    case "beans_land":
      tone(audio, {
        type: "sine",
        freq: 520,
        start: t,
        dur: 0.08,
        gain: g(0.03),
      });
      tone(audio, {
        type: "triangle",
        freq: 780,
        freqEnd: 640,
        start: t + 0.05,
        dur: 0.12,
        gain: g(0.022),
      });
      break;
    case "bust": {
      tone(audio, {
        type: "sine",
        freq: 110,
        freqEnd: 42,
        start: t,
        dur: 0.14,
        gain: g(0.09),
      });
      tone(audio, {
        type: "triangle",
        freq: 70,
        freqEnd: 36,
        start: t + 0.015,
        dur: 0.16,
        gain: g(0.055),
      });
      tone(audio, {
        type: "square",
        freq: 180,
        freqEnd: 95,
        start: t + 0.04,
        dur: 0.18,
        gain: g(0.028),
        gainEnd: 0.0001,
      });
      tone(audio, {
        type: "sawtooth",
        freq: 240,
        freqEnd: 140,
        start: t + 0.05,
        dur: 0.16,
        gain: g(0.016),
      });
      break;
    }
    case "bank":
      tone(audio, {
        type: "sine",
        freq: 500,
        start: t,
        dur: 0.09,
        gain: g(0.028),
      });
      tone(audio, {
        type: "sine",
        freq: 750,
        start: t + 0.07,
        dur: 0.12,
        gain: g(0.024),
      });
      break;
    case "winner": {
      // ~1s warm ascending chime — satisfying, not a fanfare.
      const notes = [
        { f: 523.25, at: 0, d: 0.18 },
        { f: 659.25, at: 0.16, d: 0.18 },
        { f: 783.99, at: 0.32, d: 0.2 },
        { f: 1046.5, at: 0.5, d: 0.42 },
      ];
      for (const n of notes) {
        tone(audio, {
          type: "sine",
          freq: n.f,
          start: t + n.at,
          dur: n.d,
          gain: g(0.028),
        });
        tone(audio, {
          type: "triangle",
          freq: n.f * 1.01,
          start: t + n.at + 0.01,
          dur: n.d * 0.9,
          gain: g(0.012),
        });
      }
      break;
    }
    case "winner_soft": {
      // Gentler ~0.85s for non-winners on finale.
      tone(audio, {
        type: "sine",
        freq: 392,
        start: t,
        dur: 0.2,
        gain: g(0.018),
      });
      tone(audio, {
        type: "sine",
        freq: 523.25,
        start: t + 0.18,
        dur: 0.24,
        gain: g(0.016),
      });
      tone(audio, {
        type: "triangle",
        freq: 659.25,
        start: t + 0.4,
        dur: 0.4,
        gain: g(0.014),
      });
      break;
    }
    case "roll_warn":
      // Soft urgent tick — fits the warm set (same family as pick_remote).
      tone(audio, {
        type: "sine",
        freq: 740,
        start: t,
        dur: 0.06,
        gain: g(0.034),
      });
      tone(audio, {
        type: "triangle",
        freq: 560,
        freqEnd: 440,
        start: t + 0.04,
        dur: 0.09,
        gain: g(0.022),
      });
      break;
  }
}

function playOnContext(
  audio: AudioContext,
  kind: SfxKind,
  soft = false,
): void {
  try {
    synthesize(audio, kind, soft ? SOFT_GAIN : 1);
  } catch {
    /* ignore */
  }
}

export type PlaySfxOpts = {
  /** Quieter for remote / other-player events. */
  soft?: boolean;
};

/**
 * Play a short SFX when Sounds & haptics is on, document visible, and debounce allows.
 * Fail-soft — never throws into gameplay.
 */
export function playSfx(kind: SfxKind, opts?: PlaySfxOpts): void {
  if (!isSoundEnabled() || hidden()) return;
  if (!debounceOk(kind)) return;
  const soft = Boolean(opts?.soft);

  // Fast path: already unlocked + running.
  if (ctx && unlocked && ctx.state === "running") {
    markDebounce(kind);
    playOnContext(ctx, kind, soft);
    return;
  }

  // Try sync resume / prime leftovers, then play if running.
  resumeAudioSync();
  if (ctx && ctx.state === "running") {
    unlocked = true;
    markDebounce(kind);
    playOnContext(ctx, kind, soft);
    return;
  }

  // Last resort async resume (works on desktop; iOS needs a later gesture).
  markDebounce(kind);
  void ensureAudio().then((audio) => {
    if (!audio || hidden() || !isSoundEnabled()) return;
    if (audio.state !== "running") return;
    unlocked = true;
    try {
      synthesize(audio, kind, soft ? SOFT_GAIN : 1);
    } catch {
      /* ignore */
    }
  });
}

/**
 * Call from the Sounds & haptics toggle click — persists on, primes iOS audio sync,
 * and plays an immediate confirmation chime in the same gesture.
 */
export function enableSoundFromUserGesture(): void {
  // Caller should persist prefs; this primes + confirms.
  preferPlaybackSession();
  const audio = primeAudioSync();
  if (!audio) return;
  // Prefer confirm even if a prior cue just fired — this is an explicit tap.
  lastKindAt.confirm = undefined;
  if (debounceOk("confirm")) markDebounce("confirm");
  playOnContext(audio, "confirm");
  void audio.resume().then(() => {
    unlocked = true;
  });
}

/** Test / diagnostics */
export function isAudioUnlocked(): boolean {
  return unlocked;
}

export function resetSfxState(): void {
  for (const k of Object.keys(lastKindAt) as SfxKind[]) {
    delete lastKindAt[k];
  }
  if (ctx) {
    try {
      ctx.removeEventListener("statechange", onContextStateChange);
    } catch {
      /* ignore */
    }
  }
  ctx = null;
  gestureBound = false;
  lifecycleBound = false;
  unlocked = false;
  if (silentEl?.parentNode) {
    try {
      silentEl.parentNode.removeChild(silentEl);
    } catch {
      /* ignore */
    }
  }
  silentEl = null;
}

export function sfxDebounceMs(kind: SfxKind): number {
  return KIND_DEBOUNCE_MS[kind];
}
