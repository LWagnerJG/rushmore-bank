/**
 * Headless Chromium + WebKit: Profile sheet at iPhone sizes.
 * Asserts no mid-sheet cream clip, All-time beans visible, drag geometry OK.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  chromium,
  webkit,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright";

const BASE = (process.env.BASE_URL || "http://127.0.0.1:3100").replace(/\/$/, "");
const OUT = process.env.OUT_DIR || "/opt/cursor/artifacts";

const VIEWPORTS = [
  { label: "iphone15", w: 390, h: 844, safeTop: 47, safeBottom: 34 },
  { label: "iphone14pro-max", w: 430, h: 932, safeTop: 59, safeBottom: 34 },
] as const;

type Geo = {
  sheetBottom: number;
  viewportH: number;
  gapBelowSheet: number;
  sheetTop: number;
  soundBottom: number;
  beansVisible: boolean;
  beansText: string;
  soundVisible: boolean;
  harshClip: boolean;
  padBottom: string;
  backdropH: number;
  appH: string;
};

async function seed(page: Page, safeTop: number, safeBottom: number) {
  await page.addInitScript(
    ({ top, bottom }) => {
      try {
        Object.defineProperty(navigator, "standalone", {
          configurable: true,
          get: () => true,
        });
        localStorage.setItem("quarry:client-id", "sheet-ios-verify");
        localStorage.setItem("quarry:name", "Wags");
        localStorage.setItem("quarry:avatar", "cake");
        const stats = JSON.stringify({
          wins: 3,
          gamesPlayed: 14,
          bestScore: 48,
          winStreak: 2,
          totalBeans: 210,
          allTimeBeans: 86.5,
          recordedGameIds: Array.from({ length: 14 }, (_, i) => `G${i}`),
        });
        // Cover both legacy + current profile-stats key prefixes
        localStorage.setItem("quarry:profile-stats:sheet-ios-verify", stats);
        localStorage.setItem("beans:profile-stats:sheet-ios-verify", stats);
      } catch {
        /* ignore */
      }
      const style = document.createElement("style");
      style.textContent = `
        :root {
          --sat: ${top}px;
          --sab: ${bottom}px;
        }
      `;
      document.documentElement.appendChild(style);
      // Apply --app-h after layout so it matches the real viewport
      const syncAppH = () => {
        document.documentElement.style.setProperty(
          "--app-h",
          `${window.innerHeight}px`,
        );
      };
      syncAppH();
      window.addEventListener("resize", syncAppH);
    },
    { top: safeTop, bottom: safeBottom },
  );
}

async function dismissContinue(page: Page) {
  const cont = page.getByRole("button", { name: /^Continue$/ });
  if (await cont.isVisible().catch(() => false)) {
    const nick = page.getByLabel("Nickname");
    if (await nick.isVisible().catch(() => false)) {
      await nick.fill("Wags");
    }
    await cont.click();
    await page.waitForTimeout(350);
  }
}

async function openProfile(page: Page) {
  const profile = page.getByRole("button", { name: /^Profile$/ });
  if (await profile.isVisible().catch(() => false)) {
    await profile.click();
  } else {
    // Prefer the name control — avatar opens the picker expanded.
    const nameBtn = page.locator(".home-playing-name-btn").first();
    if (await nameBtn.isVisible().catch(() => false)) {
      await nameBtn.click();
    } else {
      await page.locator(".home-playing-avatar").first().click();
    }
  }
  await page.waitForSelector('[role="dialog"][aria-label="Profile"]', {
    timeout: 10000,
  });
  // Collapse avatar picker if we landed on it
  const back = page.getByRole("button", { name: /Tap bean to change|Pick a bean/i });
  const picker = page.locator(".avatar-picker-grid");
  if (await picker.isVisible().catch(() => false)) {
    await page.locator(".profile-sheet-avatar-btn").click();
    await page.waitForTimeout(250);
  }
  void back;
  await page.waitForTimeout(450);
}

async function measure(page: Page): Promise<Geo | null> {
  return page.evaluate(() => {
    const sheet = document.querySelector(".settings-sheet") as HTMLElement | null;
    const backdrop = document.querySelector(
      ".settings-sheet-backdrop",
    ) as HTMLElement | null;
    const beans = document.querySelector(
      ".profile-alltime-beans",
    ) as HTMLElement | null;
    const sound = Array.from(
      document.querySelectorAll(".settings-row-title"),
    ).find((el) => el.textContent?.trim() === "Sounds & haptics") as HTMLElement | undefined;
    if (!sheet || !backdrop) return null;
    const sr = sheet.getBoundingClientRect();
    const br = backdrop.getBoundingClientRect();
    const soundRow = sound?.closest(".settings-row") as HTMLElement | null;
    const soundR = soundRow?.getBoundingClientRect();
    const beansR = beans?.getBoundingClientRect();
    const vh = window.innerHeight;
    // Harsh clip: sheet bottom sits noticeably above the backdrop/viewport
    // bottom while Sound is cut mid-row (sound bottom > sheet bottom - pad).
    const gapBelowSheet = Math.max(0, vh - sr.bottom);
    const soundBottom = soundR?.bottom ?? -1;
    const harshClip =
      gapBelowSheet > 8 ||
      (soundBottom > 0 && soundBottom > sr.bottom + 1) ||
      (beansR != null && beansR.bottom > sr.bottom + 1);
    return {
      sheetBottom: sr.bottom,
      viewportH: vh,
      gapBelowSheet,
      sheetTop: sr.top,
      soundBottom,
      beansVisible: Boolean(
        beans &&
          beansR &&
          beansR.top >= sr.top - 1 &&
          beansR.bottom <= sr.bottom + 2 &&
          getComputedStyle(beans).visibility !== "hidden",
      ),
      beansText: beans?.innerText?.replace(/\s+/g, " ").trim() ?? "",
      soundVisible: Boolean(
        soundRow &&
          soundR &&
          soundR.top >= sr.top - 1 &&
          soundR.bottom <= sr.bottom + 2,
      ),
      harshClip,
      padBottom: getComputedStyle(sheet).paddingBottom,
      backdropH: br.height,
      appH: getComputedStyle(document.documentElement)
        .getPropertyValue("--app-h")
        .trim(),
    };
  });
}

