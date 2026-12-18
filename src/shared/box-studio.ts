import {
  createDefaultBoxBuilderConfig,
  type BoxAvatarPosition,
  type BoxAvatarRing,
  type BoxAvatarShape,
  type BoxBuilderConfig,
  type BoxDecoIconId,
  type BoxDecoPlacement,
  type BoxDialogueStyle,
  type BoxFrameStyle,
  type BoxPaddingSize,
  type BoxShadowIntensity,
  type PersonaMessageStyleConfig,
} from "./types";

// ---------------------------------------------------------------------------
// Pre-Made Decorative SVG Icons (pure geometry — no CSS parens/semicolons!)
// ---------------------------------------------------------------------------

export interface BoxDecoIconDef {
  id: BoxDecoIconId;
  label: string;
  svgInner: string;
}

export const BOX_DECO_ICONS: readonly BoxDecoIconDef[] = [
  { id: "none", label: "None", svgInner: "" },
  {
    id: "candy",
    label: "Candy",
    svgInner:
      '<path fill="currentColor" d="M8.5 7.5a5 5 0 0 1 7.1 0l.9.9a5 5 0 0 1 0 7.1l-.9.9a5 5 0 0 1-7.1 0l-.9-.9a5 5 0 0 1 0-7.1l.9-.9zm-2.4 7.7L2.5 16l2 2-1 3 3-1 2 2 .8-3.6-3.2-3.2zM14.7 5.6L15.5 2l2 2 3-1-1 3 2 2-3.6.8-3.2-3.2z"/><path fill="none" stroke="#ffffff" stroke-opacity="0.55" stroke-width="1.5" stroke-linecap="round" d="M9.8 10.2c1.4-.4 3.2.5 3.9 1.9m-4.2 2.1c1.2-.2 2.5.4 3.1 1.5"/>',
  },
  {
    id: "skull",
    label: "Skull",
    svgInner:
      '<path fill="currentColor" d="M12 2.5C7 2.5 3.5 6 3.5 10.7c0 2.6 1.2 4.9 3.1 6.3V20a1.5 1.5 0 0 0 1.5 1.5h7.8a1.5 1.5 0 0 0 1.5-1.5v-3c1.9-1.4 3.1-3.7 3.1-6.3C20.5 6 17 2.5 12 2.5z"/><circle cx="9" cy="11.5" r="2.1" fill="#12121b"/><circle cx="15" cy="11.5" r="2.1" fill="#12121b"/><path fill="#12121b" d="M12 13.7l-1.3 2h2.6L12 13.7z"/><path stroke="#12121b" stroke-width="1.4" stroke-linecap="round" d="M9.5 18.5v2.5M12 18.5v2.5M14.5 18.5v2.5"/>',
  },
  {
    id: "cherries",
    label: "Cherries",
    svgInner:
      '<path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" d="M12 4.2c-2.6 2.8-4.5 6-5.2 9.3M12 4.2c2.2 2.8 4 6.2 5 9.6"/><path fill="currentColor" opacity="0.88" d="M12 4.2c2.2-1.8 5.2-1.6 6.4.4-1.8 1.6-4.4 1.4-6.4-.4z"/><circle cx="7" cy="16.5" r="4.1" fill="currentColor"/><circle cx="16.5" cy="17.1" r="4" fill="currentColor"/><circle cx="5.6" cy="15.2" r="1" fill="#ffffff" opacity="0.5"/><circle cx="15.1" cy="15.8" r="1" fill="#ffffff" opacity="0.5"/>',
  },
  {
    id: "heart",
    label: "Heart",
    svgInner:
      '<path fill="currentColor" d="M12 20.6l-1.4-1.3C5.4 14.6 2.2 11.7 2.2 8.1A4.9 4.9 0 0 1 7.2 3.2c1.8 0 3.5.9 4.8 2.3a6.5 6.5 0 0 1 4.8-2.3 4.9 4.9 0 0 1 5 4.9c0 3.6-3.2 6.5-8.4 11.2L12 20.6z"/>',
  },
  {
    id: "sparkle",
    label: "Sparkle",
    svgInner:
      '<path fill="currentColor" d="M11.5 2l1.9 5.6L19 9.5l-5.6 1.9L11.5 17l-1.9-5.6L4 9.5l5.6-1.9L11.5 2zm6.8 12l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6zM5.5 15.5l.6 1.9 1.9.6-1.9.6-.6 1.9-.6-1.9-1.9-.6 1.9-.6.6-1.9z"/>',
  },
  {
    id: "crown",
    label: "Crown",
    svgInner:
      '<path fill="currentColor" d="M3 18.2h18l1.2-9.2-5.2 3.9-5-6.9-5 6.9-5.2-3.9L3 18.2zm0 2.3h18V22H3v-1.5z"/><circle cx="12" cy="4.4" r="1.3" fill="currentColor"/><circle cx="2.5" cy="7.4" r="1.1" fill="currentColor"/><circle cx="21.5" cy="7.4" r="1.1" fill="currentColor"/>',
  },
  {
    id: "moon",
    label: "Moon",
    svgInner:
      '<path fill="currentColor" d="M15.8 3.2a8.8 8.8 0 1 0 5.4 14.5 7.4 7.4 0 0 1-5.4-14.5z"/><path fill="currentColor" d="M17.5 4.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2z"/>',
  },
  {
    id: "butterfly",
    label: "Butterfly",
    svgInner:
      '<path fill="currentColor" d="M12 9.5C9.5 4 3 3.5 3 8.2c0 2.6 2.4 4.3 4.8 4.8-2 .8-3.6 2.4-3.2 4.5.5 2.4 3.6 3 6.4 0 .4-.4.7-1 1-1.6.3.6.6 1.2 1 1.6 2.8 3 5.9 2.4 6.4 0 .4-2.1-1.2-3.7-3.2-4.5 2.4-.5 4.8-2.2 4.8-4.8 0-4.7-6.5-4.2-9 1.3zm0 0v8"/>',
  },
  {
    id: "paw",
    label: "Paw",
    svgInner:
      '<circle cx="6.2" cy="8.8" r="2.1" fill="currentColor"/><circle cx="10.2" cy="6.2" r="2.1" fill="currentColor"/><circle cx="14.5" cy="6.4" r="2.1" fill="currentColor"/><circle cx="18" cy="9.2" r="2" fill="currentColor"/><path fill="currentColor" d="M12 11.2c-3.1 0-5.6 2.5-5.6 5 0 2 1.7 3.3 3.6 3.1 1.1-.1 1.4-.4 2-.4s.9.3 2 .4c1.9.2 3.6-1.1 3.6-3.1 0-2.5-2.5-5-5.6-5z"/>',
  },
  {
    id: "bow",
    label: "Bow",
    svgInner:
      '<path fill="currentColor" d="M12 10.6c-1.8-2.6-5.2-4.8-7.4-3.4-2.1 1.3-1.8 5.2.3 6.4 1.9 1.1 4.9-.5 6.4-2l-3.4 7.5 2.4-1.3 1.7 1.8V10.6zm0 0c1.8-2.6 5.2-4.8 7.4-3.4 2.1 1.3 1.8 5.2-.3 6.4-1.9 1.1-4.9-.5-6.4-2l3.4 7.5-2.4-1.3-1.7 1.8V10.6z"/><circle cx="12" cy="11.2" r="2" fill="currentColor"/>',
  },
  {
    id: "flower",
    label: "Flower",
    svgInner:
      '<circle cx="12" cy="6.2" r="3.3" fill="currentColor"/><circle cx="17.5" cy="10.2" r="3.3" fill="currentColor"/><circle cx="15.4" cy="16.6" r="3.3" fill="currentColor"/><circle cx="8.6" cy="16.6" r="3.3" fill="currentColor"/><circle cx="6.5" cy="10.2" r="3.3" fill="currentColor"/><circle cx="12" cy="12" r="2.5" fill="#fef08a"/>',
  },
  {
    id: "bat",
    label: "Bat",
    svgInner:
      '<path fill="currentColor" d="M12 8.8c-.9-1.4-1.4-2.8-1.4-2.8l-1.4 2.1C6.5 6.6 3.5 7.2 2 9.5c2 .6 3 2.1 2.8 4.2 1.8-.8 3.6-.5 4.8.8.8-.8 1.6-.6 2.4.7.8-1.3 1.6-1.5 2.4-.7 1.2-1.3 3-1.6 4.8-.8-.2-2.1.8-3.6 2.8-4.2-1.5-2.3-4.5-2.9-7.2-1.4L13.4 6s-.5 1.4-1.4 2.8z"/>',
  },
  {
    id: "star",
    label: "Star",
    svgInner:
      '<path fill="currentColor" d="M12 2.5l2.8 5.9 6.5.9-4.7 4.5 1.1 6.4L12 17.1l-5.7 3.1 1.1-6.4-4.7-4.5 6.5-.9L12 2.5z"/>',
  },
  {
    id: "music",
    label: "Music",
    svgInner:
      '<path fill="currentColor" d="M9 17.5a2.8 2.8 0 1 1-1.5-2.5V6.5l10.5-2V15a2.8 2.8 0 1 1-1.5-2.5V7.1l-7.5 1.4v9z"/>',
  },
] as const;

