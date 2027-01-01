"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { PublicDiceBroadcast } from "@/shared/types";
import {
  diceHardLandAt,
  resolveDicePresentPhase,
} from "@/shared/engine/dice-present";
import {
  DIE_PIP_CLASS,
  diePaintModel,
  resolveTrayPaint,
  scramblePaintPair,
  type DieFace,
} from "@/shared/engine/die-face";
import { SCRAMBLE_TICK_MS } from "@/shared/engine/dice-scramble";
import { feedback } from "@/lib/feedback";
import {
  isSpecialDiceResult,
  triggerGameCue,
} from "@/lib/game-cues";
import { shouldPlayRollCue } from "@/lib/cue-freshness";

/**
 * Flat 2D pip die — one validated face (1–6) or blank.
 *
 * Pips are derived purely from `normalizeDieFace(face)` each render.
 * React replaces the circle children — never appends / never stacks.
 */
function PipDie({
  face,
  index,
  tumbling,
  scrambling,
  settled,
  settlePunch,
}: {
  face: DieFace | null;
  index: 0 | 1;
  tumbling: boolean;
  scrambling: boolean;
  settled: boolean;
  settlePunch: boolean;
}) {
  const paint = diePaintModel(face);
  const className = [
    "bean-pip-die",
    `bean-pip-die-${index}`,
    tumbling ? "bean-pip-die-tumbling" : "",
    settlePunch ? "bean-pip-die-settle" : "",
    settled ? "bean-pip-die-known" : "",
    scrambling ? "bean-pip-die-scrambling" : "",
    paint.face == null ? "bean-pip-die-blank" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={className}
      data-die-index={index}
      data-face={paint.face ?? ""}
      data-pip-count={paint.pipCount}
      data-tumbling={tumbling ? "1" : "0"}
      data-settled={settled ? "1" : "0"}
      data-scrambling={scrambling ? "1" : "0"}
      aria-hidden="true"
    >
      <svg viewBox="0 0 80 80" className="bean-pip-die-svg">
        <rect
          x="4"
          y="4"
          width="72"
          height="72"
          rx="16"
          className="bean-pip-die-body"
        />
        <rect
          x="7"
          y="7"
          width="66"
          height="66"
          rx="13"
          className="bean-pip-die-face"
        />
        {/* Replace-only: map from one validated face. Keys force full remount on face change. */}
        {paint.pipSlots.map((pip) => {
          const col = pip % 3;
          const row = Math.floor(pip / 3);
          return (
            <circle
              key={`${paint.face}-${pip}`}
              className={DIE_PIP_CLASS}
              cx={18 + col * 22}
              cy={18 + row * 22}
              r="8.4"
              data-pip-slot={pip}
            />
          );
        })}
      </svg>
    </div>
  );
}

/**
 * Beautiful 2D dice tray with scramble anticipation.
 *
 * Presentation contract (hard invariant):
 * - Settled faces only from server authoritative d1/d2 for the current rollId.
 * - Scramble faces go through the same 1–6 validated renderer (no DOM pip stack).
 * - Pip count always equals the face value (1–6) or 0 when blank.
 * - Hard cut scramble → auth (no coast, no morph, no late jump).
 */
