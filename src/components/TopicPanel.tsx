"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ClientMessage, Player, PublicRoomState } from "@/shared/types";
import type { TopicScope } from "@/shared/topics";
import { RULES } from "@/shared/rules";
import { hostAiCue } from "@/shared/host-ai-cue";

export function TopicPanel({
  state,
  you,
  send,
}: {
  state: PublicRoomState;
  you: Player;
  send: (m: ClientMessage) => void;
}) {
  const optionKey = state.topicOptions.map((t) => t.id).join(",");
  const [refreshing, setRefreshing] = useState(false);
  const [custom, setCustom] = useState("");
  const [scope, setScope] = useState<TopicScope>("everyday");
  const [customOpen, setCustomOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  /**
   * Last tap wins. Do not clear when the server matches — a late
   * configuredTopicRounds / topicVibe echo of an older chip would
   * snap the highlight backwards and look stuck.
   */
  const [pendingRounds, setPendingRounds] = useState<number | null>(null);
  const [pendingVibe, setPendingVibe] = useState<string | null>(null);
  const myVote = state.myTopicVote;
  const seenKey = useRef<string | null>(null);
  const firstTopicScreen = state.topicRound === 0;
  const canPickRounds = you.isHost && firstTopicScreen;
  const shownRounds = pendingRounds ?? state.configuredTopicRounds;
  const shownVibe = pendingVibe ?? (state.settings.topicVibe ?? "all");
  // Optimistic vibe chip can paint before the server shortlist lands — voting
  // against the stale list throws Invalid topic and never shows selected.
  const shortlistPending =
    pendingVibe != null &&
    pendingVibe !== (state.settings.topicVibe ?? "all");

  const seatedCount = useMemo(
    () => state.players.filter((p) => p.role === "player").length,
    [state.players],
  );
  const votesCast = useMemo(
    () => Object.values(state.topicVoteCounts).reduce((n, v) => n + v, 0),
    [state.topicVoteCounts],
  );
  const waitingCount = Math.max(0, seatedCount - votesCast);
  const aiCue = you.isHost ? hostAiCue(state.hostAiJudge) : null;

  // Animate only on reroll (options change after first paint) — never on land.
  useEffect(() => {
    if (seenKey.current === null) {
      seenKey.current = optionKey;
      return;
    }
    if (seenKey.current === optionKey) return;
    seenKey.current = optionKey;
    setRefreshing(true);
    const t = setTimeout(() => setRefreshing(false), 420);
    return () => clearTimeout(t);
  }, [optionKey]);

  function lockCustom() {
    const text = custom.trim();
    if (!text) return;
    send({
      type: "custom_topic",
      text,
      scope,
      scopeBoundary: "Host custom — agree boundaries as a group.",
    });
  }

  // Writing your own takes over the panel top: the field and Lock in sit
  // right under the rail, above the iOS keyboard (the 5th list row is far
  // below the fold).
  if (you.isHost && customOpen) {
    return (
      <div className="topic-layout">
        <section className="topic-custom-card" aria-label="Write your own topic">
          <p className="topic-custom-label">Write your own</p>
          <div className="topic-custom-row">
            <input
              className="field topic-custom-input"
              value={custom}
              placeholder="Your topic"
              aria-label="Your topic"
              maxLength={80}
              enterKeyHint="go"
              autoFocus
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) lockCustom();
              }}
            />
            <button
              type="button"
              className="btn-primary topic-custom-lock"
              aria-disabled={!custom.trim()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={lockCustom}
            >
              Lock in
            </button>
          </div>
          <div className="topic-custom-row">
            <select
              className="field topic-custom-scope"
              value={scope}
              aria-label="Topic scope"
              onChange={(e) => setScope(e.target.value as TopicScope)}
            >
              <option value="sports">Sports</option>
              <option value="food">Food</option>
              <option value="everyday">Everyday</option>
              <option value="entertainment">Entertainment</option>
            </select>
            <button
              type="button"
              className="topic-custom-cancel"
              onClick={() => setCustomOpen(false)}
            >
              Back to picks
            </button>
          </div>
        </section>
      </div>
    );
  }

  const title =
    state.topicRound === shownRounds - 1
      ? `Final round · ${state.topicRound + 1}/${shownRounds}`
      : `Topic · ${state.topicRound + 1}/${shownRounds}`;

  return (
    <div className="topic-layout">
      <header className="topic-head">
        <div className="topic-head-row">
          <h2 className="topic-title">{title}</h2>
          {you.isHost ? (
            <button
              type="button"
              className="topic-shuffle"
              aria-label="Shuffle topics"
              title="Shuffle topics"
              onClick={() => send({ type: "spin_topics" })}
            >
              <span className="topic-shuffle-icon" aria-hidden="true">
                ↻
              </span>
              <span>Shuffle</span>
            </button>
          ) : null}
        </div>
        <p className="topic-sub">Vote for a topic</p>
      </header>

      {you.isHost ? (
        <div className="topic-options">
          <div className="topic-options-bar">
            <button
              type="button"
              className="topic-options-toggle"
              aria-expanded={optionsOpen}
              onClick={() => setOptionsOpen((o) => !o)}
            >
              <span>Options</span>
              <span className="topic-options-caret" aria-hidden="true">
                {optionsOpen ? "▴" : "▾"}
              </span>
            </button>
            {aiCue ? (
              <span
                className={`topic-ai-chip host-ai-chip host-ai-chip-${aiCue.status}`}
                title={aiCue.detail}
                role="status"
              >
                <span className="topic-ai-spark" aria-hidden="true">
                  ✦
                </span>
                <span>
                  {aiCue.status === "fallback" || aiCue.status === "unknown"
                    ? "AI judge off"
                    : "AI judge on"}
                </span>
              </span>
            ) : null}
          </div>
          {optionsOpen ? (
            <div className="topic-options-body">
              {canPickRounds ? (
                <div
                  className="topic-rounds-row"
                  role="group"
                  aria-label="Number of rounds"
                >
                  <span className="topic-rounds-label">Rounds</span>
                  <div className="topic-rounds-chips">
                    {RULES.topicRoundsHostOptions.map((n) => {
                      const on = shownRounds === n;
                      return (
                        <button
                          key={n}
                          type="button"
                          className={
                            "topic-rounds-chip" +
                            (on ? " topic-rounds-chip-on" : "")
                          }
                          aria-pressed={on}
                          data-rounds={n}
                          onClick={() => {
                            setPendingRounds(n);
                            send({ type: "set_topic_rounds", rounds: n });
                          }}
                        >
                          {n}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <div
                className="topic-vibe-row"
                role="group"
                aria-label="Topic vibes"
              >
                {(
                  [
                    ["all", "All"],
                    ["basic", "Basic"],
                    ["sports", "Sports"],
                    ["animals", "Animals"],
                    ["geography", "Geography"],
                  ] as const
                ).map(([value, label]) => {
                  const on = shownVibe === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      className={
                        "topic-vibe-chip" + (on ? " topic-vibe-chip-on" : "")
                      }
                      aria-pressed={on}
                      data-vibe={value}
                      onClick={() => {
                        setPendingVibe(value);
                        send({
                          type: "update_settings",
                          settings: { topicVibe: value },
                        });
                      }}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <p className="topic-options-ai-hint">
                AI judge details live in Settings.
              </p>
            </div>
          ) : null}
        </div>
      ) : null}

      <div
        className={`topic-choices ${refreshing ? "topic-refresh" : ""}`}
        aria-live="polite"
      >
        {state.topicOptions.map((t) => {
          const votes = state.topicVoteCounts[t.id] ?? 0;
          const selected = myVote === t.id;
          const voteLabel = votes === 1 ? "1 vote" : `${votes} votes`;
          return (
            <button
              key={t.id}
              type="button"
              className={`topic-choice ${selected ? "topic-choice-selected" : ""}`}
              onClick={() => send({ type: "vote_topic", topicId: t.id })}
              disabled={
                you.role !== "player" || shortlistPending || refreshing
              }
              aria-pressed={selected}
            >
              <span className="topic-choice-text">{t.text}</span>
              <span className="topic-choice-votes-label tabular-nums">
                {voteLabel}
              </span>
              {selected && t.scopeBoundary ? (
                <span className="topic-choice-scope">{t.scopeBoundary}</span>
              ) : null}
            </button>
          );
        })}

        {/* 5th choice — opens the custom form at the top of the panel */}
        {you.isHost ? (
          <button
            type="button"
            className="topic-choice topic-choice-write"
            onClick={() => setCustomOpen(true)}
          >
            <span className="topic-choice-write-icon" aria-hidden="true">
              +
            </span>
            <span className="topic-choice-write-text">Write your own</span>
          </button>
        ) : (
          <div
            className="topic-choice topic-choice-write topic-choice-write-locked"
            aria-disabled="true"
          >
            <span className="topic-choice-write-icon" aria-hidden="true">
              +
            </span>
            <span className="topic-choice-write-text">Write your own</span>
            <span className="topic-choice-write-meta">Host</span>
          </div>
        )}
      </div>

      {waitingCount > 0 ? (
        <p className="topic-waiting" role="status">
          {myVote
            ? `Waiting on ${waitingCount} player${waitingCount === 1 ? "" : "s"}`
            : `${votesCast}/${seatedCount} voted`}
        </p>
      ) : votesCast > 0 ? (
        <p className="topic-waiting topic-waiting-done" role="status">
          Everyone’s in
        </p>
      ) : null}
    </div>
  );
}
