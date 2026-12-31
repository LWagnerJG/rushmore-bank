import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  isAlwaysQuietRaceError,
  isBenignRaceError,
  RACE_ERROR_SUPPRESS_MS,
} from "@/hooks/useGameRoom";
import { ERROR_TOAST_MS } from "@/components/ErrorToast";

const room = readFileSync(
  resolve(__dirname, "../../components/RoomClient.tsx"),
  "utf8",
);
const toast = readFileSync(
  resolve(__dirname, "../../components/ErrorToast.tsx"),
  "utf8",
);
const home = readFileSync(resolve(__dirname, "../../components/HomePage.tsx"), "utf8");
const css = readFileSync(resolve(__dirname, "../../app/globals.css"), "utf8");
const hook = readFileSync(
  resolve(__dirname, "../../hooks/useGameRoom.ts"),
  "utf8",
);

describe("error toast overlay", () => {
  it("auto-dismisses around 2.5s without a dismiss control", () => {
    expect(ERROR_TOAST_MS).toBe(2500);
    expect(toast).toMatch(/ERROR_TOAST_MS/);
    expect(toast).toMatch(/setTimeout/);
    expect(toast).not.toMatch(/>\s*dismiss\s*</i);
    expect(room).toMatch(/ErrorToast/);
    expect(room).not.toMatch(/>\s*dismiss\s*</);
  });

  it("overlays without pushing layout (fixed + opacity/transform only)", () => {
    const block = css.match(/\.error-toast\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(block).toMatch(/position:\s*fixed/);
    expect(block).toMatch(/color:\s*var\(--coral-ink\)/);
    expect(block).toMatch(/transition:[^;]*opacity/);
    expect(block).toMatch(/transition:[^;]*transform/);
    expect(block).not.toMatch(/blur\s*\(/);
    expect(block).not.toMatch(/border:/);
  });

  it("dedupes identical messages while visible", () => {
    expect(toast).toMatch(/shownRef\.current === error/);
    expect(hook).toMatch(/prev === next/);
  });

  it("suppresses benign race leftovers after a revision bump", () => {
    expect(isBenignRaceError("Not your turn")).toBe(true);
    expect(isBenignRaceError("Invalid topic")).toBe(true);
    expect(isBenignRaceError("Rounds locked")).toBe(false);
    expect(isBenignRaceError("Game over — play again")).toBe(true);
    expect(RACE_ERROR_SUPPRESS_MS).toBeGreaterThanOrEqual(800);
    expect(hook).toMatch(/suppressRaceUntilRef/);
    expect(hook).toMatch(/isBenignRaceError/);
  });

  it("does not always-quiet Invalid topic (only revision-window)", () => {
    expect(isAlwaysQuietRaceError("Invalid topic")).toBe(false);
  });

  it("always quiets dice-table race rejects (no revision-bump window)", () => {
    expect(isBenignRaceError("Not your roll")).toBe(true);
    expect(isBenignRaceError("Not ready to roll")).toBe(true);
    expect(isBenignRaceError("Roll already committed — wait for settle")).toBe(
      true,
    );
    expect(isAlwaysQuietRaceError("Not your roll")).toBe(true);
    expect(isAlwaysQuietRaceError("Not ready to roll")).toBe(true);
    expect(
      isAlwaysQuietRaceError("Roll already committed — wait for settle"),
    ).toBe(true);
    expect(isAlwaysQuietRaceError("Not your turn")).toBe(false);
    expect(isAlwaysQuietRaceError("Wrong phase")).toBe(false);
    expect(isBenignRaceError("Turn just started")).toBe(true);
    expect(isAlwaysQuietRaceError("Turn just started")).toBe(true);
    expect(hook).toMatch(/isAlwaysQuietRaceError/);
  });
});

describe("results score surface", () => {
  it("hides PlayerRail on ROUND_RESULTS and GAME_RESULTS — list is the only score", () => {
    expect(room).toMatch(/phase !== "ROUND_RESULTS"/);
    expect(room).toMatch(/phase !== "GAME_RESULTS"/);
    expect(room).toMatch(/PlayerRail/);
  });
});

describe("Home hydration", () => {
  it("reads admin/diag via useSyncExternalStore (no window in useState)", () => {
    expect(home).toMatch(/useSyncExternalStore/);
    expect(home).toMatch(/getAdminServerSnapshot|return false/);
    expect(home).not.toMatch(
      /useState\(\(\)\s*=>\s*\{[\s\S]*sessionStorage/,
    );
    expect(home).not.toMatch(
      /useState\(\(\)\s*=>\s*[\s\S]*URLSearchParams/,
    );
  });
});
