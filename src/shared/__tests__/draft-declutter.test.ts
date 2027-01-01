import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(resolve(__dirname, rel), "utf8");
const draft = read("../../components/DraftPanel.tsx");
const board = read("../../components/DraftBoard.tsx");
const room = read("../../components/RoomClient.tsx");
const css = read("../../app/globals.css");

function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return (
    css.match(new RegExp(`(^|\\n)${escaped}\\s*\\{[\\s\\S]*?\\n\\}`))?.[0] ??
    ""
  );
}

describe("draft declutter (Luke iPhone DRAFT pass)", () => {
  it("hides PlayerRail during DRAFT/CORRECTION — board rows are the roster", () => {
    expect(room).toMatch(/phase !== "DRAFT"/);
    expect(room).toMatch(/phase !== "CORRECTION"/);
    expect(board).toMatch(/draft-board-player/);
    expect(board).toMatch(/draft-board-rows/);
  });

  it("uses one soft composer surface — inset Lock in, no double borders", () => {
    expect(draft).toMatch(/className="draft-pick-input"/);
    expect(draft).not.toMatch(/className="field draft-pick-input"/);
    const composer = rule(".draft-composer");
    expect(composer).toMatch(/box-shadow:\s*none/);
    // Cream fill while sticky so Lock in stays readable over the board.
    expect(composer).toMatch(/background:\s*var\(--bg\)/);
    expect(composer).toMatch(/position:\s*sticky/);
    expect(composer).toMatch(/border:\s*none/);
    const row = rule(".draft-composer-row");
    expect(row).toMatch(/border-radius:\s*999px/);
    expect(row).toMatch(/box-shadow:\s*none/);
    expect(row).toMatch(/padding:\s*var\(--space-1\)/);
    expect(row).toMatch(/background:\s*#fff/);
    const input = rule(".draft-pick-input");
    expect(input).toMatch(/border:\s*0/);
    expect(input).toMatch(/-webkit-appearance:\s*none/);
    expect(input).toMatch(/height:\s*calc\(\s*var\(--tap-min\)/);
    const submit = rule(".draft-pick-submit");
    expect(submit).toMatch(/height:\s*calc\(\s*var\(--tap-min\)/);
    expect(submit).toMatch(/box-shadow:\s*none/);
  });

  it("keeps Lock in calm when empty and coral when ready", () => {
    const disabled = rule('.draft-pick-submit[aria-disabled="true"]');
    expect(disabled).toMatch(/rgba\(35,\s*72,\s*62,\s*0\.08\)/);
    expect(disabled).toMatch(/opacity:\s*1/);
    expect(disabled).not.toMatch(/opacity:\s*0\.5/);
    // Ready state: white on coral (clearly tappable)
    expect(css).toMatch(
      /\.draft-pick-submit\.btn-your-turn:not\(\[aria-disabled="true"\]\)[\s\S]*?background:\s*var\(--coral\)/,
    );
    expect(css).toMatch(
      /\.draft-pick-submit\.btn-your-turn:not\(\[aria-disabled="true"\]\)[\s\S]*?color:\s*#fff/,
    );
  });

  it("shows Pick N placeholder on the live empty cell — no fake caret", () => {
    expect(board).toMatch(/draft-board-cell-placeholder/);
    expect(board).toMatch(/Pick \$\{pass \+ 1\}/);
    expect(board).not.toMatch(/draft-board-cell-caret/);
    expect(board).not.toMatch(/"Your pick"/);
    expect(draft).not.toMatch(/>Your pick</);
    expect(css).not.toMatch(/draft-cell-caret/);
  });

  it("keeps the board flat — no drop-shadow band", () => {
    const scroll = rule(".draft-board-scroll");
    expect(scroll).toMatch(/box-shadow:\s*none/);
    expect(scroll).not.toMatch(/0 8px 22px/);
  });

  it("keeps compact rows and aligns gutters — board does not stretch", () => {
    const panel = rule(".draft-panel");
    expect(panel).toMatch(/flex:\s*0 0 auto/);
    expect(panel).not.toMatch(/min-height:\s*100%/);
    const boardRule = rule(".draft-board");
    expect(boardRule).toMatch(/flex:\s*0 0 auto/);
    // Compact ~44–48px tiles via fit CSS vars (fallback 2.85rem)
    expect(css).toMatch(/--draft-cell-h:\s*2\.85rem/);
    expect(css).toMatch(
      /height:\s*var\(--draft-cell-h,\s*2\.85rem\)/,
    );
    expect(css).not.toMatch(
      /\.draft-board-scroll-fit \.draft-board-density-fit tbody tr\s*\{[\s\S]*?height:\s*25%/,
    );
    const table = rule(".draft-board-table");
    // Full container width — no overhang that clipped the last column at 7p.
    expect(table).toMatch(/width:\s*100%/);
    expect(table).toMatch(/margin-inline:\s*0/);
    expect(table).not.toMatch(/100% \+ 2 \* var\(--space-2\)/);
    expect(board).toMatch(/width:\s*"100%"/);
    expect(board).not.toMatch(/calc\(100% \+ 2 \* var\(--space-2\)\)/);
    const cellText = rule(".draft-board-cell-text");
    expect(cellText).toMatch(/overflow-wrap:\s*normal/);
    expect(cellText).toMatch(/word-break:\s*keep-all/);
    expect(cellText).toMatch(/hyphens:\s*none/);
    expect(cellText).not.toMatch(/overflow-wrap:\s*anywhere/);
    expect(cellText).not.toMatch(/word-break:\s*break-word/);
    const th = rule(".draft-board-table thead th");
    expect(th).toMatch(/background:\s*transparent/);
    const you = rule(".draft-board-table tbody th.draft-board-player.is-you");
    expect(you).toMatch(/color-mix/);
    const empty = rule(".draft-board-cell-empty");
    expect(empty).toMatch(/0\.32/);
    expect(board).toMatch(/draft-board-row-active/);
  });

  it("never scrolls the draft board — overflow hidden, no max-height trap", () => {
    const scroll = rule(".draft-board-scroll");
    expect(scroll).toMatch(/overflow:\s*hidden/);
    expect(css).not.toMatch(
      /\.draft-board-scroll-snug,\s*\n\.draft-board-scroll-dense\s*\{[\s\S]*?max-height:\s*min\(50vh/,
    );
  });

  it("preserves #148 keyboard contracts on the composer row", () => {
    expect(draft.indexOf('className="draft-composer"')).toBeLessThan(
      draft.indexOf("draft-turn-line"),
    );
    expect(draft).toMatch(/onMouseDown=\{keepFieldFocus\}/);
    expect(draft).toMatch(/aria-disabled=\{!canPrimary/);
    const row = rule(".draft-composer-row");
    expect(row).toMatch(/min-height:\s*var\(--tap-min\)/);
  });

  it("keeps an airy composer→board gap when your-turn status is quiet", () => {
    const panel = rule(".draft-panel");
    expect(panel).toMatch(/gap:\s*var\(--space-5\)/);
    // Quiet your-turn omits the status node (no reserved blank line)
    expect(draft).toMatch(/turnLine \? \(/);
    expect(draft).toMatch(/: null/);
    expect(css).not.toMatch(/draft-turn-line-quiet/);
    const turn = rule(".draft-turn-line");
    expect(turn).not.toMatch(/min-height:/);
    // Draft chrome (incl. quiet REVIEW hold) breathes under the topic hero
    expect(room).toMatch(/draftBoardVisible \? "pb-\[var\(--space-4\)\]"/);
  });
});
