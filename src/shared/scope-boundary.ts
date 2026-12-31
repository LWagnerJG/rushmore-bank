/**
 * Topic subtitle (scopeBoundary) must never leak draft answers.
 * Letter/color prompts historically listed example words; strip those.
 */

const LETTER_TOPIC =
  /\b(?:things|words|names|answers)\s+that\s+start\s+with\s+([a-z])\b/i;
const COLOR_TOPIC =
  /\bthings\s+that\s+are\s+(blue|red|green|yellow|orange|purple|pink|black|white|brown|gray|grey|gold|silver)\b/i;

/** Concrete example dumps like "Banana, baseball, bus — common B words." */
const EXAMPLE_DUMP =
  /^[A-Za-z][A-Za-z0-9'&.\-\s]{0,40}(?:,\s*[A-Za-z][A-Za-z0-9'&.\-\s]{0,40}){1,6}\s*[—–-]\s*.+/;

/**
 * "e.g. peanut butter & jelly" / "for example: …" answer giveaways.
 * Avoid `\b` after `e.g.` — the trailing period is non-word, so `\b` never
 * matches before a space/paren.
 */
const EXAMPLE_CLAUSE =
  /(?:\([^)]*\be\.g\.[^)]*\)|\be\.g\.[^.;]{0,80}|\beg\.[^.;]{0,80}|\bfor example\b[^.;]{0,80}|\bsuch as\b[^.;]{0,80})/gi;

export function scopeBoundaryLooksLikeAnswerHints(boundary: string): boolean {
  const text = boundary.trim();
  if (!text) return false;
  if (EXAMPLE_CLAUSE.test(text)) {
    EXAMPLE_CLAUSE.lastIndex = 0;
    return true;
  }
  EXAMPLE_CLAUSE.lastIndex = 0;
  if (EXAMPLE_DUMP.test(text)) return true;
  if (/\bcommon\s+[a-z]\s+words?\b/i.test(text)) return true;
  if (/\banything\s+commonly\s+\w+\b/i.test(text) && /,/.test(text)) {
    return true;
  }
  return false;
}

function safeLetterBoundary(letter: string): string {
  const L = letter.toUpperCase();
  return `Any everyday thing whose name starts with ${L}. No example answers.`;
}

function safeColorBoundary(color: string): string {
  return `Anything commonly ${color.toLowerCase()} — objects, nature, or brands. No example answers.`;
}

/**
 * Deterministic, cheap guard. Prefer fixing curated copy; this catches
 * regressions and strips e.g./example clauses from custom-ish boundaries.
 */
export function sanitizeScopeBoundary(
  topicText: string,
  scopeBoundary: string,
): string {
  const topic = topicText.trim();
  let boundary = scopeBoundary.trim().replace(/\s+/g, " ");
  if (!boundary) return boundary;

  const letter = topic.match(LETTER_TOPIC)?.[1];
  if (letter) {
    if (
      scopeBoundaryLooksLikeAnswerHints(boundary) ||
      new RegExp(`\\bcommon\\s+${letter}\\s+words?\\b`, "i").test(boundary) ||
      EXAMPLE_DUMP.test(boundary)
    ) {
      return safeLetterBoundary(letter);
    }
  }

  const color = topic.match(COLOR_TOPIC)?.[1];
  if (color) {
    if (scopeBoundaryLooksLikeAnswerHints(boundary) || EXAMPLE_DUMP.test(boundary)) {
      return safeColorBoundary(color);
    }
  }

  const stripped = boundary
    .replace(EXAMPLE_CLAUSE, "")
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;])/g, "$1")
    .trim();

  if (stripped.length >= 8) return stripped;
  if (letter) return safeLetterBoundary(letter);
  if (color) return safeColorBoundary(color);
  return boundary;
}
