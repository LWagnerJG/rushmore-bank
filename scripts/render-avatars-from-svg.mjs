/**
 * Regenerate all public/avatars/*.webp from public/bean.svg's kidney path.
 * No usable hi-res sheet exists (git originals are 128×128 pre-cropped cuts).
 * Every avatar shares one identical deep-coral body; accessories are drawn
 * around it. After rasterize, coral-mask normalize locks body W/H/center.
 *
 *   node scripts/render-avatars-from-svg.mjs
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT_DIR = path.join(ROOT, "public/avatars");
const OUT = 256;

/** Target coral body size / placement after normalize. */
const BODY_W = 114;
const BODY_H = 118;
const BODY_CX = 128;
const BODY_BASE = 193; // bottom of coral body

const C = {
  body: "#E76F4E",
  ink: "#23483E",
  highlight: "#FFDFA5",
  cream: "#FFF8EC",
  gold: "#E0B44A",
  soft: "#F4C95B",
  mint: "#A7D7C2",
  pink: "#F2A0C0",
  purple: "#8B6BBF",
  cyan: "#5ED0E6",
  brown: "#6B3F2A",
  gray: "#8A9096",
  white: "#FFFFFF",
  black: "#1A1A1A",
  green: "#2F6B4F",
  greenMid: "#3F8A64",
  greenDark: "#245A40",
};

/** Exact kidney path from public/bean.svg (local ~128 space). */
const BEAN_PATH =
  "M85 13C109 15 122 39 112 60C106 73 92 71 89 85C85 110 61 123 38 111C11 97 10 61 25 38C40 17 63 10 85 13Z";

/**
 * Shared body transform — every avatar uses this exact group.
 * Path center ≈ (66,68); place body center near (128,134).
 */
const BODY_T = "translate(47.5 57) scale(1.22)";

function beanBody({ eyes = true, mouth = true } = {}) {
  return `
  <g id="bean-body" transform="${BODY_T}">
    <path d="${BEAN_PATH}" fill="${C.body}" stroke="${C.ink}" stroke-width="6" stroke-linejoin="round"/>
    <path d="M41 36C50 27 59 24 69 24" fill="none" stroke="${C.highlight}" stroke-width="7" stroke-linecap="round"/>
    ${eyes ? `<ellipse cx="47" cy="62" rx="4" ry="6" fill="${C.ink}"/>
    <ellipse cx="65" cy="58" rx="4" ry="6" fill="${C.ink}"/>` : ""}
    ${mouth ? `<path d="M49 78Q60 87 69 74" fill="none" stroke="${C.ink}" stroke-width="4" stroke-linecap="round"/>` : ""}
  </g>`;
}

/**
 * Accessories in 256-space.
 * Hats sit ABOVE the body crown (~y=73) so they stay visible in front.
 * Hair/glass that wrap the body go behind.
 */