const VALID_FRAME_STYLES: readonly BoxFrameStyle[] = [
  "none",
  "solid",
  "double_ornate",
  "dashed_stitch",
  "neon_glow",
  "retro_bevel",
  "ribbon_accent",
  "lace_scallop",
];

const VALID_SHADOWS: readonly BoxShadowIntensity[] = [
  "none",
  "soft",
  "dramatic",
  "neon",
];

const VALID_DECO_ICONS: readonly BoxDecoIconId[] = BOX_DECO_ICONS.map((i) => i.id);

const VALID_DECO_PLACEMENTS: readonly BoxDecoPlacement[] = [
  "top_right",
  "top_left",
  "bottom_right",
  "bottom_left",
  "top_corners",
  "all_corners",
  "watermark",
];

const VALID_AVATAR_POSITIONS: readonly BoxAvatarPosition[] = [
  "default",
  "right",
  "left",
  "top_center",
  "hidden",
];

const VALID_AVATAR_SHAPES: readonly BoxAvatarShape[] = [
  "default",
  "circle",
  "rounded",
  "square",
  "arch",
];

const VALID_AVATAR_RINGS: readonly BoxAvatarRing[] = [
  "none",
  "frame_match",
  "double_ring",
];

const VALID_DIALOGUE_STYLES: readonly BoxDialogueStyle[] = [
  "normal",
  "bold",
  "glow",
  "pill_tint",
];

const VALID_PADDING_SIZES: readonly BoxPaddingSize[] = ["compact", "normal", "cozy"];

