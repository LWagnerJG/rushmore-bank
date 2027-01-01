"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { ClientMessage, Player, PublicRoomState } from "@/shared/types";
import { RULES } from "@/shared/rules";
import { ResultsRevealList } from "@/components/ResultsRevealList";
import { hasRevealCompleted, resultsRevealKey } from "@/lib/results-reveal";
import { BrandMark } from "@/components/BrandMark";

export function ResultsPanel({
  state,
  you,
  send,
  newPersonalBest = false,
}: {
  state: PublicRoomState;
  you: Player;
  send: (m: ClientMessage) => void;
  /** Device-local personal best for this finished game (not room-scoped). */
  newPersonalBest?: boolean;
}) {
  const ranked = [...state.players]
    .filter((p) => p.role === "player")
    .sort((a, b) => b.stones - a.stones);

  const final = state.phase === "GAME_RESULTS";
  // True when we're showing the last round's results before final standings.
  const isFinalRoundResults =
    !final &&
    state.phase === "ROUND_RESULTS" &&
    state.topicRound >= state.configuredTopicRounds;
  const prompt = state.partyPrompt;
  const promptOpen = !!prompt && !prompt.resolved;
  const lowestNames =
    prompt?.kind === "lowest_drink"
      ? prompt.targetPlayerIds
          .map((id) => state.players.find((p) => p.id === id)?.name ?? "Player")
          .join(", ")
      : "";
  const canResolveParty =
    !!prompt &&
    (prompt.targetPlayerIds.includes(you.id) || you.isHost);
  const drinkBlocked = promptOpen && prompt?.kind === "lowest_drink";

  const revealKey = resultsRevealKey({
    code: state.code,
    createdAt: state.createdAt,
    phase: state.phase,
    topicRound: state.topicRound,
  });

  // Keep winner hidden until the end of the reveal — but only show Rematch /
  // Next after the reveal finishes (or is skipped / restored).
  const [revealDone, setRevealDone] = useState(() =>
    hasRevealCompleted(revealKey),
  );
  useEffect(() => {
    setRevealDone(hasRevealCompleted(revealKey));
  }, [revealKey]);

  // Personal ATH only — same device identity as All-Time Beans / bestScore.
  // Room-scoped marks always celebrated the first finish in a new/recycled
  // room, so a 400 after a 500 still said "all-time high."
  const athBlock =
    revealDone && final && you.role === "player" && newPersonalBest ? (
      <p
        className="endgame-ath endgame-ath-new type-meta text-center"
        role="status"
        aria-live="polite"
      >
        <span className="endgame-ath-badge">New all-time high!</span>
        <span className="endgame-ath-line tabular-nums">{you.stones}</span>
      </p>
    ) : null;

  const partyBlock =
    revealDone && promptOpen && prompt?.kind === "lowest_drink" ? (
      <div className="party-sip party-sip-quiet stack-sm">
        <p className="party-sip-kicker type-meta">Party Mode</p>
        <p className="type-body font-bold">Lowest beans · take a drink</p>
        <p className="type-meta text-[var(--muted)]">
          {lowestNames}
          {prompt.targetPlayerIds.length > 1 ? " (tie)" : ""} — finish a drink,
          then continue. Pass anytime is ok.
        </p>
        {canResolveParty && (
          <div className="stack-row">
            <button
              type="button"
              className="btn-primary btn-your-turn btn-waiting-pulse flex-1"
              onClick={() => send({ type: "party_resolve", choice: "done" })}
            >
              I finished my drink
            </button>
            <button
              type="button"
              className="btn-secondary flex-1"
              onClick={() => send({ type: "party_resolve", choice: "pass" })}
            >
              Pass
            </button>
          </div>
        )}
      </div>
    ) : null;

  const roundActions =
    revealDone && you.isHost && !final ? (
      <>
        <div className="phase-sticky-cta">
          <button
            type="button"
            className={`btn-primary w-full${drinkBlocked ? "" : " btn-your-turn btn-waiting-pulse"}`}
            disabled={drinkBlocked}
            onClick={() => send({ type: "next_topic" })}
          >
            {drinkBlocked
              ? "Waiting on drink…"
              : isFinalRoundResults
                ? "See final standings"
                : state.topicRound === state.configuredTopicRounds - 1
                  ? "Start final round"
                  : "Next topic"}
          </button>
        </div>
        {!isFinalRoundResults && (
          <button
            type="button"
            className="btn-secondary dock-trailing w-full"
            onClick={() => send({ type: "end_game" })}
          >
            End game
          </button>
        )}
      </>
    ) : null;

  const finaleActions =
    revealDone && final && you.role === "player" ? (
      <>
        <div className="phase-sticky-cta">
          <p
            className="endgame-ready-count type-meta text-center tabular-nums text-[var(--muted)]"
            aria-live="polite"
          >
            {state.rematchReadyCast}/{state.rematchReadyNeeded} ready
          </p>
          <button
            type="button"
            className={`btn-primary btn-your-turn endgame-rematch-btn w-full${state.myRematchReady ? " btn-done" : " btn-waiting-pulse"}`}
            disabled={state.myRematchReady}
            onClick={() => send({ type: "play_again" })}
          >
            {state.myRematchReady ? (
              <>
                Ready<span aria-hidden="true"> ✓</span>
              </>
            ) : (
              "Rematch"
            )}
          </button>
        </div>
        <Link
          href="/"
          className="endgame-home dock-trailing type-meta text-center"
        >
          Home
        </Link>
      </>
    ) : null;

  const spectatorHome =
    revealDone && final && you.role !== "player" ? (
      <Link href="/" className="endgame-home type-meta text-center">
        Home
      </Link>
    ) : null;

  if (final) {
    return (
      <div className="stack endgame-panel endgame-finale">
        <header className="endgame-finale-brand">
          <BrandMark chrome shimmer={false} />
        </header>
        <h2 className="endgame-finale-title type-display">Final standings</h2>
        <ResultsRevealList
          ranked={ranked}
          youId={you.id}
          currencyName={RULES.currencyName}
          revealKey={revealKey}
          showWinnerSweep
          finale
          onRevealDone={() => setRevealDone(true)}
        />
        {athBlock}
        {partyBlock}
        {finaleActions}
        {spectatorHome}
      </div>
    );
  }

  return (
    <div className="stack endgame-panel">
      <h2 className="type-display">
        {isFinalRoundResults
          ? "Final round results"
          : `Round ${state.topicRound}/${state.configuredTopicRounds}`}
      </h2>

      <ResultsRevealList
        ranked={ranked}
        youId={you.id}
        currencyName={RULES.currencyName}
        revealKey={revealKey}
        showWinnerSweep={false}
        onRevealDone={() => setRevealDone(true)}
      />

      {athBlock}
      {partyBlock}
      {roundActions}
    </div>
  );
}
