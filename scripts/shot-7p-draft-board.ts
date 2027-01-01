/**
 * Capture the draft board with 7 players at iPhone sizes (closed + keyboard).
 * Read-only playtest — does not change app code.
 *
 *   BASE_URL=http://127.0.0.1:3000 PARTY_HOST=127.0.0.1:8787 \
 *     npx tsx scripts/shot-7p-draft-board.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { webkit, type Browser, type Page } from "playwright";
import { SmokeClient, sleep } from "./smoke-lib";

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

const PROFILES: Profile[] = [
  { name: "390x844", width: 390, height: 844, scale: 3, safeTop: 47, keyboard: 380 },
  { name: "375x667", width: 375, height: 667, scale: 2, safeTop: 20, keyboard: 304 },
];

const BOT_NAMES = [
  "Sam",
  "Ava",
  "Christopher",
  "Montgomery",
  "Genevieve",
  "Max",
];

const REALISTIC_PICKS = [
  "Beyoncé",
  "The Weeknd",
  "Taylor Swift",
  "Empire State of Mind",
  "Bruno Mars",
  "Lady Gaga & Bradley Cooper",
  "Billie Eilish",
  "Drake",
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
    const shell = document.querySelector(".app-shell");
    const composer = document.querySelector(".draft-composer-row");
    const cells = [...document.querySelectorAll(".draft-board-cell")].map((el) => {
      const r = el.getBoundingClientRect();
      const text = (el.textContent || "").trim();
      return {
        text: text.slice(0, 40),
        w: Math.round(r.width),
        h: Math.round(r.height),
        overflowX: el.scrollWidth > el.clientWidth + 1,
        overflowY: el.scrollHeight > el.clientHeight + 1,
      };
    });
    const names = [...document.querySelectorAll(".draft-board-name")].map((el) => {
      const r = el.getBoundingClientRect();
      return {
        text: (el.textContent || "").trim(),
        w: Math.round(r.width),
        h: Math.round(r.height),
        overflowX: el.scrollWidth > el.clientWidth + 1,
      };
    });
    const boardBox = board ? board.getBoundingClientRect() : null;
    const shellBox = shell ? shell.getBoundingClientRect() : null;
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    return {
      vw,
      vh,
      scrollY: window.scrollY,
      scrollHeight: document.documentElement.scrollHeight,
      bodyScrollHeight: document.body.scrollHeight,
      boardFitsViewport: boardBox
        ? boardBox.bottom <= vh + 1 && boardBox.right <= vw + 1
        : false,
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
      cells,
      playerCount: names.length,
      filledCells: cells.filter((c) => c.text && !/^Pick \\d/.test(c.text)).length,
      emptyCells: cells.filter((c) => /^Pick \\d/.test(c.text) || !c.text).length,
    };
  })()`);
}

async function fillSomePicks(bots: SmokeClient[], lukeId: string, targetFilled: number) {
  const watcher = bots[0]!;
  let pickIdx = 0;
  for (let guard = 0; guard < 24; guard++) {
    const filled = watcher.state?.picks.length ?? 0;
    if (filled >= targetFilled) return;
    if (watcher.state?.phase !== "DRAFT") return;
    const turnId = watcher.draftTurnId();
    if (!turnId) return;
    // Leave Luke's turn open so the composer/keyboard shots make sense.
    if (turnId === lukeId) {
      // If Luke is up too early, have him lock a short pick once so bots continue,
      // but stop once we have enough filled picks and Luke is next.
      if (filled >= Math.max(4, targetFilled - 2)) return;
      // Skip locking as Luke from bots — wait isn't possible. Advance by locking via page later if needed.
      // Instead, temporarily lock via a synthetic: find any bot? Luke is the page player.
      // Use one more bot pick path only when not Luke.
      return;
    }
    const bot = bots.find((b) => b.youId === turnId);
    if (!bot) return;
    const before = watcher.state.picks.length;
    const text = REALISTIC_PICKS[pickIdx % REALISTIC_PICKS.length]!;
    pickIdx += 1;
    bot.send({ type: "lock_in", text });
    await watcher.wait(
      () => (watcher.state?.picks.length ?? 0) > before,
      5000,
      "bot pick",
    );
    await sleep(180);
  }
}

async function startSevenPlayerDraft(page: Page, bots: SmokeClient[], code: string) {
  await page.goto(`${BASE}/room/${code}?name=Luke`);
  await page.locator('[data-diag="lobby-start"]').waitFor({ timeout: 30000 });
  for (const name of BOT_NAMES) {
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
  const topicId = bots[0]!.state!.topicOptions![0]!.id;
  for (const b of bots) b.send({ type: "vote_topic", topicId });
  await page.locator(".topic-choice").first().click();
  await bots[0]!.waitPhase("DRAFT");
  await page.locator("#selected-pick").waitFor({ timeout: 20000 });
  await sleep(500);

  const lukeId =
    bots[0]!.state?.players.find((pl) => pl.name === "Luke")?.id ?? "";

  // Fill ~8–10 picks so board shows filled + empty cells; prefer stopping on Luke's turn.
  await fillSomePicks(bots, lukeId, 9);

  // If still not Luke's turn, keep advancing bots (and skip if Luke) until Luke or enough filled.
  const watcher = bots[0]!;
  for (let guard = 0; guard < 16; guard++) {
    if (watcher.state?.phase !== "DRAFT") break;
    const turnId = watcher.draftTurnId();
    if (turnId === lukeId) break;
    const bot = bots.find((b) => b.youId === turnId);
    if (!bot) break;
    const before = watcher.state.picks.length;
    const text = REALISTIC_PICKS[(before + 3) % REALISTIC_PICKS.length]!;
    bot.send({ type: "lock_in", text });
    await watcher.wait(
      () => (watcher.state?.picks.length ?? 0) > before,
      5000,
      "advance to luke",
    );
    await sleep(160);
  }
  await sleep(400);
  return lukeId;
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await webkit.launch({ headless: true });
  const report: Record<string, unknown>[] = [];

  for (const p of PROFILES) {
    const { ctx, page } = await newPage(browser, p);
    const bots: SmokeClient[] = [];
    try {
      const code = roomCode();
      await startSevenPlayerDraft(page, bots, code);
      const closed = await layoutReport(page);
      await shot(page, `beans-7p-draft-${p.name}.png`);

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
      await page.fill("#selected-pick", "Empire State of Mind");
      await sleep(250);
      const focused = await layoutReport(page);
      await shot(page, `beans-7p-draft-keyboard-${p.name}.png`);

      report.push({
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
            profile: p.name,
            players: (closed as { playerCount?: number }).playerCount,
            filled: (closed as { filledCells?: number }).filledCells,
            empty: (closed as { emptyCells?: number }).emptyCells,
            scrollY: (closed as { scrollY?: number }).scrollY,
            boardFits: (closed as { boardFitsViewport?: boolean }).boardFitsViewport,
            scrollHeight: (closed as { scrollHeight?: number }).scrollHeight,
            vh: (closed as { vh?: number }).vh,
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

  writeFileSync(path.join(OUT, "beans-7p-draft-report.json"), JSON.stringify(report, null, 2));
  await browser.close();
  console.log("done");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