export function DiceScene({
  broadcast,
  reducedMotion,
  canRoll,
  onRoll,
  busted,
  firstRollHint = false,
  localRoller = false,
}: {
  broadcast: PublicDiceBroadcast | null;
  reducedMotion: boolean;
  canRoll: boolean;
  onRoll: () => void;
  busted?: boolean;
  /** TAP chip on the first personal roll only. */
  firstRollHint?: boolean;
  /** True when this client is the current roller — full rattle; others get soft settle only. */
  localRoller?: boolean;
}) {
  const sounded = useRef<string | null>(null);
  const rollStarted = useRef<string | null>(null);
  const lastTick = useRef(0);
  const settleRollId = useRef<string | null>(null);
  const [punch, setPunch] = useState(false);
  const [hardSnap, setHardSnap] = useState(false);
  const [scramble, setScramble] = useState<{ d1: DieFace; d2: DieFace } | null>(
    null,
  );

  const phase = useMemo(
    () => resolveDicePresentPhase(broadcast),
    [broadcast],
  );
  const rolling = phase.kind === "tumbling";
  const revealed = phase.kind === "settled";

  // Never wait on animationend — hidden tabs and prefers-reduced-motion skip
  // it. Faces land the frame they arrive; past the hard deadline we freeze
  // the scramble so the tray cannot tumble forever.
  useEffect(() => {
    if (!rolling || !broadcast) {
      setHardSnap(false);
      return;
    }
    const delay = Math.max(0, diceHardLandAt(broadcast) - Date.now());
    const id = window.setTimeout(() => setHardSnap(true), delay);
    return () => window.clearTimeout(id);
  }, [rolling, broadcast]);
  const rollId = phase.kind === "idle" ? null : phase.rollId;
  const scrambleSeed = phase.kind === "tumbling" ? phase.seed : 0;

  // Scramble via React state + validated faces — never imperative SVG appends.
  // When not tumbling, tray ignores scramble (no sync setState clear → no cascade).
  useEffect(() => {
    if (!rolling || reducedMotion || hardSnap) return;
    const started = performance.now();
    const tick = () => {
      const n = Math.max(
        1,
        Math.floor((performance.now() - started) / SCRAMBLE_TICK_MS),
      );
      setScramble(scramblePaintPair(scrambleSeed, n));
    };
    tick();
    const id = window.setInterval(tick, SCRAMBLE_TICK_MS);
    return () => window.clearInterval(id);
  }, [rolling, rollId, reducedMotion, scrambleSeed, hardSnap]);

  const tray = resolveTrayPaint(
    phase,
    rolling && !reducedMotion ? scramble : null,
  );
  const authD1 = tray.authD1;
  const authD2 = tray.authD2;
  const total = tray.total;
  const paintD1 = tray.paintD1;
  const paintD2 = tray.paintD2;

  // Settle punch once per rollId — ≤240ms. Haptics ride with settle SFX below.
  useEffect(() => {
    if (!revealed || !rollId || authD1 == null || authD2 == null) return;
    if (settleRollId.current === rollId) return;
    settleRollId.current = rollId;
    if (reducedMotion) return;

    const kick = window.setTimeout(() => {
      setPunch(true);
    }, 0);
    const clearPunch = window.setTimeout(() => setPunch(false), 240);
    return () => {
      window.clearTimeout(kick);
      window.clearTimeout(clearPunch);
    };
  }, [revealed, rollId, authD1, authD2, reducedMotion]);

  // Tumble SFX — local roller only; skip historical reconnect snapshots.
  useEffect(() => {
    if (phase.kind !== "tumbling" || !rollId || reducedMotion) return;
    if (!broadcast) return;
    if (
      !shouldPlayRollCue({
        rollId,
        animStartedAt: broadcast.animStartedAt,
        animSettleAt: broadcast.animSettleAt,
        revealed: broadcast.revealed,
      })
    ) {
      rollStarted.current = rollId;
      return;
    }
    if (!localRoller) {
      rollStarted.current = rollId;
      return;
    }

    if (rollStarted.current !== rollId) {
      rollStarted.current = rollId;
      // playSfx already lazy-creates AudioContext; avoid a redundant
      // ensureAudio() promise on every new rollId when audio is warm.
      triggerGameCue({
        type: "roll_tumble",
        local: true,
        rollId,
        animStartedAt: broadcast.animStartedAt,
        animSettleAt: broadcast.animSettleAt,
        revealed: false,
      });
    }

    const id = window.setInterval(() => {
      const now = Date.now();
      if (now - lastTick.current > 150) {
        lastTick.current = now;
        triggerGameCue({
          type: "roll_tumble",
          local: true,
          rollId,
          animStartedAt: broadcast.animStartedAt,
          animSettleAt: broadcast.animSettleAt,
          revealed: false,
        });
      }
    }, 150);
    return () => window.clearInterval(id);
  }, [phase.kind, rollId, reducedMotion, localRoller, broadcast]);

  useEffect(() => {
    if (!revealed || !rollId || sounded.current === rollId) return;
    if (authD1 == null || authD2 == null) return;
    if (!broadcast) return;
    sounded.current = rollId;
    const special = isSpecialDiceResult({
      busted: Boolean(busted),
      isDoubles: authD1 === authD2,
      total: authD1 + authD2,
    });
    triggerGameCue({
      type: "roll_settle",
      local: localRoller,
      rollId,
      animStartedAt: broadcast.animStartedAt,
      animSettleAt: broadcast.animSettleAt,
      revealed: true,
      busted: Boolean(busted),
      special,
    });
  }, [
    revealed,
    rollId,
    authD1,
    authD2,
    busted,
    localRoller,
    broadcast,
  ]);

  function handleRoll() {
    if (!canRoll) return;
    feedback("dice_tick");
    onRoll();
  }

  const label = rolling
    ? "Dice rolling; result pending"
    : canRoll
      ? "TAP TO ROLL"
      : revealed && total != null
        ? `Dice show ${authD1} and ${authD2}, total ${total}`
        : "Two dice ready";

  // One green tray for everyone; coral edge + waiting pulse when others wait on your roll.
  const trayClass = [
    "bean-dice-tray",
    canRoll ? "bean-dice-tray-armed" : "",
    canRoll ? "btn-waiting-pulse" : "",
    rolling ? "bean-dice-tray-rolling" : "",
    punch ? "bean-dice-tray-punch" : "",
    busted && revealed ? "bean-dice-tray-bust" : "",
  ]
    .filter(Boolean)
    .join(" ")
    .trim();

  return (
    <div className="relative">
      <button
        type="button"
        className={trayClass}
        disabled={!canRoll}
        onClick={() => void handleRoll()}
        aria-label={label}
        aria-disabled={!canRoll}
        data-dice-phase={phase.kind}
        data-dice-d1={authD1 ?? ""}
        data-dice-d2={authD2 ?? ""}
        data-dice-total={total ?? ""}
        data-dice-scrambling={tray.scrambling ? "1" : "0"}
        data-dice-roll-id={tray.rollId ?? ""}
      >
        <div
          className={`bean-dice-pair${punch && revealed ? " bean-dice-pair-settle" : ""}`}
          role="img"
          aria-hidden="true"
        >
          <PipDie
            face={paintD1}
            index={0}
            tumbling={rolling && !reducedMotion && !hardSnap}
            scrambling={tray.scrambling && !hardSnap}
            settled={revealed || (hardSnap && paintD1 != null)}
            settlePunch={false}
          />
          <PipDie
            face={paintD2}
            index={1}
            tumbling={rolling && !reducedMotion && !hardSnap}
            scrambling={tray.scrambling && !hardSnap}
            settled={revealed || (hardSnap && paintD2 != null)}
            settlePunch={false}
          />
        </div>
        {canRoll && firstRollHint && (
          <span
            className="bean-dice-hint bean-dice-hint-first"
            aria-hidden="true"
          >
            Tap to roll
          </span>
        )}
      </button>
      {revealed && total != null ? (
        <p
          className="bean-dice-landed-total"
          data-dice-landed-total={total}
          data-dice-sum={total}
        >
          {total}
        </p>
      ) : (
        <p
          className="bean-dice-landed-total bean-dice-landed-total-empty"
          aria-hidden="true"
        >
          {"\u00a0"}
        </p>
      )}
    </div>
  );
}
