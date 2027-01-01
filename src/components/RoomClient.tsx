"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useGameRoom } from "@/hooks/useGameRoom";
import { useHydrated } from "@/hooks/useHydrated";
import type { Phase } from "@/shared/types";
import { BrandMark } from "@/components/BrandMark";
import { ProfileButton } from "@/components/ProfileButton";
import { RoomNotice } from "@/components/RoomNotice";
import { ErrorToast } from "@/components/ErrorToast";
import { FinalRoundCue } from "@/components/FinalRoundCue";
import { MotionSettle } from "@/components/MotionSettle";
import {
  adoptPlayerIdForRejoin,
  recallRoomSession,
  rejoinOffer,
  wasRemovedFromRoom,
} from "@/lib/party";
import { LobbyPanel } from "@/components/LobbyPanel";
import { DraftPanel } from "@/components/DraftPanel";
import { PlayerRail } from "@/components/PlayerRail";
import { TimerPill } from "@/components/TimerPill";
import { shouldFireFinalRoundCue } from "@/shared/final-round-cue";
import {
  canHostUpdatePartyMode,
  displayTopicRound,
  RULES,
} from "@/shared/rules";
import { isSoundEnabled } from "@/lib/sound-prefs";
import { armGestureUnlock } from "@/lib/sfx";
import { RoomActionsProvider } from "@/lib/room-actions";

/**
 * Lobby + Draft stay eager (first minutes of a room). Everything after is
 * code-split so the join/draft critical path stays lean on phone.
 */
const SettingsSheet = dynamic(
  () =>
    import("@/components/SettingsSheet").then((m) => m.SettingsSheet),
);
const TopicPanel = dynamic(
  () => import("@/components/TopicPanel").then((m) => m.TopicPanel),
);
const ReviewPanel = dynamic(
  () => import("@/components/ReviewPanel").then((m) => m.ReviewPanel),
);
const VotePanel = dynamic(
  () => import("@/components/VotePanel").then((m) => m.VotePanel),
);
const ScorePanel = dynamic(
  () => import("@/components/ScorePanel").then((m) => m.ScorePanel),
);
const WagerPanel = dynamic(
  () => import("@/components/WagerPanel").then((m) => m.WagerPanel),
);
const DicePanel = dynamic(
  () => import("@/components/DicePanel").then((m) => m.DicePanel),
  { ssr: false },
);
const ResultsPanel = dynamic(
  () => import("@/components/ResultsPanel").then((m) => m.ResultsPanel),
  { ssr: false },
);
const DiagPanel = dynamic(
  () => import("@/components/DiagPanel").then((m) => m.DiagPanel),
  { ssr: false },
);

/** Long topics step down a size so the hero stays about two lines tall. */
function topicHeroClass(text: string): string {
  const n = text.trim().length;
  if (n > 52) return "type-display room-chrome-topic room-chrome-topic-xlong";
  if (n > 34) return "type-display room-chrome-topic room-chrome-topic-long";
  return "type-display room-chrome-topic";
}

