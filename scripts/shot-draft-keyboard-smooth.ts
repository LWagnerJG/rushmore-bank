/**
 * Capture before / mid / after frames + a short video of the 10-player
 * draft board tracking a real-feeling keyboard slide (~280ms up, then down).
 *
 *   NEXT_PUBLIC_PARTYKIT_HOST=127.0.0.1:8787 npm run dev
 *   BASE_URL=http://127.0.0.1:3000 PARTY_HOST=127.0.0.1:8787 \
 *     npx tsx scripts/shot-draft-keyboard-smooth.ts
 */
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "playwright";
import { SmokeClient, sleep } from "./smoke-lib";
import { RULES } from "../src/shared/rules";

const BASE = (process.env.BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const PARTY = process.env.PARTY_HOST || "127.0.0.1:8787";
const OUT = process.env.OUT_DIR || "/opt/cursor/artifacts";
const EMULATOR = path.resolve(__dirname, "ios-keyboard-emulator.js");
const IOS_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

/** ~300ms iOS-like slide: 15 steps × 20ms. */
const KB_STEPS = 15;
const KB_STEP_MS = 20;
const KB_MS = KB_STEPS * KB_STEP_MS;

const PROFILE = {
  name: "390x844",
  width: 390,
  height: 844,
  scale: 3,
  safeTop: 47,
  keyboard: 380,
};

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

const REALISTIC_PICKS = [
  "Raven",
  "Swallow",
  "Spider",
  "Horse",
  "Magpie",
  "Rabbit",
  "Albatross",
  "Black-and-white warbler",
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

async function cellH(page: Page) {
  return page.evaluate(() => {
    const board = document.querySelector(".draft-board") as HTMLElement | null;
    if (!board) return null;
    const raw = getComputedStyle(board).getPropertyValue("--draft-cell-h");
    return parseFloat(raw);
  });
}

async function boardReport(page: Page) {
  return page.evaluate(`(() => {
    const board = document.querySelector(".draft-board-table");
    const root = document.querySelector(".draft-board");
    const box = board ? board.getBoundingClientRect() : null;
    const vh = window.visualViewport?.height ?? window.innerHeight;
    const vvTop = window.visualViewport?.offsetTop ?? 0;
    const names = [...document.querySelectorAll(".draft-board-name")].map((el) =>
      (el.textContent || "").trim(),
    );
    const cellFs = root
      ? parseFloat(getComputedStyle(root).getPropertyValue("--draft-cell-fs"))
      : null;
    const nameColW = root
      ? parseFloat(getComputedStyle(root).getPropertyValue("--draft-name-col-w"))
      : null;
    return {
      smooth: root ? root.hasAttribute("data-draft-fit-smooth") : false,
      cellH: root
        ? parseFloat(getComputedStyle(root).getPropertyValue("--draft-cell-h"))
        : null,
      cellFs,
      nameColW,
      names,
      lastName: names.length ? names[names.length - 1] : null,
      rows: board ? board.querySelectorAll("tbody tr").length : 0,
      boardBottom: box ? Math.round(box.bottom) : null,
      vvBottom: Math.round(vvTop + vh),
      kbPx: Math.round(window.innerHeight - vh),
      fits: box ? box.bottom <= vvTop + vh + 1 : false,
    };
  })()`);
}

/** Keep the painted keyboard bar in sync for every anim frame. */
async function startPaintLoop(page: Page) {
  // String form — tsx must not inject helpers into the browser bundle.
  await page.evaluate(`(() => {
    var w = window;
    if (w.__kbPaintLoop) cancelAnimationFrame(w.__kbPaintLoop);
    function tick() {
      var st = w.__kbTest && w.__kbTest.state ? w.__kbTest.state() : { kb: 0 };
      if (w.__kbTest && w.__kbTest.paintKeyboard) {
        w.__kbTest.paintKeyboard(st.kb > 0.5);
      }
      w.__kbPaintLoop = requestAnimationFrame(tick);
    }
    w.__kbPaintLoop = requestAnimationFrame(tick);
  })()`);
}

async function stopPaintLoop(page: Page) {
  await page.evaluate(`(() => {
    var w = window;
    if (w.__kbPaintLoop) cancelAnimationFrame(w.__kbPaintLoop);
    w.__kbPaintLoop = undefined;
    if (w.__kbTest && w.__kbTest.paintKeyboard) w.__kbTest.paintKeyboard(false);
  })()`);
}

async function waitKbSettled(page: Page, open: boolean, timeoutMs = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const st = (await page.evaluate(`(() => {
      var w = window;
      return w.__kbTest && w.__kbTest.state
        ? w.__kbTest.state()
        : { open: false, settled: true, kb: 0 };
    })()`)) as { open: boolean; settled: boolean; kb: number };
    if (st.settled && st.open === open) return st;
    await sleep(16);
  }
  return page.evaluate(`(() => {
    var w = window;
    return w.__kbTest && w.__kbTest.state
      ? w.__kbTest.state()
      : { open: false, settled: true, kb: 0 };
  })()`) as Promise<{ open: boolean; settled: boolean; kb: number }>;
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
      if (filled >= Math.max(4, minFilled - 2)) return;
      return;
    }
    const bot = bots.find((b) => b.youId === turnId);
    if (!bot) return;
    const before = watcher.state.picks.length;
    const text = REALISTIC_PICKS[pickIdx % REALISTIC_PICKS.length]!;
    pickIdx += 1;
    const started = watcher.state.draftTurnStartedAt ?? Date.now();
    const waitMs = started + RULES.draftTurnEntryGuardMs - Date.now();
    if (waitMs > 0) await sleep(waitMs + 40);
    bot.send({ type: "lock_in", text });
    await watcher.wait(
      () => (watcher.state?.picks.length ?? 0) > before,
      8000,
      "bot pick",
    );
    await sleep(120);
  }
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({
    viewport: { width: PROFILE.width, height: PROFILE.height },
    deviceScaleFactor: PROFILE.scale,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
    userAgent: IOS_UA,
    recordVideo: {
      dir: OUT,
      size: { width: PROFILE.width, height: PROFILE.height },
    },
  });
  await ctx.addInitScript({
    content: `window.__KB_CONFIG = ${JSON.stringify({
      keyboardPx: PROFILE.keyboard,
      steps: KB_STEPS,
      stepMs: KB_STEP_MS,
    })};`,
  });
  await ctx.addInitScript({ path: EMULATOR });
  await ctx.addInitScript({
    content: `document.addEventListener("DOMContentLoaded", function () {
      var s = document.createElement("style");
      s.textContent = ".room-chrome-safe, .app-safe-top { height: calc(${PROFILE.safeTop}px + var(--safe-top-solid-extra) + var(--safe-top-fade)) !important; }";
      document.head.appendChild(s);
    });`,
  });
  const page = await ctx.newPage();
  const bots: SmokeClient[] = [];
  const report: Record<string, unknown> = { kbMs: KB_MS };

  try {
    const code = roomCode();
    await page.goto(`${BASE}/room/${code}?name=Luke`);
    await page.locator('[data-diag="lobby-start"]').waitFor({ timeout: 30000 });

    for (let i = 0; i < 9; i++) {
      const name = EXTRA_BOT_NAMES[i] ?? `Bot${i + 1}`;
      const bot = new SmokeClient(
        PARTY,
        code,
        `${name.replace(/\s+/g, "").toLowerCase()}-${code}-${i}-${Date.now().toString(36)}`,
        name,
      );
      bots.push(bot);
      await bot.connect();
      await bot.join();
      await sleep(40);
    }

    await page.locator('[data-diag="lobby-start"]:not([disabled])').waitFor({
      timeout: 20000,
    });
    await page.locator('[data-diag="lobby-start"]').click({ force: true });
    await bots[0]!.waitPhase("TOPIC_SELECTION", 30000);
    await page.locator(".topic-choice").first().waitFor({ timeout: 20000 });
    const topicId = bots[0]!.state!.topicOptions![0]!.id;
    for (const b of bots) b.send({ type: "vote_topic", topicId });
    await page.locator(".topic-choice").first().click({ timeout: 15000 });
    await bots[0]!.waitPhase("DRAFT", 45000);
    await page.locator(".draft-board-table").waitFor({ timeout: 20000 });
    await page.locator("#selected-pick").waitFor({ timeout: 20000 });

    const lukeId =
      bots[0]!.state?.players.find((pl) => pl.name === "Luke")?.id ?? "";
    await advanceBotsUntilLuke(bots, lukeId, 8);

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
      await sleep(100);
    }
    await sleep(400);

    const before = await boardReport(page);
    const beforeH = await cellH(page);
    await shot(page, "beans-10p-kb-smooth-before.png");

    await startPaintLoop(page);
    // Focus opens the emulated keyboard — slides over KB_MS with vv resize steps.
    await page.tap("#selected-pick");

    // Mid-slide frame (~half of the 280ms open).
    await sleep(Math.round(KB_MS * 0.45));
    const mid = await boardReport(page);
    const midH = await cellH(page);
    await shot(page, "beans-10p-kb-smooth-mid.png");

    await waitKbSettled(page, true, KB_MS + 800);
    await sleep(120);
    const afterOpen = await boardReport(page);
    const afterOpenH = await cellH(page);
    await shot(page, "beans-10p-kb-smooth-after.png");

    // Hold open briefly so the clip shows the settled compressed board.
    await sleep(450);

    // Blur closes the keyboard — slide down; board eases taller.
    await page.evaluate(`(() => {
      var el = document.getElementById("selected-pick");
      if (el && el.blur) el.blur();
    })()`);
    // Sample mid-close while the painted bar is still sliding down.
    await sleep(Math.round(KB_MS * 0.4));
    const midClose = await boardReport(page);
    await shot(page, "beans-10p-kb-smooth-mid-close.png");
    await waitKbSettled(page, false, KB_MS + 800);
    await sleep(280);
    const afterClose = await boardReport(page);
    const afterCloseH = await cellH(page);
    await shot(page, "beans-10p-kb-smooth-closed.png");

    await stopPaintLoop(page);

    report.room = code;
    report.before = { ...before, cellH: beforeH };
    report.mid = { ...mid, cellH: midH };
    report.afterOpen = { ...afterOpen, cellH: afterOpenH };
    report.midClose = midClose;
    report.afterClose = { ...afterClose, cellH: afterCloseH };
    report.shrank =
      typeof beforeH === "number" &&
      typeof afterOpenH === "number" &&
      afterOpenH < beforeH - 1;
    report.midBetween =
      typeof beforeH === "number" &&
      typeof midH === "number" &&
      typeof afterOpenH === "number" &&
      midH < beforeH - 0.5 &&
      midH > afterOpenH + 0.5;
    report.nameStable =
      (before as { lastName?: string }).lastName != null &&
      (before as { lastName?: string }).lastName ===
        (afterOpen as { lastName?: string }).lastName;
    // Type may shrink uniformly with row height; must not grow, and name col stays.
    report.typeUniform =
      (before as { cellFs?: number }).cellFs != null &&
      ((afterOpen as { cellFs?: number }).cellFs ?? 99) <=
        ((before as { cellFs?: number }).cellFs ?? 0) + 0.05;
    report.nameColStable =
      (before as { nameColW?: number }).nameColW != null &&
      Math.abs(
        ((before as { nameColW?: number }).nameColW ?? 0) -
          ((afterOpen as { nameColW?: number }).nameColW ?? 0),
      ) < 0.5;

    console.log(JSON.stringify(report, null, 2));
    writeFileSync(
      path.join(OUT, "beans-10p-kb-smooth-report.json"),
      JSON.stringify(report, null, 2),
    );
  } finally {
    for (const b of bots) b.close();
    try {
      await stopPaintLoop(page);
    } catch {
      /* ignore */
    }
    const video = page.video();
    await ctx.close();
    await browser.close();
    if (video) {
      const src = await video.path();
      const dest = path.join(OUT, "beans-10p-kb-smooth-open.webm");
      try {
        copyFileSync(src, dest);
        console.log("wrote", dest);
      } catch (err) {
        console.warn("video copy failed", err);
      }
    }
  }
  console.log("done");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