// ---------------------------------------------------------------------------
// Pre-Built Box Studio Presets (10 Curated Message Bodies)
// ---------------------------------------------------------------------------

export interface BoxStudioPreset {
  id: string;
  name: string;
  tagline: string;
  swatchColors: [string, string];
  config: BoxBuilderConfig;
}

export const BOX_STUDIO_PRESETS: readonly BoxStudioPreset[] = [
  {
    id: "kawaii_candy",
    name: "Sweet Candy",
    tagline: "Plush pastel frame & candy wrap",
    swatchColors: ["#432245", "#ff8fd4"],
    config: {
      presetId: "kawaii_candy",
      bodyBgMode: "gradient",
      bodyBgColor: "#331a39",
      bodyBgColor2: "#4b2349",
      bodyBgAngle: 135,
      bodyBgOpacity: 94,
      hideAvatarBg: false,
      textColor: "#fff1f8",
      dialogueColor: "#ff9de2",
      dialogueStyle: "bold",
      italicColor: "#e6b8dc",
      nameColor: "#ffd6f2",
      cornerUniform: true,
      cornerRadius: 24,
      cornerTL: 24,
      cornerTR: 24,
      cornerBR: 24,
      cornerBL: 24,
      paddingSize: "cozy",
      frameStyle: "dashed_stitch",
      frameColor: "#ff7bc9",
      frameAccentColor: "#f9a8d4",
      borderWidth: 2,
      shadowIntensity: "soft",
      decoIcon: "candy",
      decoPlacement: "top_corners",
      decoColor: "#ff9de2",
      decoSize: 24,
      decoOpacity: 85,
      avatarPosition: "right",
      avatarShape: "circle",
      avatarRing: "double_ring",
    },
  },
  {
    id: "gothic_velvet",
    name: "Gothic Velvet",
    tagline: "Velvet plum card, crimson frame & skull",
    swatchColors: ["#220d1a", "#e11d48"],
    config: {
      presetId: "gothic_velvet",
      bodyBgMode: "gradient",
      bodyBgColor: "#140912",
      bodyBgColor2: "#2a0e1d",
      bodyBgAngle: 160,
      bodyBgOpacity: 96,
      hideAvatarBg: true,
      textColor: "#f3e6ec",
      dialogueColor: "#fda4af",
      dialogueStyle: "glow",
      italicColor: "#c49aa8",
      nameColor: "#ffe4e6",
      cornerUniform: true,
      cornerRadius: 6,
      cornerTL: 6,
      cornerTR: 6,
      cornerBR: 6,
      cornerBL: 6,
      paddingSize: "normal",
      frameStyle: "double_ornate",
      frameColor: "#be123c",
      frameAccentColor: "#fb7185",
      borderWidth: 2,
      shadowIntensity: "dramatic",
      decoIcon: "skull",
      decoPlacement: "top_right",
      decoColor: "#fb7185",
      decoSize: 24,
      decoOpacity: 80,
      avatarPosition: "right",
      avatarShape: "arch",
      avatarRing: "frame_match",
    },
  },
  {
    id: "cherry_soda",
    name: "Cherry Pop",
    tagline: "Warm rose dark fizz & twin cherries",
    swatchColors: ["#3b1121", "#fb7185"],
    config: {
      presetId: "cherry_soda",
      bodyBgMode: "gradient",
      bodyBgColor: "#2d0e19",
      bodyBgColor2: "#441526",
      bodyBgAngle: 145,
      bodyBgOpacity: 94,
      hideAvatarBg: false,
      textColor: "#fff0f3",
      dialogueColor: "#ff758f",
      dialogueStyle: "pill_tint",
      italicColor: "#e8b4c0",
      nameColor: "#ffb3c1",
      cornerUniform: false,
      cornerRadius: 18,
      cornerTL: 22,
      cornerTR: 6,
      cornerBR: 22,
      cornerBL: 22,
      paddingSize: "normal",
      frameStyle: "lace_scallop",
      frameColor: "#fb7185",
      frameAccentColor: "#fda4af",
      borderWidth: 2,
      shadowIntensity: "soft",
      decoIcon: "cherries",
      decoPlacement: "bottom_left",
      decoColor: "#ff4d6d",
      decoSize: 26,
      decoOpacity: 88,
      avatarPosition: "right",
      avatarShape: "circle",
      avatarRing: "frame_match",
    },
  },
  {
    id: "celestial_dream",
    name: "Starlit Velvet",
    tagline: "Midnight indigo, gold filigree & moon",
    swatchColors: ["#111936", "#facc15"],
    config: {
      presetId: "celestial_dream",
      bodyBgMode: "gradient",
      bodyBgColor: "#0e1530",
      bodyBgColor2: "#1c244f",
      bodyBgAngle: 150,
      bodyBgOpacity: 95,
      hideAvatarBg: false,
      textColor: "#eef2ff",
      dialogueColor: "#fde047",
      dialogueStyle: "glow",
      italicColor: "#b8c3eb",
      nameColor: "#fef08a",
      cornerUniform: true,
      cornerRadius: 16,
      cornerTL: 16,
      cornerTR: 16,
      cornerBR: 16,
      cornerBL: 16,
      paddingSize: "cozy",
      frameStyle: "double_ornate",
      frameColor: "#eab308",
      frameAccentColor: "#fef08a",
      borderWidth: 1,
      shadowIntensity: "dramatic",
      decoIcon: "moon",
      decoPlacement: "top_corners",
      decoColor: "#fde047",
      decoSize: 24,
      decoOpacity: 82,
      avatarPosition: "right",
      avatarShape: "circle",
      avatarRing: "double_ring",
    },
  },
  {
    id: "cyber_neon",
    name: "Neon Terminal",
    tagline: "Crisp dark cyber frame & glowing cyan",
    swatchColors: ["#09131d", "#22d3ee"],
    config: {
      presetId: "cyber_neon",
      bodyBgMode: "solid",
      bodyBgColor: "#0b131e",
      bodyBgColor2: "#121f31",
      bodyBgAngle: 135,
      bodyBgOpacity: 95,
      hideAvatarBg: true,
      textColor: "#e2f5ff",
      dialogueColor: "#34d399",
      dialogueStyle: "bold",
      italicColor: "#8ec5de",
      nameColor: "#22d3ee",
      cornerUniform: false,
      cornerRadius: 6,
      cornerTL: 14,
      cornerTR: 2,
      cornerBR: 14,
      cornerBL: 2,
      paddingSize: "normal",
      frameStyle: "neon_glow",
      frameColor: "#22d3ee",
      frameAccentColor: "#e879f9",
      borderWidth: 2,
      shadowIntensity: "neon",
      decoIcon: "sparkle",
      decoPlacement: "top_left",
      decoColor: "#22d3ee",
      decoSize: 22,
      decoOpacity: 90,
      avatarPosition: "left",
      avatarShape: "square",
      avatarRing: "frame_match",
    },
  },
  {
    id: "cottage_letter",
    name: "Parchment Letter",
    tagline: "Cozy sepia stationery, stitch & ribbon bow",
    swatchColors: ["#2d231b", "#e8b48c"],
    config: {
      presetId: "cottage_letter",
      bodyBgMode: "gradient",
      bodyBgColor: "#241b15",
      bodyBgColor2: "#34271e",
      bodyBgAngle: 165,
      bodyBgOpacity: 96,
      hideAvatarBg: false,
      textColor: "#f7ede2",
      dialogueColor: "#fbcfe8",
      dialogueStyle: "normal",
      italicColor: "#d6bfae",
      nameColor: "#fde68a",
      cornerUniform: true,
      cornerRadius: 10,
      cornerTL: 10,
      cornerTR: 10,
      cornerBR: 10,
      cornerBL: 10,
      paddingSize: "cozy",
      frameStyle: "dashed_stitch",
      frameColor: "#d6a47c",
      frameAccentColor: "#f3d5b5",
      borderWidth: 1,
      shadowIntensity: "soft",
      decoIcon: "bow",
      decoPlacement: "top_right",
      decoColor: "#f9a8d4",
      decoSize: 24,
      decoOpacity: 80,
      avatarPosition: "top_center",
      avatarShape: "rounded",
      avatarRing: "frame_match",
    },
  },
  {
    id: "retro_y2k",
    name: "Y2K Pixel",
    tagline: "Chunky bevel frame & iridescent lilac",
    swatchColors: ["#1f1e3f", "#a78bfa"],
    config: {
      presetId: "retro_y2k",
      bodyBgMode: "gradient",
      bodyBgColor: "#1d1b3a",
      bodyBgColor2: "#2c2459",
      bodyBgAngle: 120,
      bodyBgOpacity: 96,
      hideAvatarBg: true,
      textColor: "#f1f0ff",
      dialogueColor: "#f0abfc",
      dialogueStyle: "pill_tint",
      italicColor: "#bab5e8",
      nameColor: "#a5f3fc",
      cornerUniform: true,
      cornerRadius: 4,
      cornerTL: 4,
      cornerTR: 4,
      cornerBR: 4,
      cornerBL: 4,
      paddingSize: "normal",
      frameStyle: "retro_bevel",
      frameColor: "#c084fc",
      frameAccentColor: "#38bdf8",
      borderWidth: 2,
      shadowIntensity: "none",
      decoIcon: "butterfly",
      decoPlacement: "top_right",
      decoColor: "#f0abfc",
      decoSize: 24,
      decoOpacity: 85,
      avatarPosition: "left",
      avatarShape: "square",
      avatarRing: "double_ring",
    },
  },
  {
    id: "royal_crest",
    name: "Royal Crest",
    tagline: "Regal burgundy & gilded crown border",
    swatchColors: ["#2d1122", "#fbbf24"],
    config: {
      presetId: "royal_crest",
      bodyBgMode: "gradient",
      bodyBgColor: "#250f1e",
      bodyBgColor2: "#17142b",
      bodyBgAngle: 155,
      bodyBgOpacity: 96,
      hideAvatarBg: false,
      textColor: "#faf5ff",
      dialogueColor: "#fde68a",
      dialogueStyle: "bold",
      italicColor: "#d9c2d1",
      nameColor: "#fbbf24",
      cornerUniform: true,
      cornerRadius: 12,
      cornerTL: 12,
      cornerTR: 12,
      cornerBR: 12,
      cornerBL: 12,
      paddingSize: "cozy",
      frameStyle: "double_ornate",
      frameColor: "#d97706",
      frameAccentColor: "#fcd34d",
      borderWidth: 2,
      shadowIntensity: "dramatic",
      decoIcon: "crown",
      decoPlacement: "watermark",
      decoColor: "#fbbf24",
      decoSize: 26,
      decoOpacity: 20,
      avatarPosition: "top_center",
      avatarShape: "arch",
      avatarRing: "double_ring",
    },
  },
  {
    id: "frost_glass",
    name: "Frosted Crystal",
    tagline: "Translucent glacial cyan & crisp corners",
    swatchColors: ["#132638", "#7dd3fc"],
    config: {
      presetId: "frost_glass",
      bodyBgMode: "gradient",
      bodyBgColor: "#0f2133",
      bodyBgColor2: "#1b334b",
      bodyBgAngle: 140,
      bodyBgOpacity: 78,
      hideAvatarBg: false,
      textColor: "#f0f9ff",
      dialogueColor: "#7dd3fc",
      dialogueStyle: "glow",
      italicColor: "#bae6fd",
      nameColor: "#e0f2fe",
      cornerUniform: true,
      cornerRadius: 20,
      cornerTL: 20,
      cornerTR: 20,
      cornerBR: 20,
      cornerBL: 20,
      paddingSize: "normal",
      frameStyle: "solid",
      frameColor: "#38bdf8",
      frameAccentColor: "#bae6fd",
      borderWidth: 1,
      shadowIntensity: "soft",
      decoIcon: "star",
      decoPlacement: "all_corners",
      decoColor: "#bae6fd",
      decoSize: 18,
      decoOpacity: 65,
      avatarPosition: "default",
      avatarShape: "circle",
      avatarRing: "frame_match",
    },
  },
  {
    id: "minimal_clean",
    name: "Clean Accent",
    tagline: "Sleek ribbon bar with zero clutter",
    swatchColors: ["#1b192b", "#8b7cf8"],
    config: createDefaultBoxBuilderConfig(),
  },
];

