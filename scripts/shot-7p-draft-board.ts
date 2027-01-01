/**
 * Capture the row-per-player draft board at N players, iPhone sizes,
 * keyboard closed + open.
 *
 *   BASE_URL=http://127.0.0.1:3000 PARTY_HOST=127.0.0.1:8787 \
 *     npx tsx scripts/shot-7p-draft-board.ts
 *
 * Optional: SEATS=4,7,10  ONLY=390x844
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium, webkit, type Browser, type Page } from "playwright";
import { SmokeClient, sleep } from "./smoke-lib";
import { RULES } from "../src/shared/rules";

/** WebKit currently crashes entering TOPIC_SELECTION in this env; Chromium is fine for layout. */
const ENGINE = (process.env.BROWSER || "chromium").toLowerCase();

const BASE = (process.env.BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const PARTY = process.env.PARTY_HOST || "127.0.0.1:8787";
const OUT = process.env.OUT_DIR || "/opt/cursor/artifacts";
const EMULATOR = path.resolve(__dirname, "ios-keyboard-emulator.js");
const IOS_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

type Profile = {
  name: string;
  width: number;
  height: number;
  scale: number;
  safeTop: number;
  keyboard: number;
};

const ALL_PROFILES: Profile[] = [
  { name: "390x844", width: 390, height: 844, scale: 3, safeTop: 47, keyboard: 380 },
  { name: "375x667", width: 375, height: 667, scale: 2, safeTop: 20, keyboard: 304 },
];

const PROFILES = (() => {
  const only = process.env.ONLY?.trim();
  if (!only) return ALL_PROFILES;
  return ALL_PROFILES.filter((p) => p.name === only);
})();

const SEAT_COUNTS = (() => {
  const raw = process.env.SEATS?.trim();
  if (!raw) return [4, 7, 10];
  return raw
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n >= 2);
})();

/** Long-ish nicknames that previously truncated ugly at dense seats. */
const EXTRA_BOT_NAMES = [
  "Sam",
  "Ava",
  "Remy",
  "Genevieve",
  "Christopher",
  "Kai",
  "Montgomery",
  "Alexandria",
  "Maximilian",
];

/** Single-word + multi-word picks that previously mid-broke (Rave/n…). */
const REALISTIC_PICKS = [
  "Raven",
  "Swallow",
  "Spider",
  "Horse",
  "Magpie",
  "Rabbit",
  "Albatross",
  "Black-and-white warbler",
  "Emperor penguin",
  "Hummingbird",
  "Nightingale",
  "Woodpecker",
];

function roomCode() {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 4; i++) s += a[Math.floor(Math.random() * a.length)]!;
  return s;
}

async function shot(page: Page, name: string) {
  const dest = path.join(OUT, name);
  await page.screenshot({ path: dest, fullPage: false });
  console.log("wrote", dest);
  return dest;
}

async function newPage(browser: Browser, p: Profile) {
  const ctx = await browser.newContext({
    viewport: { width: p.width, height: p.height },
    deviceScaleFactor: p.scale,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
    userAgent: IOS_UA,
  });
  await ctx.addInitScript({
    content: `window.__KB_CONFIG = ${JSON.stringify({ keyboardPx: p.keyboard })};`,
  });
  await ctx.addInitScript({ path: EMULATOR });
  await ctx.addInitScript({
    content: `document.addEventListener("DOMContentLoaded", function () {
      var s = document.createElement("style");
      s.textContent = ".room-chrome-safe, .app-safe-top { height: calc(${p.safeTop}px + var(--safe-top-solid-extra) + var(--safe-top-fade)) !important; }";
      document.head.appendChild(s);
    });`,
  });
  return { ctx, page: await ctx.newPage() };
}