const ACCESSORIES = {
  aviator: {
    behind: `
    <g>
      <path d="M82 132c-16 6-24 18-18 28" fill="none" stroke="${C.gold}" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M150 126c18 6 26 18 20 30" fill="none" stroke="${C.gold}" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M82 132c-16 6-24 18-18 28" fill="none" stroke="${C.ink}" stroke-width="3" stroke-linecap="round" opacity="0.35"/>
    </g>`,
    front: `
    <g>
      <ellipse cx="104" cy="133" rx="20" ry="15" fill="#4E615C" stroke="${C.gold}" stroke-width="3.5"/>
      <ellipse cx="130" cy="128" rx="20" ry="15" fill="#4E615C" stroke="${C.gold}" stroke-width="3.5"/>
      <ellipse cx="104" cy="133" rx="20" ry="15" fill="none" stroke="${C.ink}" stroke-width="3"/>
      <ellipse cx="130" cy="128" rx="20" ry="15" fill="none" stroke="${C.ink}" stroke-width="3"/>
      <path d="M122 130c3-5 8-5 10 0" fill="none" stroke="${C.gold}" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M122 136c3 4 8 4 10 0" fill="none" stroke="${C.gold}" stroke-width="3" stroke-linecap="round"/>
      <path d="M94 126c6-5 14-5 18 0" fill="none" stroke="${C.white}" stroke-width="2.5" opacity="0.55" stroke-linecap="round"/>
      <path d="M120 121c6-5 14-5 18 0" fill="none" stroke="${C.white}" stroke-width="2.5" opacity="0.55" stroke-linecap="round"/>
      <path d="M84 134h10M150 129h10" stroke="${C.gold}" stroke-width="3.5" stroke-linecap="round"/>
    </g>`,
  },
  grill: {
    front: `
    <g>
      <path d="M96 146c8-8 40-10 50 0v18c-10 10-42 10-50 0z" fill="${C.gold}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M100 150h42" stroke="${C.soft}" stroke-width="3" stroke-linecap="round"/>
      <path d="M104 154v10M112 153v12M120 153v12M128 153v12M136 154v10" stroke="${C.ink}" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M102 168c8 8 34 8 42 0" fill="none" stroke="${C.gold}" stroke-width="4" stroke-linecap="round"/>
      <circle cx="108" cy="176" r="4.5" fill="${C.gold}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="120" cy="180" r="4.5" fill="${C.gold}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="132" cy="180" r="4.5" fill="${C.gold}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="144" cy="176" r="4.5" fill="${C.gold}" stroke="${C.ink}" stroke-width="2.5"/>
      <path d="M110 148l6-4" stroke="${C.white}" stroke-width="2.5" opacity="0.7" stroke-linecap="round"/>
    </g>`,
  },
  headphones: {
    behind: `
    <g>
      <path d="M70 128c0-48 34-70 58-70s58 22 58 70" fill="none" stroke="${C.ink}" stroke-width="4" stroke-linecap="round"/>
      <path d="M74 126c0-42 30-62 54-62s54 20 54 62" fill="none" stroke="${C.greenDark}" stroke-width="4" stroke-linecap="round"/>
    </g>`,
    front: `
    <g>
      <path d="M78 118c2-40 30-58 50-58s48 18 50 58" fill="none" stroke="${C.green}" stroke-width="4" stroke-linecap="round"/>
      <path d="M84 116c2-32 26-48 44-48s42 16 44 48" fill="none" stroke="${C.greenMid}" stroke-width="3" stroke-linecap="round"/>
      <rect x="54" y="114" width="28" height="46" rx="12" fill="${C.green}" stroke="${C.ink}" stroke-width="3.5"/>
      <rect x="174" y="112" width="28" height="46" rx="12" fill="${C.green}" stroke="${C.ink}" stroke-width="3.5"/>
      <rect x="60" y="122" width="16" height="30" rx="8" fill="${C.greenDark}"/>
      <rect x="180" y="120" width="16" height="30" rx="8" fill="${C.greenDark}"/>
      <circle cx="68" cy="137" r="7" fill="${C.soft}" stroke="${C.ink}" stroke-width="3"/>
      <circle cx="188" cy="135" r="7" fill="${C.soft}" stroke="${C.ink}" stroke-width="3"/>
      <circle cx="68" cy="137" r="2.5" fill="${C.gold}"/>
      <circle cx="188" cy="135" r="2.5" fill="${C.gold}"/>
    </g>`,
  },
  beanie: {
    front: `
    <g>
      <path d="M76 98c8-50 96-54 108 0l-6 12H82z" fill="${C.green}" stroke="${C.ink}" stroke-width="4" stroke-linejoin="round"/>
      <path d="M86 70c10-8 28-12 42-12" fill="none" stroke="${C.greenMid}" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M92 58c12-6 36-8 52-4" fill="none" stroke="${C.greenDark}" stroke-width="3" stroke-linecap="round"/>
      <path d="M84 86c18-8 78-8 96 2" fill="none" stroke="${C.greenMid}" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M78 96c10-8 94-8 108 0v18c-12 10-96 10-108 0z" fill="${C.greenMid}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M86 104h88M88 112h84" stroke="${C.greenDark}" stroke-width="2.5" stroke-linecap="round"/>
      <ellipse cx="130" cy="50" rx="12" ry="10" fill="${C.green}" stroke="${C.ink}" stroke-width="3.5"/>
      <path d="M124 46c4-4 10-4 12 0" fill="none" stroke="${C.greenMid}" stroke-width="2.5" stroke-linecap="round"/>
    </g>`,
  },
  star: {
    front: `
    <g>
      <path d="M168 92l9 18 20 3-14 14 4 20-19-11-19 11 4-20-14-14 20-3z" fill="${C.soft}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M172 104l4 8 9 1-6 6 2 9-9-5-9 5 2-9-6-6 9-1z" fill="${C.gold}" opacity="0.55"/>
      <circle cx="176" cy="116" r="2.5" fill="${C.ink}"/>
      <circle cx="186" cy="116" r="2.5" fill="${C.ink}"/>
      <path d="M176 123q6 5 12 0" fill="none" stroke="${C.ink}" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="170" cy="122" r="2.5" fill="${C.pink}" opacity="0.85"/>
      <circle cx="192" cy="122" r="2.5" fill="${C.pink}" opacity="0.85"/>
      <path d="M198 86l3 6 6 1-4 4 1 6-6-3-6 3 1-6-4-4 6-1z" fill="${C.cream}" stroke="${C.ink}" stroke-width="2.5" stroke-linejoin="round"/>
    </g>`,
  },
  "cyber-visor": {
    behind: `
    <g>
      <path d="M78 128c-10 4-16 14-12 22" fill="none" stroke="${C.ink}" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M158 124c12 4 18 14 14 24" fill="none" stroke="${C.ink}" stroke-width="3.5" stroke-linecap="round"/>
    </g>`,
    front: `
    <g>
      <rect x="80" y="112" width="86" height="34" rx="14" fill="#3A4550" stroke="${C.ink}" stroke-width="3.5"/>
      <rect x="88" y="120" width="70" height="18" rx="7" fill="${C.cyan}"/>
      <rect x="92" y="124" width="62" height="6" rx="3" fill="${C.white}" opacity="0.45"/>
      <path d="M96 133h8M112 133h8M128 133h8M144 133h8" stroke="${C.ink}" stroke-width="2.5" opacity="0.35" stroke-linecap="round"/>
      <circle cx="86" cy="129" r="3.5" fill="${C.soft}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="160" cy="129" r="3.5" fill="${C.soft}" stroke="${C.ink}" stroke-width="2.5"/>
      <path d="M90 116h18" stroke="${C.cyan}" stroke-width="2.5" opacity="0.7" stroke-linecap="round"/>
    </g>`,
  },
  bow: {
    front: `
    <g>
      <path d="M150 98c-8-18-28-22-36-8-6 12 4 22 18 20 8-2 14-6 18-12z" fill="${C.pink}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M158 98c8-18 28-22 36-8 6 12-4 22-18 20-8-2-14-6-18-12z" fill="${C.pink}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M128 96c-8-6-16-2-14 6 2 6 10 6 14 2z" fill="#F7C4D8"/>
      <path d="M180 96c8-6 16-2 14 6-2 6-10 6-14 2z" fill="#F7C4D8"/>
      <circle cx="154" cy="104" r="8" fill="${C.soft}" stroke="${C.ink}" stroke-width="3"/>
      <circle cx="154" cy="104" r="3" fill="${C.gold}"/>
      <path d="M148 112c-6 14-4 24 4 30" fill="${C.pink}" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round"/>
      <path d="M160 112c8 12 6 24-2 30" fill="${C.pink}" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round"/>
    </g>`,
  },
  tiara: {
    front: `
    <g>
      <path d="M86 102c8-28 28-40 42-46 14 6 34 18 42 46" fill="none" stroke="${C.gold}" stroke-width="4" stroke-linecap="round"/>
      <path d="M90 100c10-22 26-32 38-36 12 4 28 14 38 36" fill="${C.gold}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M98 96l8-22 10 18 12-28 12 28 10-18 8 22" fill="${C.soft}" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round"/>
      <circle cx="106" cy="78" r="5.5" fill="${C.pink}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="128" cy="58" r="7" fill="${C.cyan}" stroke="${C.ink}" stroke-width="3"/>
      <circle cx="150" cy="78" r="5.5" fill="${C.pink}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="128" cy="58" r="2.5" fill="${C.white}"/>
      <path d="M94 100c12 6 56 6 68 0" fill="none" stroke="${C.ink}" stroke-width="3"/>
    </g>`,
  },
  perm: {
    behind: `
    <g>
      <circle cx="92" cy="92" r="24" fill="${C.soft}" stroke="${C.ink}" stroke-width="3.5"/>
      <circle cx="128" cy="68" r="26" fill="${C.soft}" stroke="${C.ink}" stroke-width="3.5"/>
      <circle cx="164" cy="90" r="24" fill="${C.soft}" stroke="${C.ink}" stroke-width="3.5"/>
      <circle cx="76" cy="122" r="18" fill="${C.soft}" stroke="${C.ink}" stroke-width="3.5"/>
      <circle cx="180" cy="120" r="18" fill="${C.soft}" stroke="${C.ink}" stroke-width="3.5"/>
      <circle cx="88" cy="150" r="14" fill="#F7D98A" stroke="${C.ink}" stroke-width="3"/>
      <circle cx="176" cy="148" r="14" fill="#F7D98A" stroke="${C.ink}" stroke-width="3"/>
      <circle cx="108" cy="78" r="10" fill="#F7D98A"/>
      <circle cx="146" cy="72" r="10" fill="#F7D98A"/>
      <circle cx="128" cy="62" r="8" fill="${C.cream}"/>
    </g>`,
    front: `
    <g>
      <circle cx="86" cy="108" r="12" fill="${C.soft}" stroke="${C.ink}" stroke-width="3"/>
      <circle cx="170" cy="104" r="12" fill="${C.soft}" stroke="${C.ink}" stroke-width="3"/>
      <circle cx="174" cy="150" r="6" fill="${C.gold}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="182" cy="162" r="5" fill="${C.gold}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="174" cy="150" r="2" fill="${C.soft}"/>
    </g>`,
  },
  boa: {
    behind: `
    <g>
      <path d="M68 162c-8 26 16 50 42 44 14-4 18-16 8-26 16 16 42 18 54 2 12 18 36 20 46 2 8-16-4-30-20-30-10 16-34 16-46 0-14 16-40 18-54 0-12 12-24 10-30 8z" fill="${C.pink}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <circle cx="84" cy="184" r="9" fill="#FF8FBE" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="108" cy="196" r="10" fill="#FF7EB6" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="132" cy="200" r="10" fill="#FF8FBE" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="156" cy="194" r="10" fill="#FF7EB6" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="178" cy="180" r="9" fill="#FF8FBE" stroke="${C.ink}" stroke-width="2.5"/>
    </g>`,
    front: `
    <g>
      <path d="M94 170c10-10 22-4 24 8 2 10-8 16-16 14-12-2-16-14-8-22z" fill="${C.pink}" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round"/>
      <path d="M116 172c10-10 22-4 24 8 2 10-8 16-16 14-12-2-16-14-8-22z" fill="#FF8FBE" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round"/>
      <path d="M138 170c10-10 22-4 24 8 2 10-8 16-16 14-12-2-16-14-8-22z" fill="${C.pink}" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round"/>
      <circle cx="106" cy="180" r="3" fill="${C.cream}"/>
      <circle cx="128" cy="182" r="3" fill="${C.cream}"/>
      <circle cx="150" cy="180" r="3" fill="${C.cream}"/>
    </g>`,
  },
  unicorn: {
    behind: `
    <g>
      <path d="M78 118c-8-28 8-50 28-52 4 18-2 36-14 48-8-4-12-2-14 4z" fill="#F7A8C8" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M92 112c-2-22 12-38 28-38 2 16-4 30-14 40-6-4-10-4-14-2z" fill="#A8D8FF" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round"/>
      <path d="M104 114c2-18 14-30 26-28 0 14-6 26-16 32-4-4-8-4-10-4z" fill="#C8F0A8" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round"/>
    </g>`,
    front: `
    <g>
      <path d="M124 82l12-58 14 58z" fill="${C.cream}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M132 48l6-20 6 20" fill="${C.pink}"/>
      <path d="M130 70l8-8 6 10" fill="none" stroke="${C.gold}" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M128 62l10-6" stroke="${C.soft}" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M86 100c8-10 18-8 22 2-10 2-16 8-18 16-8-4-10-12-4-18z" fill="#F7A8C8" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round"/>
      <path d="M100 96c8-8 16-6 18 2-8 2-12 8-12 14-8-2-10-10-6-16z" fill="#A8D8FF" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round"/>
    </g>`,
  },
  spa: {
    front: `
    <g>
      <path d="M78 96c12-38 90-38 104 0v14H78z" fill="${C.cream}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M86 92c14-12 72-12 88 0" fill="none" stroke="#E8D9C4" stroke-width="4"/>
      <path d="M92 104c16 8 60 8 76 0" fill="none" stroke="#E8D9C4" stroke-width="3"/>
      <path d="M168 78c10-8 22-4 22 8 0 8-8 12-16 8 8 8 6 18-4 20-10 2-16-8-12-16-8 4-16-2-14-12 2-8 12-12 24-8z" fill="${C.cream}" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round"/>
      <ellipse cx="104" cy="132" rx="16" ry="10" fill="#7CB86A" stroke="${C.ink}" stroke-width="3" transform="rotate(-16 104 132)"/>
      <ellipse cx="130" cy="128" rx="16" ry="10" fill="#7CB86A" stroke="${C.ink}" stroke-width="3" transform="rotate(14 130 128)"/>
      <circle cx="104" cy="132" r="3" fill="#3F6B38"/>
      <circle cx="130" cy="128" r="3" fill="#3F6B38"/>
      <path d="M96 128c4-4 10-4 14 0" fill="none" stroke="#A8D48A" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M122 124c4-4 10-4 14 0" fill="none" stroke="#A8D48A" stroke-width="2.5" stroke-linecap="round"/>
    </g>`,
  },
  viking: {
    front: `
    <g>
      <path d="M80 98c10-42 88-42 100 0v12H80z" fill="${C.gray}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M88 86c16-10 68-10 84 0" fill="none" stroke="#B0B6BC" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M92 98h76" stroke="${C.ink}" stroke-width="3"/>
      <circle cx="104" cy="92" r="3" fill="${C.gold}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="128" cy="88" r="3" fill="${C.gold}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="152" cy="92" r="3" fill="${C.gold}" stroke="${C.ink}" stroke-width="2.5"/>
      <path d="M80 96l-26-40 20 10 14 30" fill="${C.cream}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M176 96l26-40-20 10-14 30" fill="${C.cream}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M62 64l8 6M194 64l-8 6" stroke="${C.ink}" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M100 156c10 16 42 18 56 2 4 10-6 22-28 22s-32-12-28-24z" fill="#A8452A" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M110 164c8 8 28 8 36 0" fill="none" stroke="#C05530" stroke-width="3" stroke-linecap="round"/>
    </g>`,
  },
  cone: {
    front: `
    <g>
      <path d="M128 28l34 70H94z" fill="#FFB300" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M108 70h40" stroke="${C.white}" stroke-width="4" stroke-linecap="round"/>
      <path d="M114 52h28" stroke="${C.white}" stroke-width="4" stroke-linecap="round"/>
      <path d="M118 40h20" stroke="${C.cream}" stroke-width="3" stroke-linecap="round"/>
      <ellipse cx="128" cy="98" rx="38" ry="9" fill="#FFB300" stroke="${C.ink}" stroke-width="3.5"/>
      <ellipse cx="128" cy="98" rx="28" ry="5" fill="#E09A00"/>
      <path d="M122 36l6-8 6 8" fill="${C.soft}" stroke="${C.ink}" stroke-width="2.5" stroke-linejoin="round"/>
    </g>`,
  },
  "top-hat": {
    front: `
    <g>
      <ellipse cx="128" cy="98" rx="52" ry="11" fill="${C.black}" stroke="${C.ink}" stroke-width="3.5"/>
      <ellipse cx="128" cy="96" rx="40" ry="6" fill="#2A2A2A"/>
      <rect x="102" y="26" width="52" height="72" rx="5" fill="${C.black}" stroke="${C.ink}" stroke-width="3.5"/>
      <rect x="102" y="76" width="52" height="14" fill="${C.purple}" stroke="${C.ink}" stroke-width="3"/>
      <rect x="118" y="78" width="20" height="10" rx="2" fill="${C.gold}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="128" cy="83" r="2.5" fill="${C.ink}"/>
      <path d="M110 36h36" stroke="#3A3A3A" stroke-width="3" stroke-linecap="round"/>
      <path d="M148 40c8 2 10 10 4 14" fill="none" stroke="${C.gold}" stroke-width="2.5" stroke-linecap="round"/>
    </g>`,
  },
  tinfoil: {
    front: `
    <g>
      <!-- Foil hat + antenna as one merged silhouette. -->
      <path d="M84 98c6-44 84-46 96-2l-6 14H90z" fill="#B8BEC4" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M116 70l12-42 12 42z" fill="#C0C6CC" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <circle cx="128" cy="32" r="7" fill="${C.soft}" stroke="${C.ink}" stroke-width="2.5"/>
      <path d="M94 74l8-8 10 6 12-10 10 8 12-6 8 10" fill="none" stroke="#E4E8EC" stroke-width="3" stroke-linejoin="round"/>
      <path d="M96 88h68" stroke="#8A9096" stroke-width="2.5"/>
      <path d="M100 98h60" stroke="#D0D6DC" stroke-width="3" stroke-linecap="round"/>
    </g>`,
  },
  cake: {
    front: `
    <g>
      <rect x="94" y="62" width="68" height="44" rx="8" fill="${C.pink}" stroke="${C.ink}" stroke-width="3.5"/>
      <rect x="94" y="88" width="68" height="12" fill="#F7C4D8"/>
      <ellipse cx="128" cy="62" rx="34" ry="10" fill="#F7C4D8" stroke="${C.ink}" stroke-width="3"/>
      <path d="M100 70c6 8 10 4 14 10 6-8 12-4 16 8 6-10 12-6 16 4 6-8 12-4 16 6" fill="none" stroke="${C.cream}" stroke-width="3.5" stroke-linecap="round"/>
      <rect x="124" y="34" width="8" height="22" rx="3" fill="${C.cream}" stroke="${C.ink}" stroke-width="2.5"/>
      <path d="M128 28c0-8 8-8 8 0 0 6-8 8-8 12 0-4-8-6-8-12 0-8 8-8 8 0z" fill="#FFB300" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="108" cy="78" r="3.5" fill="${C.soft}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="128" cy="76" r="3.5" fill="${C.cyan}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="148" cy="78" r="3.5" fill="${C.gold}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="118" cy="84" r="2.5" fill="${C.white}"/>
      <circle cx="140" cy="84" r="2.5" fill="${C.white}"/>
    </g>`,
  },
  mullet: {
    behind: `
    <g>
      <path d="M86 96c-16 8-24 36-16 62 12 8 22-2 18-16 8 22 22 30 36 16 8 18 26 22 38 8 10 14 26 12 32-4 8-22-2-48-16-58-16 14-40 12-56 0-12 8-24 4-36-8z" fill="${C.brown}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M168 128c10 18 12 36 4 50" fill="none" stroke="#5A3424" stroke-width="4" stroke-linecap="round"/>
      <path d="M96 140c8 20 22 28 36 14" fill="none" stroke="#5A3424" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M150 150c8 16 20 20 30 8" fill="none" stroke="#8A5538" stroke-width="3" stroke-linecap="round"/>
    </g>`,
    front: `
    <g>
      <path d="M92 100c16-10 56-12 76 0" fill="none" stroke="${C.brown}" stroke-width="4" stroke-linecap="round"/>
      <path d="M88 108c6 10 4 22-4 28" fill="${C.brown}" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round"/>
      <rect x="100" y="168" width="52" height="18" rx="6" fill="${C.purple}" stroke="${C.ink}" stroke-width="3"/>
      <circle cx="114" cy="177" r="3" fill="${C.gold}"/>
      <circle cx="126" cy="177" r="3" fill="${C.gold}"/>
      <circle cx="138" cy="177" r="3" fill="${C.gold}"/>
      <path d="M104 172h44" stroke="${C.soft}" stroke-width="2.5" opacity="0.7"/>
    </g>`,
  },
  clown: {
    behind: `
    <g>
      <circle cx="78" cy="108" r="16" fill="${C.cyan}" stroke="${C.ink}" stroke-width="3.5"/>
      <circle cx="178" cy="104" r="16" fill="${C.pink}" stroke="${C.ink}" stroke-width="3.5"/>
      <circle cx="92" cy="78" r="14" fill="${C.soft}" stroke="${C.ink}" stroke-width="3.5"/>
      <circle cx="164" cy="76" r="14" fill="${C.greenMid}" stroke="${C.ink}" stroke-width="3.5"/>
    </g>`,
    front: `
    <g>
      <path d="M92 128c8 12 18 12 26 0" fill="none" stroke="#5B8FD9" stroke-width="4" stroke-linecap="round"/>
      <path d="M128 124c8 12 18 12 26 0" fill="none" stroke="#5B8FD9" stroke-width="4" stroke-linecap="round"/>
      <circle cx="118" cy="148" r="11" fill="#E85A4A" stroke="${C.ink}" stroke-width="3"/>
      <circle cx="114" cy="144" r="3" fill="${C.white}" opacity="0.7"/>
      <path d="M98 160c10 12 32 14 44 2" fill="none" stroke="${C.ink}" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M78 162c12 24 38 36 54 20 10-8 6-18-4-20 16 14 40 12 52-6 6-10 0-18-12-16-12 16-36 18-52 6-12 12-28 12-38 16z" fill="${C.cream}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <circle cx="96" cy="172" r="5" fill="${C.pink}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="158" cy="170" r="5" fill="${C.cyan}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="126" cy="182" r="5" fill="${C.soft}" stroke="${C.ink}" stroke-width="2.5"/>
    </g>`,
  },
  fishbowl: {
    behind: `
    <g>
      <ellipse cx="128" cy="140" rx="70" ry="78" fill="${C.cyan}" fill-opacity="0.22" stroke="${C.ink}" stroke-width="4"/>
      <ellipse cx="128" cy="70" rx="46" ry="13" fill="${C.mint}" fill-opacity="0.45" stroke="${C.ink}" stroke-width="3.5"/>
      <ellipse cx="128" cy="70" rx="34" ry="7" fill="${C.cream}" opacity="0.55"/>
      <path d="M86 116c24-12 48-4 64 12" fill="none" stroke="${C.white}" stroke-width="3.5" opacity="0.55" stroke-linecap="round"/>
      <path d="M92 168c18 10 48 12 70 0" fill="none" stroke="${C.white}" stroke-width="3" opacity="0.35" stroke-linecap="round"/>
    </g>`,
    front: `
    <g>
      <path d="M92 154c14-12 26-4 30 8 8-16 26-18 36-2 4 12-6 20-16 16-10 14-28 12-36-4-10 4-18 2-14-18z" fill="#FF9A4A" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round"/>
      <path d="M92 154c-8 2-12 10-6 16 6-4 8-10 6-16z" fill="#FFB86A" stroke="${C.ink}" stroke-width="2.5" stroke-linejoin="round"/>
      <circle cx="138" cy="154" r="2.5" fill="${C.ink}"/>
      <circle cx="139" cy="153" r="1" fill="${C.white}"/>
      <circle cx="168" cy="118" r="4" fill="${C.white}" opacity="0.7" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="176" cy="132" r="3" fill="${C.white}" opacity="0.6" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="160" cy="108" r="2.5" fill="${C.white}" opacity="0.55"/>
    </g>`,
  },
  crown: {
    front: `
    <g>
      <path d="M86 100l10-36 16 20 16-36 16 36 16-20 10 36z" fill="${C.gold}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M90 100h80v12c-12 8-68 8-80 0z" fill="${C.soft}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <circle cx="96" cy="64" r="5" fill="${C.pink}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="128" cy="48" r="6" fill="${C.cyan}" stroke="${C.ink}" stroke-width="3"/>
      <circle cx="160" cy="64" r="5" fill="${C.pink}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="112" cy="106" r="3.5" fill="${C.pink}"/>
      <circle cx="128" cy="106" r="3.5" fill="${C.cyan}"/>
      <circle cx="144" cy="106" r="3.5" fill="${C.pink}"/>
      <path d="M108 78l8 8M148 78l-8 8" stroke="${C.cream}" stroke-width="2.5" stroke-linecap="round"/>
    </g>`,
  },
  cowboy: {
    front: `
    <g>
      <ellipse cx="128" cy="100" rx="62" ry="14" fill="${C.brown}" stroke="${C.ink}" stroke-width="3.5"/>
      <ellipse cx="128" cy="98" rx="50" ry="8" fill="#8A5538"/>
      <path d="M96 98c4-36 20-50 32-52 12 2 28 16 32 52" fill="${C.brown}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M108 70c8-10 32-10 40 0" fill="none" stroke="#8A5538" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M100 90h56" stroke="${C.gold}" stroke-width="4" stroke-linecap="round"/>
      <rect x="120" y="84" width="16" height="12" rx="2" fill="${C.soft}" stroke="${C.ink}" stroke-width="2.5"/>
      <path d="M70 100c8 8 18 8 24 2M162 102c8 6 18 6 26-2" fill="none" stroke="${C.ink}" stroke-width="3" stroke-linecap="round"/>
    </g>`,
  },
  "party-hat": {
    front: `
    <g>
      <path d="M128 22l32 76H96z" fill="${C.pink}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M108 70h40" stroke="${C.cream}" stroke-width="4" stroke-linecap="round"/>
      <path d="M114 52h28" stroke="${C.soft}" stroke-width="4" stroke-linecap="round"/>
      <path d="M120 38h16" stroke="${C.cyan}" stroke-width="3.5" stroke-linecap="round"/>
      <ellipse cx="128" cy="98" rx="34" ry="8" fill="${C.pink}" stroke="${C.ink}" stroke-width="3.5"/>
      <circle cx="128" cy="20" r="8" fill="${C.soft}" stroke="${C.ink}" stroke-width="3"/>
      <circle cx="128" cy="20" r="3" fill="${C.gold}"/>
      <path d="M104 100c-8 10-6 20 2 24M152 100c8 10 6 20-2 24" fill="none" stroke="${C.ink}" stroke-width="2.5" stroke-linecap="round"/>
    </g>`,
  },
  "bucket-hat": {
    front: `
    <g>
      <path d="M90 78c8-28 68-28 76 0l4 18H86z" fill="${C.mint}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M98 70c12-8 48-8 60 0" fill="none" stroke="${C.greenMid}" stroke-width="3.5" stroke-linecap="round"/>
      <ellipse cx="128" cy="98" rx="56" ry="12" fill="${C.mint}" stroke="${C.ink}" stroke-width="3.5"/>
      <ellipse cx="128" cy="96" rx="42" ry="7" fill="#C5E6D6"/>
      <path d="M92 90h72" stroke="${C.green}" stroke-width="3" stroke-linecap="round"/>
      <circle cx="128" cy="62" r="4" fill="${C.gold}" stroke="${C.ink}" stroke-width="2.5"/>
    </g>`,
  },
  chef: {
    front: `
    <g>
      <path d="M96 96c-8-8-10-28 4-38 8-16 28-20 36-8 10-12 30-8 36 8 14 8 12 30 2 38z" fill="${C.cream}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M108 62c8-8 18-8 24 0 8-8 20-6 24 2" fill="none" stroke="#E8D9C4" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M100 78c10 6 46 6 56 0" fill="none" stroke="#E8D9C4" stroke-width="3" stroke-linecap="round"/>
      <rect x="98" y="90" width="60" height="16" rx="4" fill="${C.cream}" stroke="${C.ink}" stroke-width="3.5"/>
      <path d="M104 98h48" stroke="${C.green}" stroke-width="3" stroke-linecap="round"/>
    </g>`,
  },
  cap: {
    front: `
    <g>
      <path d="M86 100c8-36 76-40 88-4l-4 12H90z" fill="${C.green}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M96 82c16-10 52-12 68-2" fill="none" stroke="${C.greenMid}" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M168 100c18 4 36 10 40 18-16 4-34 0-46-8z" fill="${C.greenDark}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <circle cx="128" cy="70" r="5" fill="${C.soft}" stroke="${C.ink}" stroke-width="2.5"/>
      <path d="M90 100h84" stroke="${C.ink}" stroke-width="3"/>
      <path d="M118 78h20" stroke="${C.cream}" stroke-width="3" stroke-linecap="round"/>
    </g>`,
  },
  halo: {
    front: `
    <g>
      <!-- Soft rays tie the ring to the crown so it stays one island. -->
      <path d="M112 78l-6-22M128 74l0-24M144 78l6-22" stroke="${C.soft}" stroke-width="5" stroke-linecap="round"/>
      <path d="M112 78l-6-22M128 74l0-24M144 78l6-22" stroke="${C.gold}" stroke-width="2.5" stroke-linecap="round"/>
      <ellipse cx="128" cy="52" rx="42" ry="14" fill="none" stroke="${C.gold}" stroke-width="5"/>
      <ellipse cx="128" cy="52" rx="42" ry="14" fill="none" stroke="${C.soft}" stroke-width="2.5"/>
      <ellipse cx="128" cy="50" rx="28" ry="7" fill="none" stroke="${C.cream}" stroke-width="2.5" opacity="0.85"/>
      <path d="M96 48c8-6 20-8 28-6" fill="none" stroke="${C.white}" stroke-width="2.5" opacity="0.7" stroke-linecap="round"/>
    </g>`,
  },
  horns: {
    front: `
    <g>
      <path d="M96 96c-4-28 4-48 18-56 2 16-2 34-8 50z" fill="#C43B4A" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M160 96c4-28-4-48-18-56-2 16 2 34 8 50z" fill="#C43B4A" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M104 70c4-12 8-20 12-26" fill="none" stroke="#E86A74" stroke-width="3" stroke-linecap="round"/>
      <path d="M152 70c-4-12-8-20-12-26" fill="none" stroke="#E86A74" stroke-width="3" stroke-linecap="round"/>
      <path d="M100 92c8 4 16 4 22 0M134 92c8 4 16 4 22 0" fill="none" stroke="${C.ink}" stroke-width="3" stroke-linecap="round"/>
    </g>`,
  },
  "round-glasses": {
    behind: `
    <g>
      <path d="M80 134c-12 4-18 14-14 22" fill="none" stroke="${C.ink}" stroke-width="3" stroke-linecap="round"/>
      <path d="M150 128c14 4 20 14 16 24" fill="none" stroke="${C.ink}" stroke-width="3" stroke-linecap="round"/>
    </g>`,
    front: `
    <g>
      <circle cx="104" cy="133" r="16" fill="${C.cream}" fill-opacity="0.28" stroke="${C.ink}" stroke-width="3.5"/>
      <circle cx="130" cy="128" r="16" fill="${C.cream}" fill-opacity="0.28" stroke="${C.ink}" stroke-width="3.5"/>
      <path d="M120 131c3-4 7-4 10 0" fill="none" stroke="${C.ink}" stroke-width="3" stroke-linecap="round"/>
      <path d="M96 126c4-4 10-5 14-2" fill="none" stroke="${C.white}" stroke-width="2.5" opacity="0.7" stroke-linecap="round"/>
      <path d="M122 121c4-4 10-5 14-2" fill="none" stroke="${C.white}" stroke-width="2.5" opacity="0.7" stroke-linecap="round"/>
    </g>`,
  },
  "heart-glasses": {
    behind: `
    <g>
      <path d="M78 136c-12 6-16 16-10 24" fill="none" stroke="${C.pink}" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M152 130c14 6 18 16 12 26" fill="none" stroke="${C.pink}" stroke-width="3.5" stroke-linecap="round"/>
    </g>`,
    front: `
    <g>
      <path d="M104 146c-16-10-22-24-10-32 8-6 14 0 16 6 2-6 8-12 16-6 12 8 6 22-10 32z" fill="${C.pink}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M130 140c-16-10-22-24-10-32 8-6 14 0 16 6 2-6 8-12 16-6 12 8 6 22-10 32z" fill="#F7A8C8" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M120 132c3-4 8-4 10 0" fill="none" stroke="${C.ink}" stroke-width="3" stroke-linecap="round"/>
      <path d="M96 124c4-4 8-4 12-2" fill="none" stroke="${C.white}" stroke-width="2.5" opacity="0.65" stroke-linecap="round"/>
      <path d="M122 118c4-4 8-4 12-2" fill="none" stroke="${C.white}" stroke-width="2.5" opacity="0.65" stroke-linecap="round"/>
    </g>`,
  },
  "star-glasses": {
    behind: `
    <g>
      <path d="M78 136c-12 6-16 16-10 24" fill="none" stroke="${C.gold}" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M152 130c14 6 18 16 12 26" fill="none" stroke="${C.gold}" stroke-width="3.5" stroke-linecap="round"/>
    </g>`,
    front: `
    <g>
      <path d="M104 118l5 10 11 2-8 8 2 11-10-6-10 6 2-11-8-8 11-2z" fill="${C.soft}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M130 113l5 10 11 2-8 8 2 11-10-6-10 6 2-11-8-8 11-2z" fill="${C.gold}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M120 130c3-4 8-4 10 0" fill="none" stroke="${C.ink}" stroke-width="3" stroke-linecap="round"/>
      <circle cx="104" cy="132" r="3" fill="${C.cream}" opacity="0.7"/>
      <circle cx="130" cy="127" r="3" fill="${C.cream}" opacity="0.7"/>
    </g>`,
  },
  monocle: {
    front: `
    <g>
      <circle cx="128" cy="128" r="16" fill="${C.cream}" fill-opacity="0.25" stroke="${C.gold}" stroke-width="4"/>
      <circle cx="128" cy="128" r="16" fill="none" stroke="${C.ink}" stroke-width="3"/>
      <path d="M120 122c4-4 10-4 14 0" fill="none" stroke="${C.white}" stroke-width="2.5" opacity="0.7" stroke-linecap="round"/>
      <path d="M142 136c8 10 10 24 4 36" fill="none" stroke="${C.gold}" stroke-width="3" stroke-linecap="round"/>
      <circle cx="146" cy="174" r="4" fill="${C.gold}" stroke="${C.ink}" stroke-width="2.5"/>
    </g>`,
  },
  "ski-goggles": {
    behind: `
    <g>
      <path d="M70 128c-8 20 4 40 22 44" fill="none" stroke="${C.greenDark}" stroke-width="4" stroke-linecap="round"/>
      <path d="M186 124c10 20-2 42-22 46" fill="none" stroke="${C.greenDark}" stroke-width="4" stroke-linecap="round"/>
      <path d="M74 120c20-10 88-12 112 0" fill="none" stroke="${C.ink}" stroke-width="4" stroke-linecap="round"/>
    </g>`,
    front: `
    <g>
      <path d="M78 118c8-16 92-18 104 0 4 16-4 30-18 32H96c-14-2-22-16-18-32z" fill="#3A4550" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M88 124c10-10 70-12 84 0 2 10-4 20-14 22H102c-10-2-16-12-14-22z" fill="${C.cyan}" stroke="${C.ink}" stroke-width="3"/>
      <path d="M96 128c16-6 52-6 68 0" fill="none" stroke="${C.white}" stroke-width="3" opacity="0.5" stroke-linecap="round"/>
      <path d="M80 120h16M164 118h16" stroke="${C.soft}" stroke-width="4" stroke-linecap="round"/>
    </g>`,
  },
  bowtie: {
    front: `
    <g>
      <path d="M116 166c-16-12-28-4-26 8 2 10 14 12 26 4 12 8 24 6 26-4 2-12-10-20-26-8z" fill="${C.green}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M106 170c-6-4-12-2-12 4 0 4 6 6 12 2z" fill="${C.greenMid}"/>
      <path d="M138 170c6-4 12-2 12 4 0 4-6 6-12 2z" fill="${C.greenMid}"/>
      <circle cx="122" cy="172" r="6" fill="${C.gold}" stroke="${C.ink}" stroke-width="2.5"/>
      <circle cx="122" cy="172" r="2" fill="${C.soft}"/>
    </g>`,
  },
  scarf: {
    behind: `
    <g>
      <path d="M72 164c-6 22 12 42 34 40 12-2 16-14 8-24 14 14 36 16 48 2 10 16 32 18 42 2 6-14-4-26-18-26" fill="${C.green}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
    </g>`,
    front: `
    <g>
      <path d="M90 168c12-8 28-6 36 4 8-10 26-12 38-2-8 12-22 16-36 10-12 8-28 6-38-12z" fill="${C.greenMid}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M98 174c10 4 22 4 30 0M134 174c10 4 20 4 28-2" fill="none" stroke="${C.cream}" stroke-width="3" stroke-linecap="round"/>
      <path d="M148 180c8 16 6 30-4 38 12-2 22-12 22-26-6 4-12 0-18-12z" fill="${C.green}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M154 198h12M152 208h10" stroke="${C.cream}" stroke-width="2.5" stroke-linecap="round"/>
    </g>`,
  },
  mustache: {
    front: `
    <g>
      <path d="M92 150c8-10 20-8 26 0 6-8 18-10 26 0 4 8-2 14-10 12-8 8-20 8-28 0-8 2-14-4-14-12z" fill="${C.brown}" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M100 152c6-4 12-2 16 2M128 154c4-4 10-6 16-2" fill="none" stroke="#8A5538" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M90 154c-6 4-8 12-2 14M154 154c6 4 8 12 2 14" fill="none" stroke="${C.brown}" stroke-width="3.5" stroke-linecap="round"/>
    </g>`,
  },
  bandana: {
    front: `
    <g>
      <path d="M80 100c10-28 86-30 100 0l-6 14H86z" fill="#C43B4A" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M90 96c16-8 64-8 80 2" fill="none" stroke="#E86A74" stroke-width="3.5" stroke-linecap="round"/>
      <circle cx="108" cy="92" r="3" fill="${C.cream}"/>
      <circle cx="128" cy="88" r="3" fill="${C.cream}"/>
      <circle cx="148" cy="92" r="3" fill="${C.cream}"/>
      <path d="M168 104c14 6 22 18 16 28-10-4-16-12-18-22z" fill="#C43B4A" stroke="${C.ink}" stroke-width="3.5" stroke-linejoin="round"/>
      <path d="M176 118c8 10 6 20-2 24" fill="none" stroke="#E86A74" stroke-width="2.5" stroke-linecap="round"/>
      <path d="M84 108h92" stroke="${C.ink}" stroke-width="3"/>
    </g>`,
  },
  chain: {
    front: `
    <g>
      <path d="M92 168c10 18 52 22 72 4" fill="none" stroke="${C.gold}" stroke-width="4" stroke-linecap="round"/>
      <ellipse cx="100" cy="176" rx="6" ry="8" fill="none" stroke="${C.gold}" stroke-width="3.5" transform="rotate(-20 100 176)"/>
      <ellipse cx="114" cy="184" rx="6" ry="8" fill="none" stroke="${C.gold}" stroke-width="3.5" transform="rotate(-8 114 184)"/>
      <ellipse cx="128" cy="188" rx="6" ry="8" fill="none" stroke="${C.gold}" stroke-width="3.5"/>
      <ellipse cx="142" cy="184" rx="6" ry="8" fill="none" stroke="${C.gold}" stroke-width="3.5" transform="rotate(8 142 184)"/>
      <ellipse cx="156" cy="176" rx="6" ry="8" fill="none" stroke="${C.gold}" stroke-width="3.5" transform="rotate(20 156 176)"/>
      <ellipse cx="100" cy="176" rx="6" ry="8" fill="none" stroke="${C.ink}" stroke-width="2.5" transform="rotate(-20 100 176)"/>
      <ellipse cx="128" cy="188" rx="6" ry="8" fill="none" stroke="${C.ink}" stroke-width="2.5"/>
      <ellipse cx="156" cy="176" rx="6" ry="8" fill="none" stroke="${C.ink}" stroke-width="2.5" transform="rotate(20 156 176)"/>
      <circle cx="128" cy="198" r="6" fill="${C.soft}" stroke="${C.ink}" stroke-width="2.5"/>
    </g>`,
  },
  blush: {
    front: `
    <g>
      <ellipse cx="92" cy="148" rx="12" ry="7" fill="${C.pink}" opacity="0.85"/>
      <ellipse cx="142" cy="144" rx="12" ry="7" fill="${C.pink}" opacity="0.85"/>
      <ellipse cx="92" cy="148" rx="12" ry="7" fill="none" stroke="${C.ink}" stroke-width="2.5" opacity="0.25"/>
      <ellipse cx="142" cy="144" rx="12" ry="7" fill="none" stroke="${C.ink}" stroke-width="2.5" opacity="0.25"/>
      <circle cx="88" cy="146" r="2" fill="${C.cream}" opacity="0.7"/>
      <circle cx="138" cy="142" r="2" fill="${C.cream}" opacity="0.7"/>
    </g>`,
  },
  sparkles: {
    front: `
    <g>
      <!-- Stars sit on the bean body (overlap coral) — no floating islands. -->
      <path d="M96 108l6 12 13 3-13 5-6 12-6-12-13-5 13-3z" fill="${C.soft}" stroke="${C.ink}" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M156 100l7 14 14 3-14 6-7 14-7-14-14-6 14-3z" fill="${C.gold}" stroke="${C.ink}" stroke-width="3" stroke-linejoin="round"/>
      <path d="M164 152l5 10 10 2-10 4-5 10-5-10-10-4 10-2z" fill="${C.pink}" stroke="${C.ink}" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M92 156l5 10 10 2-10 4-5 10-5-10-10-4 10-2z" fill="${C.cyan}" stroke="${C.ink}" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M128 88l4 8 8 2-8 3-4 8-4-8-8-3 8-2z" fill="${C.cream}" stroke="${C.ink}" stroke-width="2.5" stroke-linejoin="round"/>
      <circle cx="118" cy="148" r="3.5" fill="${C.soft}" stroke="${C.ink}" stroke-width="2"/>
      <circle cx="142" cy="146" r="3.5" fill="${C.gold}" stroke="${C.ink}" stroke-width="2"/>
    </g>`,
  },
};