export interface BoxCornerPreset {
  id: string;
  label: string;
  uniform: boolean;
  radius: number;
  tl: number;
  tr: number;
  br: number;
  bl: number;
}

export const BOX_CORNER_PRESETS: readonly BoxCornerPreset[] = [
  { id: "sharp", label: "Sharp", uniform: true, radius: 4, tl: 4, tr: 4, br: 4, bl: 4 },
  { id: "soft", label: "Soft", uniform: true, radius: 14, tl: 14, tr: 14, br: 14, bl: 14 },
  { id: "plush", label: "Plush", uniform: true, radius: 26, tl: 26, tr: 26, br: 26, bl: 26 },
  { id: "speech_right", label: "Tail Right", uniform: false, radius: 18, tl: 20, tr: 20, br: 4, bl: 20 },
  { id: "speech_left", label: "Tail Left", uniform: false, radius: 18, tl: 20, tr: 20, br: 20, bl: 4 },
  { id: "leaf", label: "Petal", uniform: false, radius: 18, tl: 24, tr: 4, br: 24, bl: 4 },
];

// ---------------------------------------------------------------------------
// Sanitization & Preset Helpers
// ---------------------------------------------------------------------------

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const num = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : Number.NaN;
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const [, a, b, c] = trimmed.match(/^#(.)(.)(.)$/)!;
    return `#${a}${a}${b}${b}${c}${c}`.toLowerCase();
  }
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (/^#[0-9a-f]{8}$/i.test(trimmed)) {
    return trimmed.slice(0, 7).toLowerCase();
  }
  return fallback;
}

