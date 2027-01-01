"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import {
  normalizePick,
  type ClientMessage,
  type Player,
  type PublicRoomState,
} from "@/shared/types";
import { RULES } from "@/shared/rules";
import { loadStash, saveStash } from "@/lib/party";
import { cueYourTurn, resetYourTurnCue } from "@/lib/your-turn";
import { draftStatusLine } from "@/lib/draft-status";
import { draftEntryGuardActive } from "@/lib/draft-turn-guard";
import { triggerGameCue } from "@/lib/game-cues";
import { DraftBoard } from "@/components/DraftBoard";

export function DraftPanel({
  state,
  you,
  youId,
  send,
}: {
  state: PublicRoomState;
  you: Player;
  youId: string;
  send: (m: ClientMessage) => void;
}) {
  const [selection, setSelection] = useState("");
  const [queue, setQueue] = useState<string[]>([]);
  const [saveFailed, setSaveFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const pending = useRef<{ text: string; turn: number } | null>(null);
  /** Seeded from first snapshot so reconnect does not replay pick fills. */
  const picksPrimed = useRef(false);
  const seenPickIds = useRef<Set<string>>(new Set());
  const topicId = state.selectedTopic?.id ?? "none";
  const seat = state.draftOrder[state.draftCursor];
  const turnId = state.seatOrder[seat];
  const turnPlayer = state.players.find((p) => p.id === turnId);
  const myTurn = turnId === youId && you.role === "player";
  const entryGuarded =
    myTurn &&
    draftEntryGuardActive(state.draftTurnStartedAt, now, RULES.draftTurnEntryGuardMs);
  const selectedTaken = state.takenNormalized.includes(normalizePick(selection));
  // Find absolute index of our next turn after the current cursor.
  const nextTurnIndex = state.draftOrder.findIndex(
    (s, index) => index > state.draftCursor && state.seatOrder[s] === youId,
  );
  // Distance from current cursor to our next turn (negative = no more turns).
  const turnsAway = nextTurnIndex >= 0 ? nextTurnIndex - state.draftCursor : -1;

  useEffect(() => {
    const timer = setTimeout(
      () => setQueue(loadStash(state.code, youId, topicId)),
      0,
    );
    return () => clearTimeout(timer);
  }, [state.code, youId, topicId]);

  useEffect(() => {
    const submitted = pending.current;
    if (
      !submitted ||
      !state.picks.some(
        (pick) =>
          pick.playerId === youId &&
          pick.turnIndex === submitted.turn &&
          normalizePick(pick.text) === normalizePick(submitted.text),
      )
    )
      return;
    pending.current = null;
    const timer = setTimeout(() => {
      setSelection("");
      setBusy(false);
      setQueue((prev) => {
        const next = prev.filter(
          (item) => normalizePick(item) !== normalizePick(submitted.text),
        );
        try {
          saveStash(state.code, youId, topicId, next);
        } catch {
          /* ignore */
        }
        return next;
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [state.picks, youId, state.code, topicId]);

  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => setBusy(false), 1200);
    return () => clearTimeout(timer);
  }, [busy]);

  useEffect(() => {
    if (!myTurn) return;
    // Forget on pause so Resume can re-cue the same cursor. Do not key on
    // phaseRevision — Party Mode / other settings bumps would re-buzz.
    if (state.pickPaused) {
      resetYourTurnCue();
      return;
    }
    cueYourTurn(`draft:${state.code}:${state.draftCursor}`);
  }, [myTurn, state.pickPaused, state.code, state.draftCursor]);

  // Soft tick when someone else's pick fills (or the quiet last-pick complete).
  // Skip the initial reconnect snapshot so historical picks stay silent.
  useEffect(() => {
    const pickKey = (p: { turnIndex: number; playerId: string; text: string }) =>
      `${p.turnIndex}:${p.playerId}:${p.text}`;
    if (!picksPrimed.current) {
      seenPickIds.current = new Set(state.picks.map(pickKey));
      picksPrimed.current = true;
      return;
    }
    const boardFull =
      state.picks.length >=
      state.seatOrder.length * RULES.picksPerPlayer;
    for (const pick of state.picks) {
      const key = pickKey(pick);
      if (seenPickIds.current.has(key)) continue;
      seenPickIds.current.add(key);
      const quietHold =
        boardFull ||
        (state.phase === "REVIEW" && RULES.reviewSeconds <= 0);
      triggerGameCue({
        type: "pick_fill",
        ownPick: pick.playerId === youId,
        lastPickHold: quietHold,
      });
    }
  }, [state.picks, state.phase, state.seatOrder.length, youId]);

  // Tick while the server-stamped entry guard is open so the button unlocks
  // without waiting for the next room broadcast.
  useEffect(() => {
    if (!myTurn || state.draftTurnStartedAt == null) return;
    const endsAt = state.draftTurnStartedAt + RULES.draftTurnEntryGuardMs;
    const tick = () => {
      const t = Date.now();
      setNow(t);
      return t >= endsAt;
    };
    if (tick()) return;
    const id = window.setInterval(() => {
      if (tick()) window.clearInterval(id);
    }, 50);
    return () => window.clearInterval(id);
  }, [myTurn, state.draftTurnStartedAt, state.draftCursor]);

  function persist(next: string[]) {
    setQueue(next);
    try {
      saveStash(state.code, youId, topicId, next);
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }

  function addToQueue(text: string) {
    const clean = text.trim().slice(0, 48);
    if (
      !clean ||
      queue.length >= 40 ||
      queue.some((item) => normalizePick(item) === normalizePick(clean))
    )
      return;
    persist([...queue, clean]);
    setSelection("");
  }

  function lock(text = selection) {
    const clean = text.trim();
    if (
      !myTurn ||
      entryGuarded ||
      !clean ||
      state.takenNormalized.includes(normalizePick(clean)) ||
      state.pickPaused ||
      busy
    )
      return;
    pending.current = { text: clean, turn: state.draftCursor };
    setSelection(clean);
    setBusy(true);
    triggerGameCue({ type: "pick_lock" });
    send({ type: "lock_in", text: clean });
  }

  function applyStash(text: string) {
    if (state.takenNormalized.includes(normalizePick(text))) return;
    // During the entry guard, chips only fill the field — never lock.
    if (myTurn && !entryGuarded && !state.pickPaused && !busy) {
      lock(text);
      return;
    }
    setSelection(text);
  }

  function primaryAction() {
    // Turn flipped to us mid-tap: keep the stash they meant, not an entry.
    if (!myTurn || entryGuarded) {
      addToQueue(selection);
      return;
    }
    lock();
  }

  // Draft controls never take focus: the pick field (and keyboard) stays up,
  // so one tap is one click and nothing re-animates under the finger.
  function keepFieldFocus(e: MouseEvent) {
    e.preventDefault();
  }

  const canStash = Boolean(
    selection.trim() &&
      !selectedTaken &&
      queue.length < 40 &&
      !queue.some(
        (item) => normalizePick(item) === normalizePick(selection),
      ),
  );
  const canLock = Boolean(
    myTurn &&
      !entryGuarded &&
      selection.trim() &&
      !selectedTaken &&
      !state.pickPaused &&
      !busy,
  );
  // During the guard the button stays tappable for stash, but looks dimmed
  // so the brief block on Lock in does not feel like a dead control.
  const showAsLock = myTurn && !entryGuarded;
  const canPrimary = showAsLock ? canLock : canStash;
  const submitDimmed = myTurn && entryGuarded;

  // Quiet draft-complete hold: stay on the board (no banner / reveal).
  const quietHold =
    state.phase === "REVIEW" && RULES.reviewSeconds <= 0;

  const status = draftStatusLine({
    phase: state.phase,
    myTurn,
    turnName: turnPlayer?.name,
    turnsAway,
    pickPaused: state.pickPaused,
    correctionPickIndex: state.correctionPickIndex,
    correctionReason: state.correctionReason,
  });
  // Quiet your-turn: no blank status row (live cell is enough) — keeps
  // composer→board at one 12px gap for keyboard-stable upper-half layout.
  const turnLine = quietHold
    ? null
    : you.role === "player" && selectedTaken
      ? "Taken — try another."
      : status;

  return (
    <div className={`draft-panel${quietHold ? " draft-panel-hold" : ""}`}>
      {/*
        Composer first: the pick field sits right under the chrome, above
        where the iOS keyboard lands, so WebKit never pans the page to reveal
        it. Everything that grows (stash chips, Taken, board) renders below.
        During the quiet draft-complete hold the composer is hidden so the
        filled board stays fully visible for the server beat.
      */}
      {!quietHold && you.role === "player" && (
        <section className="draft-composer" aria-label="Draft pick">
          <div className="draft-composer-row">
            <label className="sr-only" htmlFor="selected-pick">
              Your draft pick
            </label>
            <input
              id="selected-pick"
              className="draft-pick-input"
              placeholder={
                showAsLock ? "Type your answer" : "Park a pick in your stash"
              }
              value={selection}
              maxLength={48}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="go"
              onChange={(e) => setSelection(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                e.preventDefault();
                primaryAction();
              }}
            />
            <button
              type="button"
              className={[
                showAsLock
                  ? "btn-primary btn-your-turn draft-pick-submit"
                  : "btn-secondary draft-pick-submit",
                // Others wait on this lock-in — breathe while coral & ready.
                showAsLock && canLock ? "btn-waiting-pulse" : "",
                submitDimmed ? "draft-pick-submit-guard" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              aria-disabled={!canPrimary || undefined}
              aria-label={
                submitDimmed
                  ? "Stash it — lock in opens in a moment"
                  : undefined
              }
              onMouseDown={keepFieldFocus}
              onClick={() => {
                if (canPrimary) primaryAction();
              }}
            >
              <span>
                {showAsLock
                  ? busy
                    ? "Locking…"
                    : "Lock in"
                  : "Stash it"}
              </span>
            </button>
          </div>

          {queue.length > 0 ? (
            <div className="draft-stash">
              <p className="draft-stash-meta">
                {`Your stash · ${queue.length}${showAsLock ? " · tap to lock" : ""}`}
                {saveFailed ? " · won’t survive a reload" : ""}
              </p>
              <ul className="draft-stash-list">
                {queue.map((text) => {
                  const taken = state.takenNormalized.includes(
                    normalizePick(text),
                  );
                  const canLockChip =
                    showAsLock && !taken && !state.pickPaused && !busy;
                  const selected = selection.trim() === text;
                  return (
                    <li key={text} className="draft-stash-item">
                      <button
                        type="button"
                        className={[
                          "stash-chip",
                          taken
                            ? "stash-chip-taken"
                            : canLockChip
                              ? "stash-chip-ready"
                              : selected
                                ? "stash-chip-selected"
                                : "stash-chip-idle",
                        ].join(" ")}
                        aria-disabled={taken || undefined}
                        aria-label={
                          canLockChip
                            ? `Lock in ${text}`
                            : taken
                              ? `${text} already taken`
                              : `Use ${text}`
                        }
                        onMouseDown={keepFieldFocus}
                        onClick={() => applyStash(text)}
                      >
                        {text}
                      </button>
                      <button
                        type="button"
                        className="draft-stash-remove"
                        aria-label={`Remove ${text}`}
                        onMouseDown={keepFieldFocus}
                        onClick={() =>
                          persist(queue.filter((item) => item !== text))
                        }
                      >
                        ×
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </section>
      )}

      {/* Turn copy / taken warn — omit when quiet so composer→board stays ~12px. */}
      {turnLine ? (
        <p
          className={[
            "draft-turn-line",
            myTurn ? "draft-turn-line-active" : "",
            you.role === "player" && selectedTaken
              ? "draft-turn-line-warn"
              : "",
          ]
            .filter(Boolean)
            .join(" ")}
          role="status"
          aria-live="polite"
        >
          {turnLine}
        </p>
      ) : null}

      <DraftBoard
        state={state}
        youId={youId}
        isHost={you.isHost}
        send={send}
        highlightLastPick={quietHold}
      />
      {quietHold && you.isHost ? (
        <div className="phase-sticky-cta draft-hold-cta">
          <button
            type="button"
            className="btn-primary btn-your-turn btn-waiting-pulse w-full"
            onClick={() => send({ type: "skip_review" })}
          >
            <span>Start voting</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
