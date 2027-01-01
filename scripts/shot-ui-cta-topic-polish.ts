/**
 * Before/after-style screenshots for lobby Start CTA + Topic polish.
 * Captures 390×844 and 375×667 with 7 players on topic.
 *
 *   BASE_URL=http://127.0.0.1:3000 PARTY_HOST=127.0.0.1:8787 \
 *     npx tsx scripts/shot-ui-cta-topic-polish.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium, webkit, type Browser, type Page } from "playwright";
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
  { name: "390x844", width: 390, height: 844, scale: 3, safeTop: 47, keyboard: 336 },
  { name: "375x667", width: 375, height: 667, scale: 2, safeTop: 20, keyboard: 290 },
];

const BOTS = ["Sam", "Ava", "Kai", "Remy", "Christopher", "Genevieve"];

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

async function ctaMetrics(page: Page) {
  return page.evaluate(`(() => {
    const btn = document.querySelector('[data-diag="lobby-start"]');
    if (!btn) return { missing: true };
    const r = btn.getBoundingClientRect();
    const cs = getComputedStyle(btn);
    const label = (btn.textContent || "").trim();
    const span = btn.querySelector("span");
    return {
      label,
      hasSpan: !!span,
      borderRadius: cs.borderRadius,
      overflow: cs.overflow,
      width: Math.round(r.width),
      height: Math.round(r.height),
      left: Math.round(r.left),
      right: Math.round(r.right),
      vw: window.innerWidth,
      labelVisible: label.length > 0 && !(cs.color === cs.backgroundColor),
    };
  })()`);
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  let browser: Browser;
  try {
    browser = await webkit.launch({ headless: true });
  } catch {
    browser = await chromium.launch({ headless: true });
  }
  const report: Record<string, unknown>[] = [];

  for (const p of PROFILES) {
    const { ctx, page } = await newPage(browser, p);
    const bots: SmokeClient[] = [];
    try {
      const code = roomCode();
      await page.goto(`${BASE}/room/${code}?name=Luke`);
      await page.locator('[data-diag="lobby-start"]').waitFor({ timeout: 30000 });

      for (const name of BOTS) {
        const bot = new SmokeClient(
          PARTY,
          code,
          `${name.toLowerCase()}-${code}-${Math.random().toString(36).slice(2, 5)}`,
          name,
        );
        bots.push(bot);
        await bot.connect();
        await bot.join();
      }
      await page.locator('[data-diag="lobby-start"]:not([disabled])').waitFor({
        timeout: 20000,
      });
      await sleep(400);
      await shot(page, `after-lobby-start-cta-${p.name}.png`);
      const cta = await ctaMetrics(page);
      console.log("cta", p.name, cta);

      await page.locator('[data-diag="lobby-start"]').click({ force: true });
      await bots[0]!.waitPhase("TOPIC_SELECTION", 30000);
      await page.locator(".topic-title").waitFor({ timeout: 30000 });
      await page.locator(".topic-choice").first().waitFor({ timeout: 30000 });
      await sleep(600);

      // Cast a couple votes so the board shows vote labels + waiting line
      const topicId = bots[0]!.state!.topicOptions![0]!.id;
      bots[0]!.send({ type: "vote_topic", topicId });
      bots[1]!.send({ type: "vote_topic", topicId });
      await sleep(300);
      await page.locator(".topic-choice").nth(1).click();
      await sleep(500);

      await shot(page, `after-topic-7p-${p.name}.png`);

      // Open options to show AI chip context
      const opt = page.locator(".topic-options-toggle");
      if (await opt.count()) {
        await opt.click();
        await sleep(300);
        await shot(page, `after-topic-options-7p-${p.name}.png`);
      }

      report.push({
        profile: p.name,
        room: code,
        players: bots[0]?.state?.players.map((pl) => pl.name),
        cta,
      });
    } finally {
      for (const b of bots) b.close();
      await ctx.close();
    }
  }

  writeFileSync(
    path.join(OUT, "ui-cta-topic-polish-report.json"),
    JSON.stringify(report, null, 2),
  );
  await browser.close();
  console.log("done");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
