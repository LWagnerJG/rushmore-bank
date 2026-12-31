/**
 * Ranked AI honorable mentions — stored server-side, revealed after voting.
 */
import { normalizePick } from "./types";

export const HONORABLE_MENTIONS_MAX = 10;
export const HONORABLE_MENTIONS_SHOW = 8;

function stripArticles(text: string): string {
  return text.replace(/^(the|a|an)\s+/i, "").trim();
}

function compactPick(text: string): string {
  return stripArticles(normalizePick(text)).replace(/[^a-z0-9\s]/g, "");
}

/** Case-insensitive + light fuzzy (articles, punctuation, containment). */
export function picksMatchFuzzy(a: string, b: string): boolean {
  const na = compactPick(a);
  const nb = compactPick(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 3 && nb.length >= 3) {
    if (na.includes(nb) || nb.includes(na)) return true;
  }
  return false;
}

export function cleanHonorableMentions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value.slice(0, HONORABLE_MENTIONS_MAX + 4)) {
    if (typeof item !== "string") continue;
    const text = item.trim().replace(/\s+/g, " ");
    const key = normalizePick(text);
    if (!text || text.length > 48 || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= HONORABLE_MENTIONS_MAX) break;
  }
  return out;
}

/**
 * Force-ranked list minus anything players already drafted.
 * Preserves AI order (best-first).
 */
export function filterHonorableMentions(
  ranked: string[],
  drafted: string[],
  limit = HONORABLE_MENTIONS_SHOW,
): string[] {
  const out: string[] = [];
  for (const candidate of ranked) {
    if (drafted.some((pick) => picksMatchFuzzy(pick, candidate))) continue;
    out.push(candidate);
    if (out.length >= limit) break;
  }
  return out;
}