export function hexToRgba(hex: string, opacityPct: number): string {
  const safe = sanitizeHexColor(hex, "#1b192b");
  const r = Number.parseInt(safe.slice(1, 3), 16);
  const g = Number.parseInt(safe.slice(3, 5), 16);
  const b = Number.parseInt(safe.slice(5, 7), 16);
  const alpha = Math.max(0, Math.min(1, opacityPct / 100));
  const roundedAlpha = Math.round(alpha * 100) / 100;
  return `rgba(${r}, ${g}, ${b}, ${roundedAlpha})`;
}

export function sanitizeBoxBuilderConfig(
  raw: Partial<BoxBuilderConfig> | Record<string, unknown> | undefined | null,
  fallback?: BoxBuilderConfig,
): BoxBuilderConfig {
  const base = fallback ? { ...fallback } : createDefaultBoxBuilderConfig();
  if (!raw || typeof raw !== "object") return base;
  const rec = raw as Record<string, unknown>;

  const presetId =
    typeof rec.presetId === "string" && rec.presetId.trim()
      ? rec.presetId.trim().slice(0, 48)
      : base.presetId;

  const bodyBgMode = rec.bodyBgMode === "solid" || rec.bodyBgMode === "gradient" ? rec.bodyBgMode : base.bodyBgMode;

  const frameStyle = VALID_FRAME_STYLES.includes(rec.frameStyle as BoxFrameStyle)
    ? (rec.frameStyle as BoxFrameStyle)
    : base.frameStyle;

  const shadowIntensity = VALID_SHADOWS.includes(rec.shadowIntensity as BoxShadowIntensity)
    ? (rec.shadowIntensity as BoxShadowIntensity)
    : base.shadowIntensity;

  const decoIcon = VALID_DECO_ICONS.includes(rec.decoIcon as BoxDecoIconId)
    ? (rec.decoIcon as BoxDecoIconId)
    : base.decoIcon;

  const decoPlacement = VALID_DECO_PLACEMENTS.includes(rec.decoPlacement as BoxDecoPlacement)
    ? (rec.decoPlacement as BoxDecoPlacement)
    : base.decoPlacement;

  const avatarPosition = VALID_AVATAR_POSITIONS.includes(rec.avatarPosition as BoxAvatarPosition)
    ? (rec.avatarPosition as BoxAvatarPosition)
    : base.avatarPosition;

  const avatarShape = VALID_AVATAR_SHAPES.includes(rec.avatarShape as BoxAvatarShape)
    ? (rec.avatarShape as BoxAvatarShape)
    : base.avatarShape;

  const avatarRing = VALID_AVATAR_RINGS.includes(rec.avatarRing as BoxAvatarRing)
    ? (rec.avatarRing as BoxAvatarRing)
    : base.avatarRing;

  const dialogueStyle = VALID_DIALOGUE_STYLES.includes(rec.dialogueStyle as BoxDialogueStyle)
    ? (rec.dialogueStyle as BoxDialogueStyle)
    : base.dialogueStyle;

  const paddingSize = VALID_PADDING_SIZES.includes(rec.paddingSize as BoxPaddingSize)
    ? (rec.paddingSize as BoxPaddingSize)
    : base.paddingSize;

  return {
    presetId,
    bodyBgMode,
    bodyBgColor: sanitizeHexColor(rec.bodyBgColor, base.bodyBgColor),
    bodyBgColor2: sanitizeHexColor(rec.bodyBgColor2, base.bodyBgColor2),
    bodyBgAngle: clampInt(rec.bodyBgAngle, 0, 360, base.bodyBgAngle),
    bodyBgOpacity: clampInt(rec.bodyBgOpacity, 15, 100, base.bodyBgOpacity),
    hideAvatarBg: typeof rec.hideAvatarBg === "boolean" ? rec.hideAvatarBg : base.hideAvatarBg,
    textColor: sanitizeHexColor(rec.textColor, base.textColor),
    dialogueColor: sanitizeHexColor(rec.dialogueColor, base.dialogueColor),
    dialogueStyle,
    italicColor: sanitizeHexColor(rec.italicColor, base.italicColor),
    nameColor: sanitizeHexColor(rec.nameColor, base.nameColor),
    cornerUniform: typeof rec.cornerUniform === "boolean" ? rec.cornerUniform : base.cornerUniform,
    cornerRadius: clampInt(rec.cornerRadius, 0, 36, base.cornerRadius),
    cornerTL: clampInt(rec.cornerTL, 0, 36, base.cornerTL),
    cornerTR: clampInt(rec.cornerTR, 0, 36, base.cornerTR),
    cornerBR: clampInt(rec.cornerBR, 0, 36, base.cornerBR),
    cornerBL: clampInt(rec.cornerBL, 0, 36, base.cornerBL),
    paddingSize,
    frameStyle,
    frameColor: sanitizeHexColor(rec.frameColor, base.frameColor),
    frameAccentColor: sanitizeHexColor(rec.frameAccentColor, base.frameAccentColor),
    borderWidth: clampInt(rec.borderWidth, 1, 5, base.borderWidth),
    shadowIntensity,
    decoIcon,
    decoPlacement,
    decoColor: sanitizeHexColor(rec.decoColor, base.decoColor),
    decoSize: clampInt(rec.decoSize, 16, 44, base.decoSize),
    decoOpacity: clampInt(rec.decoOpacity, 10, 100, base.decoOpacity),
    avatarPosition,
    avatarShape,
    avatarRing,
  };
}

