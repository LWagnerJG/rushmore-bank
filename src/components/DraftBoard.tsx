"use client";

import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import type { ClientMessage, PublicRoomState } from "@/shared/types";
import { RULES } from "@/shared/rules";
import { currentUpPlayerId } from "@/shared/engine/up-seat";
import {
  draftBoardSeats,
  turnIndexForSeatPick,
} from "@/shared/engine/snake";
import { readAdminUnlocked } from "@/lib/admin-session";
import { BeanAvatar } from "@/components/BeanAvatar";
import { FitName } from "@/components/FitName";
import { HostSkipSheet } from "@/components/HostSkipSheet";
import { nameWithYouSuffix } from "@/shared/you-label";
import { hostSkipReady, presenceCue } from "@/shared/presence";
import {
  availableDraftBoardHeightPx,
  computeDraftBoardFit,
  type DraftBoardFit,
} from "@/shared/draft-board-fit";
import {
  applyDraftBoardFitVars,
  applyKeyboardHeightFit,
  clampFitHeightToAvailable,
  draftBoardFitStyleOrBase,
  fitNearlyEqual,
  initialDraftBoardFit,
  keyboardVisualViewportState,
  latchBoardTopPx,
  prefersReducedMotion,
  readVirtualKeyboardHeightPx,
  stepDraftBoardFitDisplay,
} from "@/shared/draft-board-smooth";
import {
  draftCategoryLabel,
  draftHeaderLabel,
} from "@/shared/draft-header-label";

type VirtualKeyboardLike = {
  boundingRect?: { height: number };
  addEventListener?: (
    type: "geometrychange",
    listener: () => void,
  ) => void;
  removeEventListener?: (
    type: "geometrychange",
    listener: () => void,
  ) => void;
};

function densityFor(count: number): "fit" | "snug" | "dense" {
  // Density only tunes chrome; width always shares the phone (no sideways scroll).
  if (count <= 5) return "fit";
  if (count >= 8) return "dense";
  return "snug";
}

function lastLockedTurnIndex(state: PublicRoomState): number | null {
  if (!state.picks.length) return null;
  let best = state.picks[0]!.turnIndex;
  for (const pick of state.picks) {
    if (pick.turnIndex > best) best = pick.turnIndex;
  }
  return best;
}