const IDS = Object.keys(ACCESSORIES);

function svgFor(id) {
  const acc = ACCESSORIES[id] || {};
  // Face props that fully cover eyes — omit default dots so nothing peeks.
  const hideEyes =
    id === "cyber-visor" ||
    id === "spa" ||
    id === "aviator" ||
    id === "ski-goggles" ||
    id === "heart-glasses" ||
    id === "star-glasses";
  const hideMouth = id === "grill" || id === "clown" || id === "mustache";
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${OUT}" height="${OUT}" viewBox="0 0 ${OUT} ${OUT}">
  ${acc.behind || ""}
  ${beanBody({ eyes: !hideEyes, mouth: !hideMouth })}
  ${acc.front || ""}
</svg>`;
}

function isCoral(r, g, b, a) {
  if (a < 40) return false;
  // Match #E76F4E deep coral; allow mild shading
  if (r < 180 || r > 250) return false;
  if (g < 70 || g > 160) return false;
  if (b < 40 || b > 120) return false;
  if (r <= g + 30) return false;
  if (g <= b) return false;
  return true;
}

function coralBBox(data, w, h) {
  let minX = w,
    minY = h,
    maxX = 0,
    maxY = 0,
    count = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (isCoral(data[i], data[i + 1], data[i + 2], data[i + 3])) {
        count++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (!count) return null;
  return {
    minX,
    minY,
    maxX,
    maxY,
    bw: maxX - minX + 1,
    bh: maxY - minY + 1,
    cx: (minX + maxX) / 2,
    base: maxY,
    count,
  };
}

/**
 * Measure coral body on a BODY-ONLY render, then apply that same scale +
 * translate to every avatar. Accessories must not change body sizing —
 * measuring coral after hats/visors shrink the mask and blow up scale.
 */
async function bodyOnlyTransform() {
  const svg = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${OUT}" height="${OUT}" viewBox="0 0 ${OUT} ${OUT}">
  ${beanBody()}
</svg>`);
  const png = await sharp(svg).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const box = coralBBox(png.data, png.info.width, png.info.height);
  if (!box) throw new Error("body-only coral mask empty");

  // Uniform scale from both axes so body W and H match targets
  const s = (BODY_W / box.bw + BODY_H / box.bh) / 2;
  return {
    s,
    // placement after scale
    left: Math.round(BODY_CX - box.cx * s),
    top: Math.round(BODY_BASE - box.base * s),
    srcW: png.info.width,
    srcH: png.info.height,
    box,
  };
}