export function getBoxPresetById(presetId: string): BoxBuilderConfig | null {
  const found = BOX_STUDIO_PRESETS.find((p) => p.id === presetId);
  return found ? sanitizeBoxBuilderConfig(found.config) : null;
}

// ---------------------------------------------------------------------------
// SVG Render Helpers
// ---------------------------------------------------------------------------

export function renderBoxDecoIconSvg(
  iconId: BoxDecoIconId,
  color = "currentColor",
  size = 18,
): string {
  const def = BOX_DECO_ICONS.find((i) => i.id === iconId);
  if (!def || !def.svgInner) {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="7"/><path d="M9 9l6 6"/></svg>`;
  }
  const safeColor = color === "currentColor" ? "currentColor" : sanitizeHexColor(color, "#a78bfa");
  const inner = def.svgInner.replace(/currentColor/g, safeColor);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}">${inner}</svg>`;
}

export function buildBoxDecoIconDataUrl(iconId: BoxDecoIconId, color: string): string | null {
  if (iconId === "none") return null;
  const def = BOX_DECO_ICONS.find((i) => i.id === iconId);
  if (!def || !def.svgInner) return null;
  const safeColor = sanitizeHexColor(color, "#a78bfa");
  const colored = def.svgInner.replace(/currentColor/g, safeColor);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">${colored}</svg>`;
  const encoded = encodeURIComponent(svg).replace(/[()']/g, (ch) =>
    `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `url("data:image/svg+xml,${encoded}")`;
}

// ---------------------------------------------------------------------------
// Pure CSS Compiler (Scoper-Ready & Lumiverse-Compatible)
// ---------------------------------------------------------------------------

export function compileBoxBuilderCss(
  rawConfig?: Partial<BoxBuilderConfig> | null,
): string {
  const c = sanitizeBoxBuilderConfig(rawConfig);
  const rules: string[] = [];

  // 1. Body background & CSS vars
  const bgRgba1 = hexToRgba(c.bodyBgColor, c.bodyBgOpacity);
  const bgRgba2 = hexToRgba(c.bodyBgColor2, c.bodyBgOpacity);
  const bgDecl =
    c.bodyBgMode === "gradient"
      ? `background: linear-gradient(${c.bodyBgAngle}deg, ${bgRgba1} 0%, ${bgRgba2} 100%);`
      : `background: ${bgRgba1};`;

  const radiusCss = c.cornerUniform
    ? `${c.cornerRadius}px`
    : `${c.cornerTL}px ${c.cornerTR}px ${c.cornerBR}px ${c.cornerBL}px`;

  // 2. Shadow + Frame outer declarations
  let shadowDecl = "box-shadow: none;";
  if (c.shadowIntensity === "soft") {
    shadowDecl = "box-shadow: 0 4px 16px rgba(0, 0, 0, 0.28);";
  } else if (c.shadowIntensity === "dramatic") {
    shadowDecl = `box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55), 0 0 18px ${hexToRgba(c.frameColor, 28)};`;
  } else if (c.shadowIntensity === "neon") {
    shadowDecl = `box-shadow: 0 0 14px ${hexToRgba(c.frameColor, 72)}, 0 0 28px ${hexToRgba(c.frameAccentColor, 38)};`;
  }

  let borderDecl = "border: none;";
  let outlineDecl = "";
  let innerAfterRule = "";

  if (c.frameStyle === "solid") {
    borderDecl = `border: ${c.borderWidth}px solid ${c.frameColor};`;
  } else if (c.frameStyle === "double_ornate") {
    borderDecl = `border: ${c.borderWidth}px solid ${c.frameColor};`;
    const insetPx = c.borderWidth + 4;
    innerAfterRule = `&::after { content: ""; display: block; position: absolute; top: ${insetPx}px; right: ${insetPx}px; bottom: ${insetPx}px; left: ${insetPx}px; width: auto; height: auto; border: 1px solid ${hexToRgba(c.frameAccentColor, 82)}; border-radius: inherit; background: transparent; box-shadow: none; pointer-events: none; z-index: 2; }`;
  } else if (c.frameStyle === "dashed_stitch") {
    borderDecl = `border: ${c.borderWidth}px dashed ${c.frameColor};`;
    innerAfterRule = `&::after { content: ""; display: block; position: absolute; top: 5px; right: 5px; bottom: 5px; left: 5px; width: auto; height: auto; border: 1px dotted ${hexToRgba(c.frameAccentColor, 76)}; border-radius: inherit; background: transparent; box-shadow: none; pointer-events: none; z-index: 2; }`;
  } else if (c.frameStyle === "neon_glow") {
    borderDecl = `border: ${c.borderWidth}px solid ${c.frameColor};`;
    shadowDecl = `box-shadow: 0 0 12px ${hexToRgba(c.frameColor, 80)}, inset 0 0 12px ${hexToRgba(c.frameAccentColor, 36)};`;
  } else if (c.frameStyle === "retro_bevel") {
    const bw = Math.max(2, c.borderWidth);
    borderDecl = `border: ${bw}px solid ${c.frameColor};`;
    shadowDecl = `box-shadow: 4px 4px 0 ${c.frameAccentColor};`;
  } else if (c.frameStyle === "ribbon_accent") {
    borderDecl = `border: 1px solid ${hexToRgba(c.frameColor, 48)};`;
    const baseShadow =
      c.shadowIntensity === "none" ? "" : `, ${shadowDecl.slice("box-shadow: ".length, -1)}`;
    shadowDecl = `box-shadow: inset 4px 0 0 ${c.frameColor}${baseShadow};`;
  } else if (c.frameStyle === "lace_scallop") {
    borderDecl = `border: ${c.borderWidth}px dotted ${c.frameColor};`;
    outlineDecl = `outline: 2px solid ${hexToRgba(c.frameAccentColor, 58)}; outline-offset: -4px;`;
  }

  rules.push(
    `& { position: relative; ${bgDecl} ${borderDecl} ${outlineDecl} border-radius: ${radiusCss}; ${shadowDecl} color: ${c.textColor}; --lumiverse-text: ${c.textColor}; --lumiverse-prose-dialogue: ${c.dialogueColor}; --lumiverse-prose-italic: ${c.italicColor}; --lumiverse-prose-bold: ${c.textColor}; --lcs-bubble-bg: ${bgRgba1}; --lcs-glass-bg: ${bgRgba1}; }`,
  );

  if (innerAfterRule) {
    rules.push(innerAfterRule);
  } else {
    rules.push("&::after { content: none; display: none; }");
  }

  // 3. Padding
  if (c.paddingSize === "compact") {
    rules.push("[class*=\"bubble_\"], .ps-preview-inner { position: relative; z-index: 1; padding: 6px 10px; }");
  } else if (c.paddingSize === "cozy") {
    rules.push("[class*=\"bubble_\"], .ps-preview-inner { position: relative; z-index: 1; padding: 18px 22px; }");
  } else {
    rules.push("[class*=\"bubble_\"], .ps-preview-inner { position: relative; z-index: 1; }");
  }

  // 4. Typography (Body / Dialogue / Italic / Nameplate)
  rules.push(`[class*="content_"], [class*="prose_"], .message-body { color: ${c.textColor}; }`);

  const dialogueExtra =
    c.dialogueStyle === "bold"
      ? " font-weight: 700;"
      : c.dialogueStyle === "glow"
        ? ` text-shadow: 0 0 8px ${hexToRgba(c.dialogueColor, 68)};`
        : c.dialogueStyle === "pill_tint"
          ? ` background: ${hexToRgba(c.dialogueColor, 16)}; padding: 1px 6px; border-radius: 6px;`
          : "";
  rules.push(
    `[class*="proseDialogue"], q, .ps-preview-dialogue { color: ${c.dialogueColor};${dialogueExtra} }`,
  );

  rules.push(`[class*="proseItalic"], em, .ps-preview-italic { color: ${c.italicColor}; }`);
  rules.push(
    `[class*="nameUser"], [class*="name_"], .ps-preview-name { color: ${c.nameColor}; }`,
  );

  if (c.hideAvatarBg) {
    rules.push('[class*="avatarBg"] { display: none; }');
  }

  // 5. Decorative Icon Layer (&::before)
  const iconUrl = buildBoxDecoIconDataUrl(c.decoIcon, c.decoColor);
  if (iconUrl) {
    const iconOpacity = Math.round((c.decoOpacity / 100) * 100) / 100;
    let bgImgs = iconUrl;
    let bgPos = "calc(100% - 10px) 10px";
    let iconSizePx = `${c.decoSize}px`;
    let zIndex = 3;

    if (c.decoPlacement === "top_left") {
      bgPos = "10px 10px";
    } else if (c.decoPlacement === "bottom_right") {
      bgPos = "calc(100% - 10px) calc(100% - 10px)";
    } else if (c.decoPlacement === "bottom_left") {
      bgPos = "10px calc(100% - 10px)";
    } else if (c.decoPlacement === "top_corners") {
      bgImgs = `${iconUrl}, ${iconUrl}`;
      bgPos = "10px 10px, calc(100% - 10px) 10px";
    } else if (c.decoPlacement === "all_corners") {
      bgImgs = `${iconUrl}, ${iconUrl}, ${iconUrl}, ${iconUrl}`;
      bgPos =
        "10px 10px, calc(100% - 10px) 10px, 10px calc(100% - 10px), calc(100% - 10px) calc(100% - 10px)";
    } else if (c.decoPlacement === "watermark") {
      bgPos = "center center";
      iconSizePx = `${Math.round(c.decoSize * 2.4)}px`;
      zIndex = 0;
    }

    rules.push(
      `&::before { content: ""; display: block; position: absolute; top: 0; right: 0; bottom: 0; left: 0; width: auto; height: auto; border: none; border-radius: inherit; box-shadow: none; pointer-events: none; z-index: ${zIndex}; opacity: ${iconOpacity}; background-image: ${bgImgs}; background-position: ${bgPos}; background-repeat: no-repeat; background-size: ${iconSizePx}; }`,
    );
  } else {
    rules.push("&::before { content: none; display: none; }");
  }

  // 6. Avatar Position, Shape & Ring
  if (c.avatarPosition === "right") {
    rules.push(
      "& { flex-direction: row-reverse; }",
      '[class*="header_"], .ps-preview-header { flex-direction: row-reverse; }',
      '[class*="headerLeft"], .ps-preview-header-left { flex-direction: row-reverse; }',
      '[class*="metaWrap"], .ps-preview-meta { align-items: flex-end; text-align: right; }',
    );
  } else if (c.avatarPosition === "left") {
    rules.push(
      "& { flex-direction: row; }",
      '[class*="header_"], .ps-preview-header { flex-direction: row; }',
      '[class*="headerLeft"], .ps-preview-header-left { flex-direction: row; }',
      '[class*="metaWrap"], .ps-preview-meta { align-items: flex-start; text-align: left; }',
    );
  } else if (c.avatarPosition === "top_center") {
    rules.push(
      "& { flex-direction: column; align-items: center; }",
      '[class*="header_"], .ps-preview-header { flex-direction: column; align-items: center; justify-content: center; }',
      '[class*="headerLeft"], .ps-preview-header-left { flex-direction: column; align-items: center; max-width: 100%; }',
      '[class*="metaWrap"], .ps-preview-meta { align-items: center; text-align: center; }',
    );
  } else if (c.avatarPosition === "hidden") {
    rules.push('[class*="avatar_"]:not([class*="avatarBg"]), [class*="avatarBg"], .ps-preview-avatar { display: none; }');
  }

  if (c.avatarPosition !== "hidden") {
    const avatarDecl: string[] = [];
    if (c.avatarShape === "circle") avatarDecl.push("border-radius: 999px;");
    else if (c.avatarShape === "rounded") avatarDecl.push("border-radius: 12px;");
    else if (c.avatarShape === "square") avatarDecl.push("border-radius: 2px;");
    else if (c.avatarShape === "arch") avatarDecl.push("border-radius: 999px 999px 8px 8px;");

    if (c.avatarRing === "frame_match") {
      avatarDecl.push(
        `border: 2px solid ${c.frameColor}; box-shadow: 0 0 10px ${hexToRgba(c.frameColor, 48)};`,
      );
    } else if (c.avatarRing === "double_ring") {
      avatarDecl.push(
        `border: 2px solid ${c.frameColor}; outline: 2px solid ${c.frameAccentColor}; outline-offset: 2px;`,
      );
    }

    if (avatarDecl.length > 0) {
      rules.push(
        `[class*="avatar_"]:not([class*="avatarBg"]), .ps-preview-avatar { ${avatarDecl.join(" ")} }`,
      );
    }
  }

  return rules.join("\n");
}

export function resolveEffectivePersonaRawCss(styleCfg: PersonaMessageStyleConfig): string {
  return styleCfg.styleMode === "box_studio"
    ? compileBoxBuilderCss(styleCfg.boxBuilder)
    : styleCfg.css;
}
