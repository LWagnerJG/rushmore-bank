import { describe, expect, it } from "vitest";
import {
  sanitizeScopeBoundary,
  scopeBoundaryLooksLikeAnswerHints,
} from "../scope-boundary";
import { TOPICS } from "../topics";

describe("scopeBoundary answer-hint guard", () => {
  it("flags classic letter-example dumps", () => {
    expect(
      scopeBoundaryLooksLikeAnswerHints(
        "Banana, baseball, bus — common B words.",
      ),
    ).toBe(true);
    expect(
      scopeBoundaryLooksLikeAnswerHints(
        "Sky, water, jeans, blueberries — anything commonly blue.",
      ),
    ).toBe(true);
    expect(
      scopeBoundaryLooksLikeAnswerHints(
        "Two things that famously go together (e.g. peanut butter & jelly).",
      ),
    ).toBe(true);
    expect(
      scopeBoundaryLooksLikeAnswerHints(
        "Pro basketball players only — any era, any team.",
      ),
    ).toBe(false);
  });

  it("rewrites letter-topic dumps to a safe subtitle", () => {
    const out = sanitizeScopeBoundary(
      "Things that start with B",
      "Banana, baseball, bus — common B words.",
    );
    expect(out.toLowerCase()).toContain("starts with b");
    expect(out.toLowerCase()).not.toContain("banana");
    expect(out.toLowerCase()).not.toContain("baseball");
  });

  it("rewrites color-topic dumps to a safe subtitle", () => {
    const out = sanitizeScopeBoundary(
      "Things that are yellow",
      "Bananas, school buses, the sun — anything commonly yellow.",
    );
    expect(out.toLowerCase()).toContain("yellow");
    expect(out.toLowerCase()).not.toContain("banana");
    expect(out.toLowerCase()).not.toContain("school bus");
  });

  it("strips e.g. clauses without inventing answers", () => {
    const out = sanitizeScopeBoundary(
      "Best food pairings",
      "Two things that famously go together (e.g. peanut butter & jelly).",
    );
    expect(out.toLowerCase()).not.toMatch(/peanut|jelly|e\.g\./);
    expect(out.length).toBeGreaterThan(8);
  });

  it("curated bank letter/color topics never leak example answers", () => {
    for (const t of TOPICS) {
      if (/start with [a-z]/i.test(t.text) || /things that are \w+/i.test(t.text)) {
        expect(scopeBoundaryLooksLikeAnswerHints(t.scopeBoundary)).toBe(false);
        expect(t.scopeBoundary).not.toMatch(/\be\.g\./i);
        expect(t.scopeBoundary).not.toMatch(/\bcommon [a-z] words?\b/i);
      }
    }
  });
});
