"use client";

import type { ClientMessage, Player, PublicRoomState } from "@/shared/types";
import { RULES } from "@/shared/rules";
import { RushmoreCard } from "@/components/RushmoreCard";
import { rosterDensity } from "@/shared/roster-density";

/**
 * Legacy review skim when `reviewSeconds > 0`.
 * Normal play (`reviewSeconds === 0`) keeps everyone on the draft board for
 * `draftCompleteHoldMs` instead — see DraftPanel quiet hold.
 */
export function ReviewPanel({
  state,
  you,
  send,
}: {
  state: PublicRoomState;
  you: Player;
  send: (m: ClientMessage) => void;
}) {
  const count = state.seatOrder.length;
  const density = rosterDensity(count);
  const shortBeat = RULES.reviewSeconds <= 0;

  return (
    <div
      className={`roster-board space-y-3 roster-board-${density}${shortBeat ? " draft-all-in" : ""}`}
    >
      {shortBeat ? (
        // Fallback only — RoomClient routes the short hold to DraftPanel.
        <div className="draft-all-in-banner" role="status" aria-live="polite">
          <p className="type-meta text-[var(--muted)]">
            {you.isHost ? "Vote + AI judge next…" : "Voting next…"}
          </p>
        </div>
      ) : (
        <>
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="type-display">Rosters</h2>
          </div>
          <p className="type-meta text-[var(--muted)]">
            {you.isHost ? "Starting vote + AI judge…" : "Starting vote…"}
          </p>
        </>
      )}
      <div className={`roster-board-grid roster-board-grid-${density}`}>
        {state.seatOrder.map((pid) => {
          const p = state.players.find((x) => x.id === pid);
          const picks = state.picks.filter((pk) => pk.playerId === pid);
          return (
            <RushmoreCard
              key={pid}
              name={p?.name ?? "Player"}
              picks={picks}
              compact={density !== "cozy"}
              density={density}
            />
          );
        })}
      </div>
      {you.isHost ? (
        <button
          type="button"
          className="text-sm font-semibold text-[var(--muted)] underline-offset-2 hover:text-[var(--text)] hover:underline"
          onClick={() => send({ type: "skip_review" })}
        >
          Start voting now
        </button>
      ) : null}
    </div>
  );
}
