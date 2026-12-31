import { vi } from "vitest";
import { RULES } from "../src/shared/rules";

type DraftLockServer = {
  state: {
    draftTurnStartedAt: number | null;
  };
  handleLockIn: (id: string, text: string) => Promise<void>;
  currentDraftPlayerId: () => string | null;
};

/**
 * Advance fake timers past the stash/entry guard, then lock in.
 * Keeps existing draft flow tests honest without sprinkling +900ms everywhere.
 */
export async function lockInPastGuard(
  server: DraftLockServer,
  id: string,
  text: string,
): Promise<void> {
  const started = server.state.draftTurnStartedAt;
  if (started != null) {
    const openAt = started + RULES.draftTurnEntryGuardMs;
    if (Date.now() < openAt) vi.setSystemTime(openAt);
  }
  await server.handleLockIn(id, text);
}

/** Lock the current seat once the entry guard has opened. */
export async function lockCurrentPastGuard(
  server: DraftLockServer,
  text: string,
): Promise<string> {
  const id = server.currentDraftPlayerId();
  if (!id) throw new Error("no current draft seat");
  await lockInPastGuard(server, id, text);
  return id;
}