async function applyTransform(pngBuf, xf) {
  const scaledW = Math.max(1, Math.round(xf.srcW * xf.s));
  const scaledH = Math.max(1, Math.round(xf.srcH * xf.s));
  const pad = 128;
  const composed = await sharp({
    create: {
      width: OUT + pad * 2,
      height: OUT + pad * 2,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([
      {
        input: await sharp(pngBuf)
          .resize(scaledW, scaledH, { kernel: "lanczos3" })
          .ensureAlpha()
          .toBuffer(),
        left: xf.left + pad,
        top: xf.top + pad,
      },
    ])
    .png()
    .toBuffer();

  return sharp(composed)
    .extract({ left: pad, top: pad, width: OUT, height: OUT })
    .png()
    .toBuffer();
}

function contentBBox(data, w, h) {
  let minX = w,
    minY = h,
    maxX = 0,
    maxY = 0,
    count = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3] > 20) {
        count++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (!count) return null;
  return {
    minX,
    minY,
    maxX,
    maxY,
    tw: maxX - minX + 1,
    th: maxY - minY + 1,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}

/** Target fill of bean+accessory inside the square canvas (even margins). */
const CONTENT_FILL = 0.88;

/**
 * Per-avatar upscale so bean+accessory fills CONTENT_FILL of the tile,
 * content-centered with even margins. Tall hats stay fully visible.
 */
async function packContent(pngBuf) {
  const { data, info } = await sharp(pngBuf)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const box = contentBBox(data, info.width, info.height);
  if (!box) throw new Error("empty content for pack");

  const scale = (OUT * CONTENT_FILL) / Math.max(box.tw, box.th);
  const scaledW = Math.max(1, Math.round(OUT * scale));
  const scaledH = Math.max(1, Math.round(OUT * scale));
  const pad = 160;
  const scaled = await sharp(pngBuf)
    .resize(scaledW, scaledH, { kernel: "lanczos3" })
    .ensureAlpha()
    .toBuffer();
  const left = Math.round(OUT / 2 - box.cx * scale);
  const top = Math.round(OUT / 2 - box.cy * scale);

  const composed = await sharp({
    create: {
      width: OUT + pad * 2,
      height: OUT + pad * 2,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: scaled, left: left + pad, top: top + pad }])
    .png()
    .toBuffer();

  return sharp(composed)
    .extract({ left: pad, top: pad, width: OUT, height: OUT })
    .webp({ quality: 92, alphaQuality: 100, effort: 5 })
    .toBuffer();
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const xf = await bodyOnlyTransform();
  console.log(
    `body-only coral ${xf.box.bw}×${xf.box.bh} → scale ${xf.s.toFixed(4)} place (${xf.left},${xf.top})`,
  );

  // Pass 1: body-locked PNGs (identical kidney before fill-pack)
  const locked = [];
  for (const id of IDS) {
    const svg = Buffer.from(svgFor(id));
    const png = await sharp(svg).png().toBuffer();
    const lockedPng = await applyTransform(png, xf);
    locked.push({ id, png: lockedPng });
  }

  // Pass 2: per-avatar content pack → ~88% fill, even margins
  const fills = [];
  for (const { id, png } of locked) {
    const webp = await packContent(png);
    await fs.promises.writeFile(path.join(OUT_DIR, `${id}.webp`), webp);

    const { data, info } = await sharp(webp)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const content = contentBBox(data, info.width, info.height);
    const fill = Math.max(content.tw, content.th) / OUT;
    fills.push(fill);
    // edge clearance — nothing clipped
    const edge = Math.min(
      content.minX,
      content.minY,
      info.width - 1 - content.maxX,
      info.height - 1 - content.maxY,
    );
    if (edge < 8) {
      throw new Error(`${id} too close to edge (pad=${edge}px)`);
    }
    if (fill < 0.84 || fill > 0.92) {
      throw new Error(`${id} fill ${(fill * 100).toFixed(1)}% outside 84–92%`);
    }
    console.log(
      `wrote ${id.padEnd(12)} content ${content.tw}×${content.th} fill=${(fill * 100).toFixed(0)}% edge=${edge}px`,
    );
  }

  // uniqueness check — no two files may be byte-identical
  const hashes = new Map();
  for (const id of IDS) {
    const buf = fs.readFileSync(path.join(OUT_DIR, `${id}.webp`));
    const key = buf.toString("binary");
    if (hashes.has(key)) {
      throw new Error(`${id} is byte-identical to ${hashes.get(key)}`);
    }
    hashes.set(key, id);
  }

  const minFill = Math.min(...fills);
  const maxFill = Math.max(...fills);
  console.log(
    `rendered ${IDS.length} unique avatars; fill ${(minFill * 100).toFixed(0)}–${(maxFill * 100).toFixed(0)}%`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
