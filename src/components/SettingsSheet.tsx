"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { settingsSheetPropsAreEqual } from "@/lib/room-render-guards";
import {
  isSoundEnabled,
  setSoundEnabled,
  subscribeSoundEnabled,
} from "@/lib/sound-prefs";
import { enableSoundFromUserGesture } from "@/lib/sfx";
import type {
  ClientMessage,
  HostAiJudgeHealth,
  Phase,
  PlayerPresence,
} from "@/shared/types";
import {
  RULES,
  canHostSetTopicRounds,
  displayTopicRound,
  minHostTopicRounds,
} from "@/shared/rules";
import { inviteUrl } from "@/shared/install-join";
import { shareInvite } from "@/lib/share-invite";
import { HostAiJudgeCue } from "./HostAiJudgeCue";
import { readAdminUnlocked } from "@/lib/admin-session";
import { BeanAvatar } from "./BeanAvatar";
import { formatAllTimeBeans } from "@/lib/all-time-beans";
import {
  emptyProfileStats,
  loadProfileStats,
  pullProfileStatsFromServer,
  subscribeProfileStats,
  winRatePct,
  type ProfileStats,
} from "@/lib/profile-stats";
import { resolveStableClientId } from "@/lib/client-id";
import { loadAvatarId, saveAvatarId } from "@/lib/avatar-prefs";
import { recallDisplayName } from "@/lib/party";
import {
  BEAN_AVATAR_IDS,
  BEAN_AVATAR_LABELS,
  type BeanAvatarId,
} from "@/shared/bean-avatars";

const InviteQr = dynamic(
  () => import("@/components/InviteQr").then((m) => m.InviteQr),
  { ssr: false },
);
const AdminTools = dynamic(
  () => import("./AdminPanel").then((m) => m.AdminTools),
  { ssr: false },
);

type SheetPanel = "main" | "host" | "admin";
/** Home may still pass "avatar" — opens main with the picker expanded. */
type InitialPanel = SheetPanel | "avatar";

const SHEET_OPEN_CLASS = "settings-sheet-open";
/** Distance (px) before a body touch commits to dismiss-drag vs scroll. */
const DRAG_ARM_PX = 12;
/** Distance (px) that always dismisses on release. */
const DISMISS_PX = 96;
/** Downward velocity (px/ms) that dismisses with a shorter drag. */
const DISMISS_VELOCITY = 0.55;
const NAME_MAX = 18;

function PencilIcon({
  className = "profile-sheet-pencil",
}: {
  className?: string;
}) {
  return (
    <svg
      className={className}
      viewBox="0 0 16 16"
      width="14"
      height="14"
      aria-hidden="true"
    >
      <path
        d="M11.7 1.6a1.4 1.4 0 0 1 2 2L5.4 11.9 2 12.8l.9-3.4L11.7 1.6Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Inline nickname edit — Enter / blur save (lobby rename parity). */
function ProfileNameEdit({
  name,
  canEdit,
  lockedHint,
  onRename,
}: {
  name: string;
  canEdit: boolean;
  lockedHint: string;
  onRename?: (next: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!editing) setDraft(name);
  }, [name, editing]);

  useEffect(() => {
    if (!editing) return;
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, [editing]);

  function commit() {
    const clean = draft.trim();
    setEditing(false);
    if (!clean || clean === name.trim()) {
      setDraft(name);
      return;
    }
    onRename?.(clean);
  }

  if (!canEdit || !onRename) {
    return (
      <div className="profile-sheet-identity min-w-0">
        <p className="profile-sheet-name font-[family-name:var(--font-display)]">
          {name}
        </p>
        {lockedHint ? (
          <p className="profile-sheet-locked-hint">{lockedHint}</p>
        ) : null}
      </div>
    );
  }

  if (editing) {
    return (
      <div className="profile-sheet-identity min-w-0">
        <input
          ref={inputRef}
          className="profile-sheet-name-input font-[family-name:var(--font-display)]"
          value={draft}
          maxLength={NAME_MAX}
          aria-label="Your nickname"
          autoComplete="nickname"
          enterKeyHint="done"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => commit()}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              (e.target as HTMLInputElement).blur();
            } else if (e.key === "Escape") {
              e.preventDefault();
              setDraft(name);
              setEditing(false);
            }
          }}
        />
      </div>
    );
  }

  return (
    <div className="profile-sheet-identity min-w-0">
      <button
        type="button"
        className="profile-sheet-name-btn"
        onClick={() => setEditing(true)}
        aria-label={`Edit your nickname (currently ${name})`}
      >
        <span className="profile-sheet-name font-[family-name:var(--font-display)]">
          {name}
        </span>
        <PencilIcon />
      </button>
    </div>
  );
}

