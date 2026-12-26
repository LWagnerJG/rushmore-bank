# Beans — confirmed rules

Display name: **Beans**. Tagline: *Your Mount Rushmore of anything.* Currency: **beans** (internal field names remain `stones`).  
Production: https://beans-web.beans-lwagner.workers.dev (`https://beans-game.vercel.app` / `https://roundacats.vercel.app` 308 here)

Tunable defaults live in `src/shared/rules.ts` (`RULES`). Do not quietly change confirmed behavior.

## Players

- **2–10** players (max 10). Individual competition; a “team” is one’s 4 picks.
- Nickname only. Rejoin via secure guest token (stable per-device room id), not nickname alone.
- Roster locks at Start; late joiners are spectators until the next game.
- Optional TV/spectator view (no seat).

## Phases

```
LOBBY → TOPIC_SELECTION → DRAFT (+ CORRECTION) → REVIEW
  → VOTING_AND_JUDGING → SCORE_REVEAL → WAGER_SELECTION
  → DICE / BANK (READY / COMMITTED / SETTLED; COOLDOWN legacy unused)
  → ROUND_RESULTS → GAME_RESULTS
```

## Topics

- Random shortlist: always **4** choices. Anyone can **reroll** the set as needed.
- Scopes: sports / food / everyday / entertainment + host custom.
- ~1100 curated topics with scope tags (`src/shared/topics.ts`) — prefer basic, fillable prompts.
- **No topic timer** — players pick calmly; advances when every connected player has voted (or host locks a custom topic). Ties → server random among tied.
- No locked-topic repeat in a game; shortlist/reroll also soft-avoids already-shown bank topics until the pool cycles.
- Scope boundary shown before draft.
- Topic rounds played: default **3** with 2–5 players; **2** with 6–10. On the first topic screen the host may set **3–6** rounds for everyone.

## Draft

- Topic lock goes **straight into draft** (no prep countdown).
- Fair random seat order; starter rotates later topics.
- 4 snake passes for N=2..10. One **Lock In** per turn (server-validated). Free-text answers only (no shared suggestion catalog).
- Pick clock **60s** + short grace (5s); host pause / extend (+15s).
- Missed after grace → placeholder miss pick.
- **Stash**: private draft queue + type field in one embedded surface; Stash it while waiting; Lock in on your turn; tap a stashed pick to lock instantly when up. Never in AI/spectator payloads.
- Host may mark Duplicate or Group Invalid → replacement turn (60s), resume cursor.
- No review skim countdown — draft ends go straight into voting + AI judge.
- Fantasy-style shared draft board always visible during draft (UI): whose turn / you’re next / snake order. Top rail highlights the **current picker** (not only You). Host/admin redo: tap a pick to select, then Duplicate/Invalid — no redo text under every cell. Regular players see no redo UI.

## Scoring

```
earned = 20 + ai_award(0–40) + 5 × human_votes
```

- One private human vote for another’s full roster (no self-vote). Show counts, not voters (`N/M voted`). Vote window **45s** or until everyone has voted.
- AI: Gemini-first (`gemini-3.6-flash` with retry/backoff + `gemini-flash-latest` fallback); OpenAI fallback; uniform neutral if no key. Player-facing notice never includes HTTP codes.
- Prompt version: `quarry-judge-v1` (locked in `RULES.aiPromptVersion`).
- Everyone earns beans (even 0 votes). Start balance **0**.

## Wagers

```
max_wager = E + B
protected = B + E − W
pot = W
```

- UX: one risk number + slider + risk/safe readout + Risk-N-beans CTA (no Keep/Half/All presets).
- **Minimum wager is 1** whenever the player has any beans (E+B ≥ 1). No lock-in at 0.
- No response in 45s → W=min(1, max) (still at least 1 when beans exist).
- If E+B = 0 (nothing to risk), W=0 and that seat **skips** the dice table for the topic.
- Integers only; append-only ledger.