export function RoomClient({
  code,
  presetName,
  preferSpectate,
}: {
  code: string;
  presetName: string;
  preferSpectate: boolean;
}) {
  // Reclaim prior seat id BEFORE opening the socket so soft-disconnect grace
  // cancels on the matching connection — no hunt for Rejoin after app switch.
  const [sessionResume] = useState(() => {
    if (typeof window === "undefined") return null;
    if (presetName.trim()) return null;
    const session = recallRoomSession(code);
    if (session?.playerId) adoptPlayerIdForRejoin(code, session.playerId);
    return session;
  });

  const {
    state,
    you,
    youId,
    error,
    setError,
    connected,
    joined,
    removed,
    seatContested,
    newPersonalBest,
    join,
    rename,
    send,
    defaultName,
  } = useGameRoom(code, {
    preferredName: presetName || sessionResume?.name || "",
    preferSpectate: preferSpectate || sessionResume?.role === "spectator",
  });
  const hydrated = useHydrated();
  // Seeded from storage on the client, so the join form renders only once hydrated.
  const [name, setName] = useState(
    () => presetName || rejoinOffer(code)?.name || defaultName,
  );

  function joinGame() {
    const prior = preferSpectate ? null : rejoinOffer(code);
    const clean = name.trim();
    if (prior && clean.toLowerCase() === prior.name.trim().toLowerCase()) {
      // This phone's earlier seat: reload onto its id so the server reconnects
      // it, rather than rejecting the name in the lobby or seating a spectator.
      adoptPlayerIdForRejoin(code, prior.playerId);
      window.location.assign(`/room/${code}?name=${encodeURIComponent(clean)}`);
      return;
    }
    join(name, preferSpectate ? "spectator" : "player");
  }

  // Retry join on every connected rising edge (lost first join / flap).
  useEffect(() => {
    if (removed || wasRemovedFromRoom(code) || seatContested) return;
    const clean = (presetName.trim() || sessionResume?.name || "").trim();
    if (!connected || joined || !clean) return;
    join(
      clean,
      preferSpectate || sessionResume?.role === "spectator"
        ? "spectator"
        : "player",
    );
  }, [
    connected,
    joined,
    removed,
    seatContested,
    code,
    presetName,
    preferSpectate,
    join,
    sessionResume?.name,
    sessionResume?.role,
  ]);

  // Brief socket flaps (iOS app-switch / PartySocket retry) must not flash
  // the reconnect veil or dim the phase — that was the host UI "jump".
  const [showReconnectVeil, setShowReconnectVeil] = useState(false);
  useEffect(() => {
    if (connected) {
      setShowReconnectVeil(false);
      return;
    }
    const t = window.setTimeout(() => setShowReconnectVeil(true), 450);
    return () => window.clearTimeout(t);
  }, [connected]);

  const phase: Phase | null = state?.phase ?? null;
  const partyOn = state?.settings.partyMode === true;
  // Sounds & haptics default on — arm the next tap to unlock AudioContext (iOS).
  useEffect(() => {
    if (isSoundEnabled()) armGestureUnlock();
  }, []);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [diagOpen, setDiagOpen] = useState(() =>
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("diag") === "1",
  );
  const [finalCueActive, setFinalCueActive] = useState(false);
  const prevPhaseRef = useRef<Phase | null | undefined>(undefined);
  const finalCueShownKeyRef = useRef<string | null>(null);
  const logoTapRef = useRef(0);
  const logoTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Quiet brand tap: 5× opens diag. Profile (top-right) owns Settings.
  const handleLogoTap = useCallback(() => {
    logoTapRef.current += 1;
    if (logoTapTimerRef.current) clearTimeout(logoTapTimerRef.current);
    if (logoTapRef.current >= 5) {
      logoTapRef.current = 0;
      setDiagOpen((o) => !o);
      return;
    }
    logoTapTimerRef.current = setTimeout(() => {
      logoTapRef.current = 0;
    }, 1500);
  }, []);

  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  const onPartyChange = useCallback(
    (next: boolean) => {
      // Shared rule: Party Mode is host-writable in every phase (server
      // mirrors canHostUpdatePartyMode). Mid-phase toggles must not be
      // client-blocked — only the toast came from a server reject before.
      if (!canHostUpdatePartyMode(phase ?? "LOBBY")) return;
      send({ type: "update_settings", settings: { partyMode: next } });
    },
    [send, phase],
  );

  const roomActions = useMemo(
    () => ({ send, rename }),
    [send, rename],
  );

  const profileName =
    you?.name?.trim() || name.trim() || defaultName.trim() || "Player";

  useEffect(() => {
    return () => {
      if (logoTapTimerRef.current) clearTimeout(logoTapTimerRef.current);
    };
  }, []);

  const drafting = phase === "DRAFT" || phase === "CORRECTION";
  // Quiet draft-complete hold keeps the draft board (topic hero, no score rail).
  const draftBoardVisible =
    drafting || (phase === "REVIEW" && RULES.reviewSeconds <= 0);
  // Phases with a text field: rail packs tight so the field clears the keyboard.
  const inputPhase = drafting || phase === "TOPIC_SELECTION";
  const phaseScrollRef = useRef<HTMLDivElement | null>(null);

  // Each phase starts at the top (a scrolled Topic list must not hide the
  // draft composer under the rail).
  useLayoutEffect(() => {
    const el = phaseScrollRef.current;
    if (el && el.scrollTop !== 0) el.scrollTop = 0;
  }, [phase]);

  // Warm the dice chunk during wager so the first roll doesn't hitch on import.
  useEffect(() => {
    if (phase !== "WAGER_SELECTION") return;
    void import("@/components/DicePanel");
  }, [phase]);

  useEffect(() => {
    const root = document.documentElement;
    if (partyOn) root.classList.add("party-on");
    else root.classList.remove("party-on");
    return () => root.classList.remove("party-on");
  }, [partyOn]);

  useEffect(() => {
    if (!state) return;
    const key = `${state.configuredTopicRounds}:${state.topicRound}`;
    const fire = shouldFireFinalRoundCue({
      phase: state.phase,
      topicRound: state.topicRound,
      configuredTopicRounds: state.configuredTopicRounds,
      prevPhase: prevPhaseRef.current,
    });
    prevPhaseRef.current = state.phase;
    if (!fire) return;
    if (finalCueShownKeyRef.current === key) return;
    finalCueShownKeyRef.current = key;
    setFinalCueActive(true);
  }, [state]);

  const body = useMemo(() => {
    if (!state || !you) return null;
    switch (state.phase) {
      case "LOBBY":
        return (
          <LobbyPanel state={state} you={you} send={send} rename={rename} />
        );
      case "TOPIC_SELECTION":
        return <TopicPanel state={state} you={you} send={send} />;
      case "DRAFT":
      case "CORRECTION":
        return (
          <DraftPanel state={state} you={you} youId={youId} send={send} />
        );
      case "REVIEW":
        // Short server hold: stay on the draft board (quiet). Legacy skim
        // (reviewSeconds > 0) still uses ReviewPanel roster cards.
        return RULES.reviewSeconds <= 0 ? (
          <DraftPanel state={state} you={you} youId={youId} send={send} />
        ) : (
          <ReviewPanel state={state} you={you} send={send} />
        );
      case "VOTING_AND_JUDGING":
        return <VotePanel state={state} you={you} youId={youId} send={send} />;
      case "SCORE_REVEAL":
        return <ScorePanel state={state} you={you} send={send} />;
      case "WAGER_SELECTION":
        return <WagerPanel state={state} you={you} youId={youId} send={send} />;
      case "DICE":
        return <DicePanel state={state} you={you} youId={youId} send={send} />;
      case "ROUND_RESULTS":
      case "GAME_RESULTS":
        return (
          <ResultsPanel
            state={state}
            you={you}
            send={send}
            newPersonalBest={newPersonalBest}
          />
        );
      default:
        return null;
    }
  }, [state, you, youId, send, rename, newPersonalBest]);

  if (!joined || !you) {
    // The status line already says "Connecting…" while the socket is down.
    const joinError = error === "Reconnecting…" ? null : error;
    const homeLink = (
      <Link
        href="/"
        className="inline-flex min-h-[var(--tap-min)] items-center self-start type-meta font-semibold text-[var(--coral-ink)]"
      >
        ← Home
      </Link>
    );

    if (presetName.trim() && !removed) {
      return (
        <main className="app-shell app-shell-lock mx-auto flex max-w-md flex-col pt-0">
          <div className="app-safe-top" aria-hidden="true" />
          <div className="app-shell-scroll flex min-h-0 flex-1 flex-col gap-[var(--page-gap)] px-[var(--page-pad-x)] pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[var(--space-2)]">
            <BrandMark chrome shimmer={false} onLogoTap={handleLogoTap} />
            <h1 className="type-display">Room {code}</h1>
            <p className="type-meta text-[var(--muted)]">
              {connected ? `Joining as ${presetName.trim()}…` : "Connecting…"}
            </p>
            {joinError && (
              <p className="type-meta text-[var(--coral-ink)]">{joinError}</p>
            )}
            {homeLink}
          </div>
        </main>
      );
    }

    return (
      <main className="app-shell app-shell-lock mx-auto flex max-w-md flex-col pt-0">
        <div className="app-safe-top" aria-hidden="true" />
        <div className="app-shell-scroll flex min-h-0 flex-1 flex-col gap-[var(--page-gap)] px-[var(--page-pad-x)] pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[var(--space-2)]">
          <BrandMark chrome shimmer={false} onLogoTap={handleLogoTap} />
          <h1 className="type-display">Room {code}</h1>
          <p className="type-meta text-[var(--muted)]">
            {removed
              ? "The host removed this seat. You can join again below."
              : connected
                ? "Pick a name to join."
                : "Connecting…"}
          </p>
          {hydrated ? (
            <>
              <input
                className="field"
                value={name}
                maxLength={18}
                placeholder="Nickname"
                aria-label="Nickname"
                autoComplete="nickname"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
                autoFocus
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") joinGame();
                }}
              />
              <button
                type="button"
                className="btn-primary"
                onMouseDown={(e) => e.preventDefault()}
                onClick={joinGame}
              >
                Join game
              </button>
              <button
                type="button"
                className="btn-quiet self-center"
                onClick={() => join(name || "Spectator", "spectator")}
              >
                Watch only
              </button>
              {joinError && (
                <p className="type-meta text-[var(--coral-ink)]">{joinError}</p>
              )}
              {homeLink}
            </>
          ) : null}
        </div>
      </main>
    );
  }

  const finale = phase === "GAME_RESULTS";

  return (
    <RoomActionsProvider value={roomActions}>
    <main
      className={
        // Lock the shell; scroll lives in .room-phase-scroll below the chrome.
        // Scrolling the whole flex main + shrinkable animate-rise child let the
        // cream safe-area padding read as an opaque band over Topic vibes.
        // GAME_RESULTS: dedicated full-screen finale (no room chrome).
        "app-shell app-shell-lock mx-auto flex max-w-md flex-col px-[var(--page-pad-x)] pt-0" +
        (finale ? " endgame-shell" : "")
      }
    >
      {!finale ? (
      <header
        className={
          "room-chrome shrink-0 -mx-[var(--page-pad-x)] " +
          (inputPhase ? "" : "mb-[var(--space-2)] ") +
          (partyOn ? "room-chrome-party" : "")
        }
      >
        <div className="room-chrome-safe" aria-hidden="true" />
        <div
          className={
            // Draft board: more air under the topic so the board sits lower (not
            // stretched). Other phases keep the tight chrome pad.
            "room-chrome-body px-[var(--page-pad-x)] pt-0 " +
            (draftBoardVisible ? "pb-[var(--space-4)]" : "pb-[var(--space-1)]")
          }
        >
          {/*
            Stable chrome row: brand (quiet) + end slot always same height so
            timer appear/disappear never shifts the topic hero below.
          */}
          <div className="room-chrome-top">
            <div className="room-chrome-brand min-w-0">
              <BrandMark chrome shimmer={false} onLogoTap={handleLogoTap} />
            </div>
            {/* Transient status rides in the row's empty middle — never in flow. */}
            <div className="room-chrome-status">
              {/* Dice: quiet Round X of N. Yields to a live notice (one middle line). */}
              {phase === "DICE" &&
              state &&
              state.configuredTopicRounds > 0 &&
              !state.notice ? (
                <p
                  className="room-chrome-round"
                  aria-label={`Round ${displayTopicRound({
                    phase: state.phase,
                    topicRound: state.topicRound,
                  })} of ${state.configuredTopicRounds}`}
                >
                  Round{" "}
                  {displayTopicRound({
                    phase: state.phase,
                    topicRound: state.topicRound,
                  })}{" "}
                  of {state.configuredTopicRounds}
                </p>
              ) : null}
              {!(
                phase === "DICE" &&
                state &&
                state.configuredTopicRounds > 0 &&
                !state.notice
              ) ? (
                <RoomNotice
                  notice={state?.notice}
                  hostOnly={Boolean(state?.notice?.startsWith("Admin"))}
                  isHost={you.isHost}
                />
              ) : null}
            </div>
            <div className="room-chrome-end">
              {drafting && state ? (
                <TimerPill
                  until={state.pickDeadlineAt}
                  paused={state.pickPaused}
                  label="Pick"
                  announce={
                    you.role === "player" &&
                    state.seatOrder[state.draftOrder[state.draftCursor]] ===
                      youId
                  }
                />
              ) : phase === "LOBBY" ? (
                <div className="room-chrome-phase type-meta">
                  {partyOn ? (
                    <span className="room-chrome-pill normal-case tracking-normal">
                      Party
                    </span>
                  ) : null}
                  <span>Lobby</span>
                </div>
              ) : partyOn ? (
                <span className="room-chrome-pill">Party</span>
              ) : null}
              <ProfileButton
                name={profileName}
                avatarId={you?.avatarId}
                open={settingsOpen}
                onClick={openSettings}
              />
            </div>
          </div>
          {draftBoardVisible && state?.selectedTopic ? (
            <h1 className={topicHeroClass(state.selectedTopic.text)}>
              {state.selectedTopic.text}
            </h1>
          ) : null}
        </div>
      </header>
      ) : (
        <div className="endgame-shell-safe" aria-hidden="true" />
      )}

      {/*
        PlayerRail sits OUTSIDE .room-chrome so up-seat glow/transform never
        forces overflow:visible (or an expanded compositing layer) on the
        brand/BANK row — a remaining soft-rasterize path on iPhone after #88.
      */}
      {/* Results lists own scores — hide the rail on ROUND_RESULTS + GAME_RESULTS. */}
      {/* Draft board headers are the roster — hide the score rail (all zeros). */}
      {/* Quiet REVIEW hold keeps the board; hide the rail there too. */}
      {/*
        No standings mid-vote: hidden (not unmounted) during voting so the
        chips' score-land still fires when Score reveal brings them back.
      */}
      {state &&
        phase !== "LOBBY" &&
        phase !== "DICE" &&
        phase !== "DRAFT" &&
        phase !== "CORRECTION" &&
        !(phase === "REVIEW" && RULES.reviewSeconds <= 0) &&
        phase !== "ROUND_RESULTS" &&
        phase !== "GAME_RESULTS" && (
        <div
          className={
            "room-rail-slot -mx-[var(--page-pad-x)] px-[var(--page-pad-x)] " +
            (inputPhase ? "room-rail-slot-tight" : "mb-[var(--space-2)]")
          }
          hidden={phase === "VOTING_AND_JUDGING"}
        >
          <PlayerRail state={state} youId={youId} />
        </div>
      )}

      <div
        ref={phaseScrollRef}
        className="room-phase-scroll relative min-h-0 flex-1"
      >
        {showReconnectVeil ? (
          <div
            className="reconnect-blocker"
            role="status"
            aria-live="assertive"
            aria-busy="true"
          >
            <p className="reconnect-blocker-copy">Reconnecting…</p>
          </div>
        ) : null}
        <div
          className="room-phase-fill"
          inert={showReconnectVeil ? true : undefined}
          aria-hidden={showReconnectVeil || undefined}
        >
          {/*
            key=phase remounts MotionSettle so the incoming phase fades/slides
            in once; the previous phase unmounts immediately (no crossfade /
            layout fight). Header, timer, and PlayerRail stay outside.
            .motion-settled strips transform/will-change after animationend
            (iOS soft-raster fix). Draft composer focus does not remount this.
            .room-phase-fill grows the panel so sticky primary CTAs rest at
            the scrollport bottom even on short content.
          */}
          <MotionSettle
            key={phase ?? "none"}
            motionClass="phase-enter"
            className="phase-panel flex min-h-full flex-col pb-[var(--phase-pad-b)]"
          >
            {body}
          </MotionSettle>
        </div>
      </div>
      <SettingsSheet
        open={settingsOpen}
        onClose={closeSettings}
        roomCode={code}
        nickname={profileName}
        rename={rename}
        canRename={phase === "LOBBY" && !state?.rosterLocked}
        rosterLocked={Boolean(state?.rosterLocked)}
        isHost={you?.isHost ?? false}
        partyOn={partyOn}
        hostAiJudge={you?.isHost ? state?.hostAiJudge : undefined}
        onPartyChange={you?.isHost ? onPartyChange : undefined}
        send={send}
        currentPhase={phase}
        playerCount={
          state?.players.filter((p) => p.role === "player").length ?? 0
        }
        botCountInRoom={
          state?.players.filter((p) => p.id.startsWith("bot-")).length ?? 0
        }
        drafting={drafting}
        pickPaused={state?.pickPaused ?? false}
        topicRound={state?.topicRound ?? 0}
        configuredTopicRounds={state?.configuredTopicRounds ?? 0}
        awayPlayers={
          state?.players
            .filter(
              (p) =>
                p.role === "player" &&
                !p.connected &&
                (p.presence === "reconnecting" || p.presence === "away"),
            )
            .map((p) => ({
              id: p.id,
              name: p.name,
              presence: p.presence,
            })) ?? []
        }
      />
      {diagOpen && <DiagPanel onClose={() => setDiagOpen(false)} />}
      <ErrorToast
        error={error === "Reconnecting…" ? null : error}
        onDismiss={() => setError(null)}
      />
      <FinalRoundCue
        active={finalCueActive}
        onDone={() => setFinalCueActive(false)}
      />
    </main>
    </RoomActionsProvider>
  );
}