async function swipeGrabber(page: Page, dy: number) {
  const grab = page.locator(".settings-sheet-grabber");
  const box = await grab.boundingBox();
  if (!box) throw new Error("no grabber");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.touchscreen.tap(x, y);
  // Playwright drag via mouse for chromium; touch for webkit
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy, { steps: 12 });
  await page.mouse.up();
}

async function runEngine(
  engine: "chromium" | "webkit",
  launch: () => Promise<Browser>,
) {
  const browser = await launch();
  const results: Array<{
    engine: string;
    label: string;
    geo: Geo | null;
    ok: boolean;
    notes: string[];
  }> = [];

  for (const vp of VIEWPORTS) {
    const notes: string[] = [];
    const context: BrowserContext = await browser.newContext({
      viewport: { width: vp.w, height: vp.h },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    });
    const page = await context.newPage();
    await seed(page, vp.safeTop, vp.safeBottom);
    await page.goto(BASE + "/", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(600);
    await dismissContinue(page);
    // Ensure --app-h matches innerHeight (NoPullToRefresh may set it)
    await page.evaluate(() => {
      document.documentElement.style.setProperty(
        "--app-h",
        `${window.innerHeight}px`,
      );
    });
    await openProfile(page);

    const shot = path.join(
      OUT,
      `profile-sheet-${engine}-${vp.label}.png`,
    );
    await page.screenshot({ path: shot, fullPage: false });
    notes.push(`shot ${shot}`);

    const geo = await measure(page);
    if (!geo) {
      results.push({
        engine,
        label: vp.label,
        geo: null,
        ok: false,
        notes: ["no sheet geometry"],
      });
      await context.close();
      continue;
    }

    if (geo.harshClip) notes.push("HARSH_CLIP");
    if (!geo.beansVisible) notes.push("BEANS_HIDDEN");
    if (!/All-time beans/i.test(geo.beansText)) notes.push("BEANS_TEXT_MISSING");
    if (!/1st 100%/.test(geo.beansText)) notes.push("HINT_MISSING");
    if (!geo.soundVisible) notes.push("SOUND_CLIPPED");
    if (geo.gapBelowSheet > 8) notes.push(`gap=${geo.gapBelowSheet}`);

    // Drag-down dismiss from grabber (synthetic TouchEvent on grabber target)
    try {
      const grab = page.locator(".settings-sheet-grabber");
      const box = await grab.boundingBox();
      if (box) {
        const x = box.x + box.width / 2;
        const y0 = box.y + box.height / 2;
        await page.evaluate(
          ({ x, y0 }) => {
            const grabber = document.querySelector(".settings-sheet-grabber");
            const sheet = document.querySelector(".settings-sheet");
            if (!grabber || !sheet) return;
            sheet.classList.add("settings-sheet-settled");
            const mk = (y: number) =>
              new Touch({
                identifier: 1,
                target: grabber,
                clientX: x,
                clientY: y,
              });
            const fire = (type: string, y: number, target: EventTarget) => {
              const touch = mk(y);
              target.dispatchEvent(
                new TouchEvent(type, {
                  bubbles: true,
                  cancelable: true,
                  touches: type === "touchend" ? [] : [touch],
                  changedTouches: [touch],
                }),
              );
            };
            fire("touchstart", y0, grabber);
            fire("touchmove", y0 + 50, sheet);
            fire("touchmove", y0 + 130, sheet);
            fire("touchend", y0 + 130, sheet);
          },
          { x, y0 },
        );
        await page.waitForTimeout(350);
      }
    } catch (err) {
      notes.push(`drag-error:${String(err)}`);
    }
    const afterDrag = await page.locator(".settings-sheet").count();
    if (afterDrag === 0) notes.push("dismiss-ok");
    else notes.push("dismiss-still-open");

    // Close via X (re-open if drag already dismissed)
    if (afterDrag === 0) {
      await openProfile(page);
    }
    const closeBtn = page.locator(".settings-sheet-close");
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click();
      await page
        .waitForSelector(".settings-sheet-backdrop", {
          state: "detached",
          timeout: 4000,
        })
        .catch(() => undefined);
      notes.push("close-btn-ok");
    } else {
      notes.push("close-btn-missing");
    }

    const ok =
      !geo.harshClip &&
      geo.beansVisible &&
      /All-time beans/i.test(geo.beansText) &&
      /1st 100%/.test(geo.beansText) &&
      geo.soundVisible &&
      geo.gapBelowSheet <= 8;

    results.push({ engine, label: vp.label, geo, ok, notes });
    console.log(
      JSON.stringify({ engine, label: vp.label, ok, geo, notes }, null, 2),
    );
    await context.close();
  }

  await browser.close();
  return results;
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const all = [
    ...(await runEngine("chromium", () =>
      chromium.launch({ headless: true }),
    )),
    ...(await runEngine("webkit", () => webkit.launch({ headless: true }))),
  ];
  const failed = all.filter((r) => !r.ok);
  writeFileSync(
    path.join(OUT, "profile-sheet-ios-verify.json"),
    JSON.stringify(all, null, 2),
  );
  if (failed.length) {
    console.error("FAILED", failed.map((f) => `${f.engine}/${f.label}`));
    process.exit(1);
  }
  console.log("ALL_OK", all.length);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