## Bank / Dice (exact)

- After wagers, every seated player with **pot ≥ 1** enters dice. Empty pots auto-bank / skip so the table cannot soft-lock on endless rolls.
- First roller rotates with the topic starter (`starterOffset`): round 1 seat 0, round 2 seat 1, … cycling the room. Empty pots are skipped forward. Seat order itself stays the fair shuffle from game start (not reshuffled each dice round).
- **Personal continuous turn**: when you’re up, keep rolling until you **Bank** or **bust**. Do **not** pass after each roll. After bank/bust, the next active seat gets their own continuous turn. Waiting players watch.
- 2d6. Outcomes affect **only** the roller.
- **Any total of 7 is a bust** (pot=0, exit turn) — including the **first roll** of a player’s turn. No safe-first / freebie seven.
- On bust the UI announces **BEAN BUSTER**.
- Doubles → **double pot** (no add faces); else → **+sum**.
- **Bank** is the only exit action (current roller only). Empty pot auto-banks (keep protected) so rolling cannot soft-lock.
- Seat starts **READY** immediately (no pre-roll “opens in Ns” wait). Same player continuing after a non-bust also unlocks Roll immediately. Idle **15s** → auto Bank. Only that idle window is shown as a countdown.
- On bust: **BEAN BUSTER** pops during settle, then clears when the next seat is up (server clears `lastDice` on turn start).
- Atomic Roll vs Bank.
- Synchronized flat 2D pip dice with **scramble anticipation** while tumbling (rapidly changing faces). First settled frame paints authoritative faces only — hard cut, no coast/jump. Short settle hold before next READY / seat. Dramatic settle punch + SFX/haptics. No mute toggle on dice UI.
- BANK table: turn strip (who’s up / next / banked); honest decision timer once READY; dice hero; pot + primary Bank CTA. Reduced chrome.
- Reduced-motion fallback. Full-phone mint perimeter glow when you are up.

### Worked path (tests)

Protected **95**. Example pot: start **105**; first-roll doubles `6+6` → **210**; add `1+2` → **213**.  
Banking that pot yields **95 + 213 = 308** total beans. First-roll `3+4` (seven) → **BEAN BUSTER**, pot **0**.

## Party Mode

- Off by default; host may toggle in any phase (only affects future drink prompts).
- **BEAN BUSTER redo (optional, once per round):** after a bust, that player may finish a drink and tap **Finished drink · redo bust** for a one-time redo of that bust (pot restored, same seat continues). They can **Pass** and accept the bust. Cannot redo every bust — only once per topic round. Bots auto-Pass.
- **Lowest beans after each round:** whoever ends the round with the fewest beans takes a drink (ties share), then taps **I finished my drink** (or Pass). Next topic is blocked until those players acknowledge. Bots auto-acknowledge.
- Pass anytime is still ok where it fits; drink CTAs are real server gates, not cosmetic copy.

## Superseded (do not implement)

Bets on roster winning, individual-pick side bets, quarter-step multipliers, 4× cap, shared pots/busts, round-robin one-roll-then-pass BANK (replaced by personal continuous turn until Bank/bust), waiting-player early Bank, topic vote countdown, PREP countdown phase, dice pre-roll “opens in Ns” wait, dice mute toggle, **safe first 2 rolls / +70 safe seven**.

## Architecture notes

- Authoritative durable room state in PartyKit storage.
- Server timers via PartyKit `storage.setAlarm`.
- Idempotent actions + phase revisions + append-only ledger.
- Host stays host through brief drops (~45s grace). Failover only after that window. Lobby leave shrinks headcount for non-hosts; the host seat itself is held for the same grace. Mid-game leave soft-disconnects (seat held for rejoin), then promotes host if needed, and draft/vote/wager/dice waits skip disconnected players. Host sees a tiny in-game CODE for sharing/rejoin.
- Soft bank time budget removed — round ends when everyone banks/busts.