async function layoutReport(page: Page) {
  return page.evaluate(`(() => {
    const board = document.querySelector(".draft-board-table");
    const scroll = document.querySelector(".draft-board-scroll");
    const shell = document.querySelector(".app-shell");
    const composer = document.querySelector(".draft-composer-row");
    const cellTexts = [...document.querySelectorAll(".draft-board-cell-text")].map((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        text: (el.textContent || "").trim().slice(0, 48),
        w: Math.round(r.width),
        h: Math.round(r.height),
        overflowWrap: cs.overflowWrap,
        wordBreak: cs.wordBreak,
        hyphens: cs.hyphens,
        lineClamp: cs.webkitLineClamp || cs.lineClamp,
      };
    });
    const names = [...document.querySelectorAll(".draft-board-name")].map((el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return {
        text: (el.textContent || "").trim(),
        w: Math.round(r.width),
        h: Math.round(r.height),
        fs: parseFloat(cs.fontSize),
        overflowX: el.scrollWidth > el.clientWidth + 1,
        short: el.classList.contains("draft-board-name-short"),
      };
    });
    const boardBox = board ? board.getBoundingClientRect() : null;
    const scrollBox = scroll ? scroll.getBoundingClientRect() : null;
    const shellBox = shell ? shell.getBoundingClientRect() : null;
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const lastCat = board
      ? board.querySelector("thead th.draft-board-cat:last-child")?.getBoundingClientRect()
      : null;
    const playerRows = board
      ? board.querySelectorAll("tbody tr").length
      : 0;
    const rowActive = board
      ? !!board.querySelector("tbody tr.draft-board-row-active")
      : false;
    return {
      vw,
      vh,
      scrollY: window.scrollY,
      scrollHeight: document.documentElement.scrollHeight,
      bodyScrollHeight: document.body.scrollHeight,
      boardFitsViewport: boardBox
        ? boardBox.bottom <= vh + 1 && boardBox.right <= vw + 1
        : false,
      lastColFits: lastCat ? lastCat.right <= vw - 1 : false,
      playerRows,
      rowActive,
      board: boardBox
        ? {
            top: Math.round(boardBox.top),
            bottom: Math.round(boardBox.bottom),
            left: Math.round(boardBox.left),
            right: Math.round(boardBox.right),
            w: Math.round(boardBox.width),
            h: Math.round(boardBox.height),
          }
        : null,
      scroll: scrollBox
        ? {
            top: Math.round(scrollBox.top),
            bottom: Math.round(scrollBox.bottom),
            w: Math.round(scrollBox.width),
            h: Math.round(scrollBox.height),
            padL: scroll ? getComputedStyle(scroll).paddingLeft : null,
            padR: scroll ? getComputedStyle(scroll).paddingRight : null,
          }
        : null,
      shell: shellBox
        ? {
            h: Math.round(shellBox.height),
            scrollTop: shell.scrollTop,
            scrollHeight: shell.scrollHeight,
            clientHeight: shell.clientHeight,
          }
        : null,
      composer: composer
        ? (() => {
            const r = composer.getBoundingClientRect();
            return {
              top: Math.round(r.top),
              bottom: Math.round(r.bottom),
              h: Math.round(r.height),
            };
          })()
        : null,
      names,
      cellTexts,
      playerCount: names.length,
      playerRows,
      filledCells: cellTexts.filter((c) => c.text && !/^Pick \\d/.test(c.text)).length,
      emptyCells: cellTexts.filter((c) => /^Pick \\d/.test(c.text) || !c.text).length,
      midWordRisk: cellTexts.some((c) =>
        /^(Rave|Swall|Spide|Hors|Magp|Rabbi)$/.test(c.text),
      ),
    };
  })()`);
}

async function advanceBotsUntilLuke(
  bots: SmokeClient[],
  lukeId: string,
  minFilled: number,
) {
  const watcher = bots[0]!;
  let pickIdx = 0;
  for (let guard = 0; guard < 40; guard++) {
    if (watcher.state?.phase !== "DRAFT") return;
    const filled = watcher.state?.picks.length ?? 0;
    const turnId = watcher.draftTurnId();
    if (!turnId) return;
    if (turnId === lukeId && filled >= minFilled) return;
    if (turnId === lukeId) {
      // Leave Luke's turn for keyboard shots once we have enough board content.
      if (filled >= Math.max(4, minFilled - 2)) return;
      return;
    }
    const bot = bots.find((b) => b.youId === turnId);
    if (!bot) return;
    const before = watcher.state.picks.length;
    const text = REALISTIC_PICKS[pickIdx % REALISTIC_PICKS.length]!;
    pickIdx += 1;
    // Wait out the server stash/entry guard — instant lock_in is rejected.
    const started = watcher.state.draftTurnStartedAt ?? Date.now();
    const waitMs = started + RULES.draftTurnEntryGuardMs - Date.now();
    if (waitMs > 0) await sleep(waitMs + 40);
    bot.send({ type: "lock_in", text });
    await watcher.wait(
      () => (watcher.state?.picks.length ?? 0) > before,
      8000,
      "bot pick",
    );
    await sleep(140);
  }
}