function SettingsSheetImpl({
  open,
  onClose,
  roomCode: _roomCode,
  isHost = false,
  partyOn = false,
  onPartyChange,
  hostAiJudge,
  send,
  currentPhase = null,
  playerCount = 0,
  botCountInRoom = 0,
  drafting = false,
  pickPaused = false,
  nickname,
  rename,
  canRename = true,
  rosterLocked = false,
  /** Soft-disconnected seats the host can unstick mid-game. */
  awayPlayers = [],
  topicRound = 0,
  configuredTopicRounds = 0,
  /** When opening, jump to this panel (or expand avatar picker). */
  initialPanel = "main",
}: {
  open: boolean;
  onClose: () => void;
  roomCode?: string | null;
  isHost?: boolean;
  partyOn?: boolean;
  onPartyChange?: (next: boolean) => void;
  hostAiJudge?: HostAiJudgeHealth;
  send?: (m: ClientMessage) => void;
  currentPhase?: Phase | null;
  playerCount?: number;
  botCountInRoom?: number;
  drafting?: boolean;
  pickPaused?: boolean;
  nickname?: string;
  /** Lobby / home rename — same server path as lobby when wired from RoomClient. */
  rename?: (name: string) => void;
  canRename?: boolean;
  rosterLocked?: boolean;
  awayPlayers?: { id: string; name: string; presence?: PlayerPresence }[];
  /** Server topicRound (0-based until first result). */
  topicRound?: number;
  configuredTopicRounds?: number;
  initialPanel?: InitialPanel;
}) {
  const roomCode = (_roomCode ?? "").trim().toUpperCase();
  const [soundOn, setSoundOn] = useState(() =>
    typeof window !== "undefined" ? isSoundEnabled() : true,
  );
  const [inviteCopied, setInviteCopied] = useState(false);
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [stats, setStats] = useState<ProfileStats>(emptyProfileStats);
  const [displayName, setDisplayName] = useState("");
  const [panel, setPanel] = useState<SheetPanel>("main");
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [avatarId, setAvatarId] = useState<BeanAvatarId>(() =>
    typeof window !== "undefined" ? loadAvatarId() : "aviator",
  );
  const [mounted, setMounted] = useState(false);
  const [settled, setSettled] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragStartY = useRef<number | null>(null);
  const dragYRef = useRef(0);
  const dragArmedRef = useRef(false);
  const dragFromGrabberRef = useRef(false);
  const lastMoveY = useRef(0);
  const lastMoveT = useRef(0);
  const velocityY = useRef(0);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const settledRef = useRef(false);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    settledRef.current = settled;
  }, [settled]);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const inviteHref = useMemo(() => {
    if (!roomCode) return "";
    if (typeof window === "undefined") return inviteUrl("", roomCode);
    return inviteUrl(window.location.origin, roomCode);
  }, [roomCode]);

  const markInviteCopied = () => {
    setInviteCopied(true);
    window.setTimeout(() => setInviteCopied(false), 1600);
  };

  const shareRoomInvite = async () => {
    if (!roomCode || !inviteHref) return;
    const result = await shareInvite({ url: inviteHref, code: roomCode });
    if (result === "copied") markInviteCopied();
  };

  const copyRoomInvite = async () => {
    if (!roomCode || !inviteHref) return;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteHref);
        markInviteCopied();
      } else {
        await shareRoomInvite();
      }
    } catch {
      await shareRoomInvite();
    }
  };

  useEffect(() => {
    if (!open) {
      setPanel("main");
      setAvatarOpen(false);
      setSettled(false);
      dragYRef.current = 0;
      dragArmedRef.current = false;
      dragFromGrabberRef.current = false;
      velocityY.current = 0;
      setDragging(false);
      dragStartY.current = null;
      setInviteCopied(false);
      return;
    }
    if (initialPanel === "avatar") {
      setPanel("main");
      setAvatarOpen(true);
    } else {
      setPanel(initialPanel);
      setAvatarOpen(false);
    }
    // Reduced-motion skips profile-sheet-in; also fall back if animationend misses.
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let settleTimer: number | undefined;
    if (reduce) {
      setSettled(true);
    } else {
      settleTimer = window.setTimeout(() => setSettled(true), 280);
    }
    const unsubSound = subscribeSoundEnabled(setSoundOn);
    return () => {
      if (settleTimer != null) window.clearTimeout(settleTimer);
      unsubSound();
    };
  }, [open, initialPanel]);

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => setSoundOn(isSoundEnabled()), 0);
    return () => window.clearTimeout(id);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setAdminUnlocked(readAdminUnlocked());
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const name = nickname?.trim() || recallDisplayName().trim() || "Player";
    setDisplayName(name);
    setAvatarId(loadAvatarId());
    setStats(loadProfileStats());
    const unsub = subscribeProfileStats(setStats);
    void (async () => {
      const id = await resolveStableClientId();
      const next = await pullProfileStatsFromServer(id, name);
      setStats(next);
    })();
    return unsub;
  }, [open, nickname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (avatarOpen) {
          setAvatarOpen(false);
          return;
        }
        if (panel !== "main") {
          setPanel("main");
          return;
        }
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, panel, avatarOpen]);

  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const { body } = document;
    root.classList.add(SHEET_OPEN_CLASS);
    body.classList.add(SHEET_OPEN_CLASS);
    return () => {
      root.classList.remove(SHEET_OPEN_CLASS);
      body.classList.remove(SHEET_OPEN_CLASS);
    };
  }, [open]);

  /**
   * Non-passive touch listeners so we can preventDefault while dismiss-dragging
   * (stops iOS Safari rubber-banding / leaking scroll to the page behind).
   * Drag offset is applied directly to --sheet-drag-y to avoid per-frame React
   * re-renders that jitter the GPU transform.
   */
  useEffect(() => {
    if (!open || !mounted) return;
    const sheet = sheetRef.current;
    if (!sheet) return;

    const applyDragY = (y: number) => {
      dragYRef.current = y;
      sheet.style.setProperty("--sheet-drag-y", `${y}px`);
    };

    const resetDrag = () => {
      dragStartY.current = null;
      dragArmedRef.current = false;
      dragFromGrabberRef.current = false;
      velocityY.current = 0;
      applyDragY(0);
      setDragging(false);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (!settledRef.current) return;
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      if (!t) return;
      const target = e.target as Element | null;
      const fromGrabber = Boolean(target?.closest?.(".settings-sheet-grabber"));
      const scrollTop = bodyRef.current?.scrollTop ?? 0;

      // Interactive controls keep their own gestures unless it's the grabber.
      if (
        !fromGrabber &&
        target?.closest?.(
          "button, a, input, textarea, select, [role='switch'], [role='option']",
        )
      ) {
        dragStartY.current = null;
        return;
      }

      dragFromGrabberRef.current = fromGrabber;
      dragArmedRef.current = fromGrabber;
      dragStartY.current = t.clientY;
      lastMoveY.current = t.clientY;
      lastMoveT.current = performance.now();
      velocityY.current = 0;
      applyDragY(0);

      if (fromGrabber) {
        setDragging(true);
        return;
      }
      // Body: only track when scrolled to top — arm later on clear downward intent.
      if (scrollTop > 0) {
        dragStartY.current = null;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (dragStartY.current == null) return;
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      if (!t) return;

      const rawDy = t.clientY - dragStartY.current;
      const now = performance.now();
      const dt = Math.max(1, now - lastMoveT.current);
      velocityY.current = (t.clientY - lastMoveY.current) / dt;
      lastMoveY.current = t.clientY;
      lastMoveT.current = now;

      if (!dragArmedRef.current) {
        // Swipe up / content scroll — release tracking so pan-y can work.
        if (rawDy < -DRAG_ARM_PX) {
          resetDrag();
          return;
        }
        const scrollTop = bodyRef.current?.scrollTop ?? 0;
        if (scrollTop > 0) {
          resetDrag();
          return;
        }
        if (rawDy < DRAG_ARM_PX) return;
        dragArmedRef.current = true;
        setDragging(true);
      }

      const dy = Math.max(0, rawDy);
      if (e.cancelable) e.preventDefault();
      applyDragY(dy);
    };

    const onTouchEnd = () => {
      if (dragStartY.current == null) return;
      const dy = dragYRef.current;
      const v = velocityY.current;
      const shouldDismiss =
        dragArmedRef.current &&
        (dy >= DISMISS_PX || (dy > 40 && v >= DISMISS_VELOCITY));
      dragStartY.current = null;
      dragArmedRef.current = false;
      dragFromGrabberRef.current = false;
      velocityY.current = 0;
      setDragging(false);
      if (shouldDismiss) {
        applyDragY(0);
        onCloseRef.current();
        return;
      }
      applyDragY(0);
    };

    sheet.addEventListener("touchstart", onTouchStart, { passive: true });
    sheet.addEventListener("touchmove", onTouchMove, { passive: false });
    sheet.addEventListener("touchend", onTouchEnd);
    sheet.addEventListener("touchcancel", onTouchEnd);
    return () => {
      sheet.removeEventListener("touchstart", onTouchStart);
      sheet.removeEventListener("touchmove", onTouchMove);
      sheet.removeEventListener("touchend", onTouchEnd);
      sheet.removeEventListener("touchcancel", onTouchEnd);
      applyDragY(0);
    };
  }, [open, mounted]);

  if (!open || !mounted) return null;

  const showAdmin = isHost && adminUnlocked && !!send;
  const showHostOptions = isHost;
  const rate = winRatePct(stats);
  const hasGames = stats.gamesPlayed > 0;
  const nameEditable = Boolean(rename) && canRename && !rosterLocked;
  const nameLockedHint =
    rename && (!canRename || rosterLocked) ? "Change after the game" : "";

  function pickAvatar(id: BeanAvatarId) {
    setAvatarId(id);
    saveAvatarId(id);
    send?.({ type: "set_avatar", avatarId: id });
    setAvatarOpen(false);
  }

  function onRenameCommit(next: string) {
    setDisplayName(next);
    rename?.(next);
  }

  return createPortal(
    <div
      className="settings-sheet-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        className={`settings-sheet${settled ? " settings-sheet-settled" : ""}${dragging ? " settings-sheet-dragging" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="Profile"
        onClick={(e) => e.stopPropagation()}
        onAnimationEnd={(e) => {
          if (e.target !== sheetRef.current) return;
          if (e.animationName !== "profile-sheet-in") return;
          setSettled(true);
        }}
      >
        <div className="settings-sheet-grabber" aria-hidden="true">
          <span className="settings-sheet-grabber-pill" />
        </div>

        <div ref={bodyRef} className="settings-sheet-body">
          {panel === "main" ? (
            <>
              <div className="profile-sheet-top">
                <div className="profile-sheet-header">
                  <button
                    type="button"
                    className="profile-sheet-avatar-btn"
                    aria-label="Change avatar"
                    aria-expanded={avatarOpen}
                    onClick={() => setAvatarOpen((v) => !v)}
                  >
                    <BeanAvatar id={avatarId} seed={displayName} size={64} />
                    <span className="avatar-edit-badge" aria-hidden="true">
                      <PencilIcon className="avatar-edit-badge-icon" />
                    </span>
                  </button>
                  <div className="profile-sheet-identity-wrap min-w-0">
                    <ProfileNameEdit
                      name={displayName}
                      canEdit={nameEditable}
                      lockedHint={nameLockedHint}
                      onRename={rename ? onRenameCommit : undefined}
                    />
                    <p className="profile-sheet-hint">
                      {avatarOpen ? "Pick a bean" : "Tap bean to change"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="settings-sheet-close"
                  aria-label="Close"
                  onClick={onClose}
                >
                  <span aria-hidden="true">×</span>
                </button>
              </div>

              <div
                className={`avatar-picker-expand ${avatarOpen ? "avatar-picker-expand-open" : ""}`}
                aria-hidden={!avatarOpen}
              >
                {avatarOpen ? (
                  <div
                    className="avatar-picker-grid"
                    role="listbox"
                    aria-label="Bean avatars"
                  >
                    {BEAN_AVATAR_IDS.map((id) => {
                      const selected = id === avatarId;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          className={`avatar-picker-cell ${selected ? "avatar-picker-cell-on" : ""}`}
                          title={BEAN_AVATAR_LABELS[id]}
                          onClick={() => pickAvatar(id)}
                        >
                          <BeanAvatar
                            id={id}
                            size={64}
                            className="avatar-picker-bean"
                          />
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>

              <div
                className="profile-stats"
                aria-label={hasGames ? "All-time stats" : "No games yet"}
              >
                <div className="profile-stat">
                  <span className="profile-stat-value tabular-nums">
                    {stats.wins}
                  </span>
                  <span className="profile-stat-label">Wins</span>
                </div>
                <div className="profile-stat">
                  <span className="profile-stat-value tabular-nums">
                    {stats.gamesPlayed}
                  </span>
                  <span className="profile-stat-label">Games</span>
                </div>
                <div className="profile-stat">
                  <span className="profile-stat-value tabular-nums">
                    {rate}%
                  </span>
                  <span className="profile-stat-label">Win rate</span>
                </div>
              </div>

              <div
                className="profile-alltime-beans"
                title="Place-weighted: 1st full score, 2nd half, 3rd a third…"
              >
                <p className="profile-alltime-beans-row">
                  All-time beans{" "}
                  <span className="tabular-nums">
                    {formatAllTimeBeans(stats.allTimeBeans ?? 0)}
                  </span>
                </p>
                <p className="profile-alltime-beans-hint">
                  1st 100% · 2nd 50% · 3rd 33%
                </p>
              </div>

              {rosterLocked &&
              configuredTopicRounds > 0 &&
              currentPhase &&
              currentPhase !== "LOBBY" ? (
                <section
                  className="settings-rounds"
                  aria-label="Game rounds"
                >
                  <p className="settings-rounds-status type-display">
                    Round {displayTopicRound({
                      phase: currentPhase,
                      topicRound,
                    })}{" "}
                    of {configuredTopicRounds}
                  </p>
                  {isHost && send ? (
                    <div
                      className="topic-rounds-row settings-rounds-row"
                      role="group"
                      aria-label="Change number of rounds"
                    >
                      <span className="topic-rounds-label">Rounds</span>
                      <div className="topic-rounds-chips">
                        {RULES.topicRoundsHostOptions.map((n) => {
                          const allowed = canHostSetTopicRounds({
                            phase: currentPhase,
                            topicRound,
                            rounds: n,
                          });
                          const on = configuredTopicRounds === n;
                          return (
                            <button
                              key={n}
                              type="button"
                              className={
                                "topic-rounds-chip" +
                                (on ? " topic-rounds-chip-on" : "") +
                                (!allowed ? " topic-rounds-chip-disabled" : "")
                              }
                              aria-pressed={on}
                              disabled={!allowed}
                              data-rounds={n}
                              title={
                                allowed
                                  ? `Play ${n} rounds`
                                  : `Can't go below round ${minHostTopicRounds({
                                      phase: currentPhase,
                                      topicRound,
                                    })}`
                              }
                              onClick={() => {
                                if (!allowed) return;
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
                </section>
              ) : null}

              {roomCode ? (
                <section
                  className="settings-invite"
                  aria-label="Room invite"
                >
                  <p className="settings-invite-kicker type-meta">
                    {isHost ? "Invite / rejoin" : "Room invite"}
                  </p>
                  <div className="settings-invite-row">
                    <div className="settings-room-code-wrap">
                      <button
                        type="button"
                        className="settings-room-code type-display"
                        onClick={() => void copyRoomInvite()}
                        aria-label={`Room code ${roomCode.split("").join(" ")}. Tap to copy invite link.`}
                      >
                        {roomCode.split("").join(" ")}
                      </button>
                      <span
                        className={`settings-room-code-copied${inviteCopied ? " is-on" : ""}`}
                        aria-live="polite"
                      >
                        {inviteCopied ? "Copied" : "Tap to copy"}
                      </span>
                    </div>
                    <div className="settings-invite-qr" aria-label="Invite QR code">
                      <InviteQr
                        value={inviteHref || roomCode}
                        size={80}
                        marginSize={1}
                        title={`Join room ${roomCode}`}
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-secondary settings-invite-share w-full"
                    onClick={() => void shareRoomInvite()}
                  >
                    Share invite
                  </button>
                </section>
              ) : null}

              <div className="settings-group">
                <div className="settings-row">
                  <span className="settings-row-label">
                    <span className="settings-row-title">Sounds & haptics</span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={soundOn}
                    aria-label="Sounds and haptics"
                    className={`settings-toggle ${soundOn ? "settings-toggle-on" : ""}`}
                    onClick={() => {
                      const next = !soundOn;
                      setSoundOn(next);
                      setSoundEnabled(next);
                      if (next) enableSoundFromUserGesture();
                    }}
                  >
                    <span className="settings-toggle-knob" />
                    <span className="sr-only">{soundOn ? "On" : "Off"}</span>
                  </button>
                </div>

                {showHostOptions ? (
                  <button
                    type="button"
                    className="settings-nav-row"
                    onClick={() => setPanel("host")}
                  >
                    <span className="settings-row-title">Host options</span>
                    <span className="settings-nav-chevron" aria-hidden="true">
                      ›
                    </span>
                  </button>
                ) : null}

                {showAdmin ? (
                  <button
                    type="button"
                    className="settings-nav-row"
                    onClick={() => setPanel("admin")}
                  >
                    <span className="settings-row-title">Admin</span>
                    <span className="settings-nav-chevron" aria-hidden="true">
                      ›
                    </span>
                  </button>
                ) : null}
              </div>
            </>
          ) : null}

          {panel === "host" ? (
            <>
              <div className="profile-sheet-top">
                <button
                  type="button"
                  className="settings-panel-back"
                  onClick={() => setPanel("main")}
                >
                  ‹ Host options
                </button>
                <button
                  type="button"
                  className="settings-sheet-close"
                  aria-label="Close"
                  onClick={onClose}
                >
                  <span aria-hidden="true">×</span>
                </button>
              </div>

              <div className="settings-group">
                {onPartyChange ? (
                  <div className="settings-row">
                    <span className="settings-row-label">
                      <span className="settings-row-title">Party Mode</span>
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={partyOn}
                      className={`settings-toggle ${partyOn ? "settings-toggle-on" : ""}`}
                      onClick={() => onPartyChange(!partyOn)}
                    >
                      <span className="settings-toggle-knob" />
                      <span className="sr-only">{partyOn ? "On" : "Off"}</span>
                    </button>
                  </div>
                ) : null}

                <div className="settings-host-ai">
                  <HostAiJudgeCue health={hostAiJudge} />
                </div>

                {drafting && send ? (
                  <div className="settings-row">
                    <span className="settings-row-label">
                      <span className="settings-row-title">Draft clock</span>
                    </span>
                    <div className="flex shrink-0 gap-2">
                      <button
                        type="button"
                        className="btn-secondary px-[var(--space-3)]"
                        onClick={() =>
                          send({
                            type: pickPaused ? "host_resume" : "host_pause",
                          })
                        }
                      >
                        {pickPaused ? "Resume" : "Pause"}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary px-[var(--space-3)]"
                        onClick={() => send({ type: "host_extend" })}
                      >
                        +{RULES.hostExtendSeconds}s
                      </button>
                    </div>
                  </div>
                ) : null}

                {rosterLocked && awayPlayers.length > 0 ? (
                  <div className="settings-away-block">
                    <p className="settings-away-kicker type-meta">
                      Stalled seats
                    </p>
                    {awayPlayers.map((p) => (
                      <div key={p.id} className="settings-away-row">
                        <span className="settings-away-name">
                          {p.name}
                          <span className="settings-away-status">
                            {p.presence === "reconnecting"
                              ? "reconnecting…"
                              : "away"}
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </>
          ) : null}

          {panel === "admin" && showAdmin && send ? (
            <>
              <div className="profile-sheet-top">
                <button
                  type="button"
                  className="settings-panel-back"
                  onClick={() => setPanel("main")}
                >
                  ‹ Admin
                </button>
                <button
                  type="button"
                  className="settings-sheet-close"
                  aria-label="Close"
                  onClick={onClose}
                >
                  <span aria-hidden="true">×</span>
                </button>
              </div>
              <div className="settings-group">
                <AdminTools
                  send={send}
                  currentPhase={currentPhase}
                  playerCount={playerCount}
                  botCountInRoom={botCountInRoom}
                />
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Skip re-renders while closed — room broadcasts must not wake the sheet. */
export const SettingsSheet = memo(SettingsSheetImpl, settingsSheetPropsAreEqual);