export const DraftBoard = memo(function DraftBoard({
  state,
  youId,
  isHost,
  send,
  /** Quiet draft-complete hold: soft mark on the just-filled cell. */
  highlightLastPick = false,
}: {
  state: PublicRoomState;
  youId: string;
  isHost: boolean;
  send: (m: ClientMessage) => void;
  highlightLastPick?: boolean;
}) {
  // One unique row per seat, rotated by starterOffset so the round's first
  // drafter is topmost. Never derive from draftOrder prefix (duplicates seats).
  const seats = draftBoardSeats(state.seatOrder.length, state.starterOffset);
  const density = densityFor(seats.length);
  const correcting = state.phase === "CORRECTION";
  const redoTurn = correcting
    ? Number(state.correctionTargetPickId)
    : null;
  const [hostFocusTurn, setHostFocusTurn] = useState<number | null>(null);
  const [adminMode, setAdminMode] = useState(false);
  /** Host Skip sheet — opened by tapping a post-grace away seat on the clock. */
  const [skipTarget, setSkipTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const focusTurn = correcting ? null : hostFocusTurn;
  const upId = currentUpPlayerId(state);
  /** Host may correct; admin unlock only changes how loud the affordance is. */
  const canShowRedo = isHost && state.phase === "DRAFT" && !correcting;
  const canHostSkipSheet =
    isHost &&
    (state.phase === "DRAFT" || state.phase === "CORRECTION") &&
    upId != null;

  /** Root carries --draft-* CSS vars; measureEl is the on-screen board box. */
  const rootRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<HTMLDivElement | null>(null);
  const displayedFitRef = useRef<DraftBoardFit>(initialDraftBoardFit(seats.length));
  const targetFitRef = useRef<DraftBoardFit>(displayedFitRef.current);
  /** Roomy type/name chrome — frozen while the keyboard compresses height. */
  const chromeFitRef = useRef<DraftBoardFit>(displayedFitRef.current);
  const [bootFit] = useState(() => displayedFitRef.current);

  const freshTurn =
    highlightLastPick && state.phase === "REVIEW"
      ? lastLockedTurnIndex(state)
      : null;

  useEffect(() => {
    setSkipTarget(null);
  }, [state.draftCursor, state.phaseRevision, upId]);

  // Re-render when server grace elapses so Skip appears without waiting for
  // the next broadcast (host reload mid-grace stays honest via disconnectedAt).
  const [, setGraceTick] = useState(0);
  useEffect(() => {
    if (!canHostSkipSheet || !upId) return;
    const up = state.players.find((p) => p.id === upId);
    if (!up || up.connected || up.disconnectedAt == null) return;
    if (hostSkipReady(up)) return;
    const wait = up.disconnectedAt + RULES.disconnectActionGraceMs - Date.now();
    if (wait > 60_000) return;
    const t = window.setTimeout(
      () => setGraceTick((n) => n + 1),
      Math.max(0, wait) + 16,
    );
    return () => window.clearTimeout(t);
  }, [canHostSkipSheet, upId, state.players, state.phaseRevision]);

  useEffect(() => {
    const sync = () => setAdminMode(readAdminUnlocked());
    sync();
    window.addEventListener("focus", sync);
    return () => window.removeEventListener("focus", sync);
  }, []);

  // Track the keyboard with a rAF-driven CSS-var tween (no React re-renders).
  // Size from visualViewport **height** vs layout (never offsetTop / scroll).
  // visualViewport resize + VirtualKeyboard geometrychange; scroll ignored.
  // prefers-reduced-motion snaps.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const measureEl = measureRef.current;
    if (!root || !measureEl) return;

    let raf = 0;
    let running = false;
    let latchedBoardTop: number | null = null;
    // Seat-count changes reset chrome so dense boards don't inherit tall type.
    chromeFitRef.current = initialDraftBoardFit(seats.length);
    displayedFitRef.current = chromeFitRef.current;
    targetFitRef.current = chromeFitRef.current;

    const paint = (fit: DraftBoardFit) => {
      displayedFitRef.current = fit;
      applyDraftBoardFitVars(root, fit);
    };

    const setKbScrollLock = (on: boolean) => {
      document.documentElement.classList.toggle("draft-kb-scroll-lock", on);
    };

    const readTarget = (): DraftBoardFit => {
      const measuredTop = measureEl.getBoundingClientRect().top;
      const vk = (
        navigator as Navigator & { virtualKeyboard?: VirtualKeyboardLike }
      ).virtualKeyboard;
      const vvState = keyboardVisualViewportState({
        innerHeight: window.innerHeight,
        visualViewportHeight: window.visualViewport?.height,
      });
      const topLatch = latchBoardTopPx({
        measuredTop,
        latchedTop: latchedBoardTop,
        keyboardOpen: vvState.keyboardOpen,
      });
      latchedBoardTop = topLatch.latchedTop;
      setKbScrollLock(vvState.keyboardOpen);

      const available = availableDraftBoardHeightPx({
        boardTop: topLatch.boardTop,
        innerHeight: window.innerHeight,
        // Height only — never offsetTop — so a pan cannot inflate the budget.
        visualViewportHeight: vvState.bottomPx,
        virtualKeyboardHeight: readVirtualKeyboardHeightPx(vk),
      });
      const measured = computeDraftBoardFit({
        availableHeight: available,
        seatCount: seats.length,
        picksPerPlayer: RULES.picksPerPlayer,
      });
      // Refresh locked chrome only when the viewport is roomy enough that the
      // measured fit isn't height-starved (cellH at/above densified comfort).
      // While the keyboard eats height, keep type + nameCol from chrome so
      // glyphs don't reflow and "Maximi" doesn't become "Maxi…".
      const chrome = chromeFitRef.current;
      let next: DraftBoardFit;
      if (
        measured.cellH + 0.5 >= chrome.cellH ||
        measured.nameColW + 0.5 >= chrome.nameColW
      ) {
        chromeFitRef.current = measured;
        next = measured;
      } else {
        next = applyKeyboardHeightFit(chromeFitRef.current, measured);
      }
      return clampFitHeightToAvailable(next, seats.length, available);
    };

    const tick = () => {
      raf = 0;
      const next = stepDraftBoardFitDisplay(
        displayedFitRef.current,
        targetFitRef.current,
        { reducedMotion: prefersReducedMotion() },
      );
      paint(next);
      if (!fitNearlyEqual(next, targetFitRef.current)) {
        raf = window.requestAnimationFrame(tick);
      } else {
        running = false;
      }
    };

    const scheduleTarget = () => {
      targetFitRef.current = readTarget();
      if (prefersReducedMotion()) {
        paint(targetFitRef.current);
        running = false;
        if (raf) {
          window.cancelAnimationFrame(raf);
          raf = 0;
        }
        return;
      }
      // Keyboard opening: apply this visualViewport frame immediately so the
      // board tracks the slide 1:1 (no one-frame lag that clips the last row).
      if (
        targetFitRef.current.cellH <
        displayedFitRef.current.cellH - 0.08
      ) {
        paint(targetFitRef.current);
      }
      if (!running) {
        running = true;
        raf = window.requestAnimationFrame(tick);
      }
    };

    // Seed from the current viewport once, then follow keyboard motion.
    targetFitRef.current = readTarget();
    paint(targetFitRef.current);

    const ro = new ResizeObserver(scheduleTarget);
    ro.observe(measureEl);
    window.addEventListener("resize", scheduleTarget);
    // Height changes only — ignore visualViewport "scroll" (offsetTop pans).
    window.visualViewport?.addEventListener("resize", scheduleTarget);
    // Blur / focus can recover height without a resize in some WebKit builds.
    const onFocusChange = () => scheduleTarget();
    document.addEventListener("focusin", onFocusChange);
    document.addEventListener("focusout", onFocusChange);

    const vk = (
      navigator as Navigator & { virtualKeyboard?: VirtualKeyboardLike }
    ).virtualKeyboard;
    vk?.addEventListener?.("geometrychange", scheduleTarget);

    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", scheduleTarget);
      window.visualViewport?.removeEventListener("resize", scheduleTarget);
      document.removeEventListener("focusin", onFocusChange);
      document.removeEventListener("focusout", onFocusChange);
      vk?.removeEventListener?.("geometrychange", scheduleTarget);
      setKbScrollLock(false);
    };
  }, [seats.length, state.phase, state.starterOffset]);

  function requestRedo(turn: number, reason: "duplicate" | "invalid") {
    const pick = state.picks.find((p) => p.turnIndex === turn);
    if (!pick) return;
    const slot = pick.pickIndex + 1;
    if (
      !window.confirm(
        `Redo slot ${slot}/4 for this player?\n“${pick.text}” → ${reason}`,
      )
    )
      return;
    setHostFocusTurn(null);
    send({ type: "host_correct", turnIndex: turn, reason });
  }

  // 8+ seats: short fixed label at readable size (no tiny FitName).
  const denseNames = seats.length >= 8;
  const bootVars = draftBoardFitStyleOrBase(bootFit);

  return (
    <div
      ref={rootRef}
      className="draft-board"
      style={bootVars as CSSProperties}
      data-draft-fit-smooth=""
    >
      {canShowRedo && focusTurn != null && (
        <div className="draft-redo-bar" role="region" aria-label="Redo pick">
          <p className="text-sm font-extrabold">
            Redo slot{" "}
            {(state.picks.find((p) => p.turnIndex === focusTurn)
              ?.pickIndex ?? 0) + 1}
            /4
          </p>
          <p className="truncate text-xs text-[var(--muted)]">
            {state.picks.find((p) => p.turnIndex === focusTurn)?.text}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-secondary flex-1"
              onClick={() => requestRedo(focusTurn, "duplicate")}
            >
              Duplicate
            </button>
            <button
              type="button"
              className="btn-secondary flex-1"
              onClick={() => requestRedo(focusTurn, "invalid")}
            >
              Invalid
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setHostFocusTurn(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div
        ref={measureRef}
        className={`draft-board-scroll draft-board-scroll-${density}`}
        tabIndex={0}
        role="region"
        aria-label="Draft board"
        data-seats={seats.length}
      >
        <table
          className={`draft-board-table draft-board-density-${density} draft-board-rows`}
          style={{
            // Width = container (padding already applied by phase).
            width: "100%",
            minWidth: 0,
            maxWidth: "100%",
          }}
        >
          <caption className="sr-only">
            Exactly four picks per player. Snake order. One row per player;
            your row is marked softly; your picks use a single solid tint.
          </caption>
          <thead>
            <tr>
              <th scope="col" className="draft-board-corner">
                <span className="sr-only">Player</span>
              </th>
              {Array.from({ length: RULES.picksPerPlayer }, (_, pass) => (
                <th
                  scope="col"
                  key={pass}
                  className="draft-board-cat"
                >
                  {draftCategoryLabel(pass)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {seats.map((seat) => {
              const pid = state.seatOrder[seat];
              const player = state.players.find((p) => p.id === pid);
              const onClock = upId === pid;
              const mine = pid === youId;
              const cue = player ? presenceCue(player) : null;
              const skipReady =
                canHostSkipSheet &&
                onClock &&
                player != null &&
                hostSkipReady(player);
              const fullName = player?.name ?? "";
              const headerText = draftHeaderLabel(fullName, {
                mine,
                seatCount: seats.length,
              });
              const headerTitle = mine
                ? nameWithYouSuffix(fullName || "You")
                : fullName || undefined;
              const nameInner = (
                <>
                  <BeanAvatar
                    id={player?.avatarId}
                    seed={pid ?? "bean"}
                    size={22}
                    className="draft-board-avatar"
                  />
                  <span className="draft-board-name-stack">
                    {denseNames ? (
                      <span
                        className="draft-board-name draft-board-name-short"
                        title={headerTitle}
                      >
                        {headerText}
                      </span>
                    ) : (
                      <FitName
                        className="draft-board-name"
                        text={headerText}
                        title={headerTitle}
                      />
                    )}
                    {cue ? (
                      <span
                        className={`player-presence-chip player-presence-${cue.kind}${
                          cue.kind === "away" ? " player-presence-dot" : ""
                        }`}
                        title={
                          cue.kind === "reconnecting"
                            ? "Reconnecting — seat held"
                            : "Away — seat held for rejoin"
                        }
                        aria-label={
                          cue.kind === "reconnecting"
                            ? "reconnecting"
                            : "away"
                        }
                      >
                        {cue.label}
                      </span>
                    ) : null}
                  </span>
                </>
              );
              return (
                <tr
                  key={seat}
                  className={[
                    onClock ? "draft-board-row-active" : "",
                    mine ? "draft-board-row-you" : "",
                    cue ? "draft-board-row-away" : "",
                    skipReady ? "draft-board-row-host-skip" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  <th
                    scope="row"
                    className={[
                      "draft-board-player",
                      mine ? "is-you" : "",
                      onClock ? "draft-board-on-clock" : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                  >
                    {skipReady && player ? (
                      <button
                        type="button"
                        className="draft-board-name-wrap draft-board-host-target"
                        aria-label={`Open skip options for ${player.name}`}
                        onClick={() =>
                          setSkipTarget({ id: player.id, name: player.name })
                        }
                      >
                        {nameInner}
                      </button>
                    ) : (
                      <div className="draft-board-name-wrap">{nameInner}</div>
                    )}
                  </th>
                  {Array.from({ length: RULES.picksPerPlayer }, (_, pass) => {
                    const turn = turnIndexForSeatPick(
                      state.draftOrder,
                      seat,
                      pass,
                    );
                    const pick =
                      turn >= 0
                        ? state.picks.find((p) => p.turnIndex === turn)
                        : undefined;
                    const current =
                      turn >= 0 &&
                      state.draftCursor === turn &&
                      (state.phase === "DRAFT" || state.phase === "CORRECTION");
                    const isRedoTarget = turn >= 0 && redoTurn === turn;
                    const hostFocused = turn >= 0 && focusTurn === turn;
                    const dimForRedo =
                      correcting && !isRedoTarget && !current;
                    const isFresh = freshTurn != null && turn === freshTurn;
                    return (
                      <td
                        key={`${seat}-${pass}`}
                        data-turn={turn >= 0 ? turn : undefined}
                        aria-current={
                          current || isRedoTarget ? "step" : undefined
                        }
                        className={[
                          "draft-board-cell",
                          onClock ? "draft-board-row-cell-active" : "",
                          mine && pick ? "draft-board-cell-mine" : "",
                          isRedoTarget || current
                            ? "draft-board-cell-live"
                            : hostFocused
                              ? "draft-board-cell-focus"
                              : pick
                                ? "draft-board-cell-filled"
                                : "draft-board-cell-empty",
                          isFresh ? "draft-board-cell-fresh" : "",
                          dimForRedo ? "opacity-40" : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                      >
                        <div className="draft-board-cell-inner">
                          {canShowRedo && pick ? (
                            <button
                              type="button"
                              className={[
                                "draft-board-pick-hit",
                                hostFocused ? "draft-board-pick-hit-on" : "",
                              ]
                                .filter(Boolean)
                                .join(" ")}
                              aria-label={
                                hostFocused
                                  ? "Deselect pick for redo"
                                  : `Select ${pick.text} for redo`
                              }
                              aria-pressed={hostFocused}
                              onClick={() =>
                                setHostFocusTurn((t) =>
                                  t === turn ? null : turn,
                                )
                              }
                            >
                              <span
                                className={
                                  mine
                                    ? "draft-board-cell-text"
                                    : "draft-board-cell-text font-bold"
                                }
                              >
                                {pick.text}
                              </span>
                              {hostFocused && (
                                <span
                                  className={
                                    adminMode
                                      ? "draft-board-redo draft-board-redo-admin"
                                      : "draft-board-redo draft-board-redo-host"
                                  }
                                >
                                  {adminMode ? "redo" : "↻"}
                                </span>
                              )}
                            </button>
                          ) : current && !pick ? (
                            <p className="draft-board-cell-text draft-board-cell-placeholder">
                              {`Pick ${pass + 1}`}
                            </p>
                          ) : (
                            <p
                              className={`draft-board-cell-text ${
                                mine
                                  ? ""
                                  : pick || isRedoTarget
                                    ? "font-bold"
                                    : "text-[var(--muted)]"
                              }`}
                            >
                              {pick?.text ?? (isRedoTarget ? "…" : "")}
                            </p>
                          )}
                          {isRedoTarget && (
                            <span className="draft-board-replacing">
                              replacing
                            </span>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <HostSkipSheet
        open={skipTarget != null}
        playerName={skipTarget?.name ?? ""}
        onCancel={() => setSkipTarget(null)}
        onConfirm={() => {
          setSkipTarget(null);
          send({
            type: "host_skip_draft",
            turnIndex: state.draftCursor,
          });
        }}
      />
    </div>
  );
});
