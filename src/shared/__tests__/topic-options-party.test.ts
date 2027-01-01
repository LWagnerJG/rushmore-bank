import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const topic = readFileSync(
  resolve(__dirname, "../../components/TopicPanel.tsx"),
  "utf8",
);
const results = readFileSync(
  resolve(__dirname, "../../components/ResultsPanel.tsx"),
  "utf8",
);
const settings = readFileSync(
  resolve(__dirname, "../../components/SettingsSheet.tsx"),
  "utf8",
);
const css = readFileSync(resolve(__dirname, "../../app/globals.css"), "utf8");

describe("topic host Options tuck", () => {
  it("hides rounds + vibes behind a quiet Options control", () => {
    expect(topic).toMatch(/topic-options-toggle/);
    expect(topic).toMatch(/>\s*Options\s*</);
    expect(topic).toMatch(/optionsOpen/);
    expect(topic).toMatch(/topic-rounds-chip/);
    expect(topic).toMatch(/topic-vibe-chip/);
    // Collapsed by default — optionsOpen starts false
    expect(topic).toMatch(/const \[optionsOpen, setOptionsOpen\] = useState\(false\)/);
    const toggle = css.match(/\.topic-options-toggle\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(toggle).toMatch(/min-height:\s*var\(--tap-min\)/);
    expect(toggle).not.toMatch(/blur\s*\(/);
  });

  it("keeps the AI judge chip inside the Options bar (not an orphan caption)", () => {
    expect(topic).not.toMatch(/HostAiPreGameStatus/);
    expect(topic).toMatch(/topic-options-bar/);
    expect(topic).toMatch(/topic-ai-chip/);
    expect(topic).toMatch(/AI judge on|AI judge off/);
    const aiIdx = topic.indexOf("topic-ai-chip");
    const optIdx = topic.indexOf("topic-options");
    expect(aiIdx).toBeGreaterThan(optIdx);
  });

  it("uses an on-brand Write your own row (no CUSTOM/dashed/gradient)", () => {
    expect(topic).toMatch(/topic-choice-write/);
    expect(topic).toMatch(/Write your own/);
    expect(topic).not.toMatch(/topic-choice-custom/);
    expect(topic).not.toMatch(/>\s*Custom\s*</);
    expect(css).toMatch(/\.topic-choice-write/);
    expect(css).not.toMatch(
      /\.topic-choice-custom\s*\{[\s\S]*?border-style:\s*dashed/,
    );
  });

  it("tightens the topic header with instruction + Shuffle control", () => {
    expect(topic).toMatch(/Vote for a topic/);
    expect(topic).toMatch(/topic-shuffle/);
    expect(topic).toMatch(/>\s*Shuffle\s*</);
    expect(topic).not.toMatch(/topic-reroll-quiet/);
  });
});

describe("round results Party Mode home", () => {
  it("removes PartyModeSwitch from ResultsPanel; Settings keeps it", () => {
    expect(results).not.toMatch(/PartyModeSwitch/);
    expect(results).not.toMatch(/partyMode:\s*next/);
    expect(settings).toMatch(/Party Mode/);
    expect(settings).toMatch(/onPartyChange/);
  });

  it("still shows drink prompts when Party Mode fires", () => {
    expect(results).toMatch(/party-sip/);
    expect(results).toMatch(/lowest_drink/);
  });
});

describe("Party Mode any-phase host toggle", () => {
  it("client gates on canHostUpdatePartyMode (always allow)", () => {
    const room = readFileSync(
      resolve(__dirname, "../../components/RoomClient.tsx"),
      "utf8",
    );
    expect(room).toMatch(/canHostUpdatePartyMode/);
    expect(room).toMatch(/update_settings/);
    expect(room).toMatch(/partyMode:\s*next/);
  });
});