async function startDraft(
  page: Page,
  bots: SmokeClient[],
  code: string,
  seatCount: number,
) {
  await page.goto(`${BASE}/room/${code}?name=Luke`);
  await page.locator('[data-diag="lobby-start"]').waitFor({ timeout: 30000 });

  const botCount = seatCount - 1;
  for (let i = 0; i < botCount; i++) {
    const name = EXTRA_BOT_NAMES[i] ?? `Bot${i + 1}`;
    const bot = new SmokeClient(
      PARTY,
      code,
      `${name.replace(/\s+/g, "").toLowerCase()}-${code}-${Math.random().toString(36).slice(2, 6)}`,
      name,
    );
    bots.push(bot);
    await bot.connect();
    await bot.join();
  }

  await page.locator('[data-diag="lobby-start"]:not([disabled])').waitFor({
    timeout: 20000,
  });
  await page.locator('[data-diag="lobby-start"]').click({ force: true });
  await bots[0]!.waitPhase("TOPIC_SELECTION", 30000);
  await page.locator(".topic-choice").first().waitFor({ timeout: 20000 });
  const topicId = bots[0]!.state!.topicOptions![0]!.id;
  for (const b of bots) b.send({ type: "vote_topic", topicId });
  // Luke votes in the UI (and again is fine if already on the topic).
  await page.locator(".topic-choice").first().click({ timeout: 15000 });
  await bots[0]!.waitPhase("DRAFT", 45000);
  await page.locator(".draft-board-table").waitFor({ timeout: 20000 });
  await page.locator("#selected-pick").waitFor({ timeout: 20000 });
  await sleep(450);

  const lukeId =
    bots[0]!.state?.players.find((pl) => pl.name === "Luke")?.id ?? "";

  await advanceBotsUntilLuke(bots, lukeId, Math.min(10, seatCount + 2));

  const watcher = bots[0]!;
  for (let guard = 0; guard < 20; guard++) {
    if (watcher.state?.phase !== "DRAFT") break;
    const turnId = watcher.draftTurnId();
    if (turnId === lukeId) break;
    const bot = bots.find((b) => b.youId === turnId);
    if (!bot) break;
    const before = watcher.state.picks.length;
    const text = REALISTIC_PICKS[(before + 3) % REALISTIC_PICKS.length]!;
    const started = watcher.state.draftTurnStartedAt ?? Date.now();
    const waitMs = started + RULES.draftTurnEntryGuardMs - Date.now();
    if (waitMs > 0) await sleep(waitMs + 40);
    bot.send({ type: "lock_in", text });
    await watcher.wait(
      () => (watcher.state?.picks.length ?? 0) > before,
      8000,
      "advance to luke",
    );
    await sleep(120);
  }
  await sleep(350);
  return lukeId;
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser =
    ENGINE === "webkit"
      ? await webkit.launch({ headless: true })
      : await chromium.launch({ headless: true });
  console.log("engine", ENGINE);
  const report: Record<string, unknown>[] = [];

  for (const seats of SEAT_COUNTS) {
    for (const p of PROFILES) {
      const { ctx, page } = await newPage(browser, p);
      const bots: SmokeClient[] = [];
      try {
        const code = roomCode();
        await startDraft(page, bots, code, seats);
        const closed = await layoutReport(page);
        const tag = `beans-${seats}p-draft-${p.name}`;
        await shot(page, `${tag}.png`);

        await page.tap("#selected-pick");
        await sleep(250);
        await page.evaluate(() => {
          (
            window as unknown as {
              __kbTest?: { paintKeyboard: (on: boolean) => void };
            }
          ).__kbTest?.paintKeyboard(true);
        });
        await sleep(200);
        await page.fill("#selected-pick", "Albatross");
        await sleep(250);
        const focused = await layoutReport(page);
        await shot(page, `${tag}-keyboard.png`);

        report.push({
          seats,
          profile: p.name,
          room: code,
          players: bots[0]?.state?.players.map((pl) => pl.name),
          picks: bots[0]?.state?.picks.map((pk) => pk.text),
          pickCount: bots[0]?.state?.picks.length ?? 0,
          closed,
          focused,
        });
        console.log(
          JSON.stringify(
            {
              seats,
              profile: p.name,
              players: (closed as { playerCount?: number }).playerCount,
              names: (closed as { names?: { text: string; fs: number }[] }).names?.map(
                (n) => `${n.text}@${n.fs}`,
              ),
              filled: (closed as { filledCells?: number }).filledCells,
              boardFits: (closed as { boardFitsViewport?: boolean }).boardFitsViewport,
              lastColFits: (closed as { lastColFits?: boolean }).lastColFits,
              playerRows: (closed as { playerRows?: number }).playerRows,
              rowActive: (closed as { rowActive?: boolean }).rowActive,
              midWordRisk: (closed as { midWordRisk?: boolean }).midWordRisk,
              boardH: (closed as { board?: { h?: number } }).board?.h,
              scrollY: (closed as { scrollY?: number }).scrollY,
            },
            null,
            2,
          ),
        );
      } finally {
        for (const b of bots) b.close();
        await ctx.close();
      }
    }
  }

  writeFileSync(
    path.join(OUT, "beans-np-draft-report.json"),
    JSON.stringify(report, null, 2),
  );
  await browser.close();
  console.log("done");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
