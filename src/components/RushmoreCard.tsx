"use client";

import { memo, type ReactNode } from "react";
import type { DraftPick } from "@/shared/types";
import { RULES } from "@/shared/rules";

/** Premium Mount Rushmore roster card — cream panel, clear hierarchy, always-on why. */
export const RushmoreCard = memo(function RushmoreCard({
  name,
  picks,
  why,
  selected,
  interactive,
  disabled,
  onSelect,
  footer,
  badge,
  compact,
  density = "cozy",
  highlightTurnIndex,
  waitingPulse = false,
}: {
  name: string;
  picks: DraftPick[];
  why?: string | null;
  selected?: boolean;
  interactive?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
  footer?: ReactNode;
  badge?: ReactNode;
  compact?: boolean;
  density?: "cozy" | "snug" | "dense";
  /** Draft-complete beat: emphasize the just-locked pick. */
  highlightTurnIndex?: number;
  /** Soft coral breathe — only when the room is blocked on this vote. */
  waitingPulse?: boolean;
}) {
  const sorted = [...picks]
    .sort((a, b) => a.pickIndex - b.pickIndex)
    .slice(0, RULES.picksPerPlayer);
  const dens = compact && density === "cozy" ? "snug" : density;
  const whyText = why?.trim() ?? "";
  const hasWhy = whyText.length > 0;
  const votePicked = !!selected;
  const highlight =
    highlightTurnIndex != null &&
    sorted.some((pk) => pk.turnIndex === highlightTurnIndex);

  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p
          className={`rushmore-card-name font-[family-name:var(--font-display)] font-extrabold leading-tight ${
            dens === "dense"
              ? "text-base"
              : dens === "snug"
                ? "text-[1.05rem]"
                : "text-lg"
          }`}
        >
          {name}
        </p>
        {votePicked ? (
          <span className="rushmore-vote-badge" aria-hidden="true">
            ✓ Your vote
          </span>
        ) : (
          badge
        )}
      </div>
      <ol className={`rushmore-list rushmore-list-${dens}`}>
        {sorted.map((pk, i) => (
          <li
            key={pk.turnIndex}
            className={[
              "rushmore-list-item",
              highlightTurnIndex === pk.turnIndex
                ? "rushmore-list-item-fresh"
                : "",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            <span className="rushmore-list-num" aria-hidden="true">
              {i + 1}
            </span>
            <span className="rushmore-list-text">{pk.text}</span>
          </li>
        ))}
      </ol>
      {hasWhy ? <p className="rushmore-why">{whyText}</p> : null}
      {footer}
    </>
  );

  if (interactive) {
    return (
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-pressed={!!selected}
        aria-disabled={disabled || undefined}
        className={[
          "panel",
          "rushmore-card",
          `rushmore-card-${dens}`,
          "rushmore-card-your-turn",
          // Soft breathe only when VotePanel says you're the last voter.
          waitingPulse && !selected && !disabled
            ? "rushmore-card-waiting-pulse"
            : "",
          "w-full",
          "text-left",
          selected ? "rushmore-card-selected" : "",
          disabled ? "rushmore-card-disabled" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        onClick={() => {
          if (disabled) return;
          onSelect?.();
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect?.();
          }
        }}
      >
        {body}
      </div>
    );
  }

  return (
    <article
      className={[
        "panel",
        "rushmore-card",
        `rushmore-card-${dens}`,
        selected ? "rushmore-card-selected" : "",
        highlight ? "rushmore-card-fresh" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {body}
    </article>
  );
});
