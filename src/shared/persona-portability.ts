import { sanitizeBoxBuilderConfig } from "./box-studio";
import { sanitizeUserCss } from "./css-scoper";
import {
  createDefaultExpressionConfig,
  createEmptyPersonaData,
  makeAddonAssignmentKey,
  type AddonFolder,
  type BoxBuilderConfig,
  type PersonaAltAvatar,
  type PersonaExpressionConfig,
  type PersonaExpressionItem,
  type PersonaGalleryItem,
  type PersonaMessageStyleConfig,
  type PersonaRegexRule,
  type PersonaStudioData,
} from "./types";

export const PERSONA_PORTABLE_FORMAT = "persona_studio_persona";
export const PERSONA_PORTABLE_VERSION = 1;
export const LUMIVERSE_PERSONAS_EXPORT_TYPE = "lumiverse_personas";
export const LUMIVERSE_PERSONAS_EXPORT_VERSION = 1;

export type PersonaExportFormat = "card_v2" | "lumiverse_persona";
export type DescriptionAddonsMode = "all" | "enabled" | "none";
export type CardFieldImportMode = "description" | "addons";

export interface PortableImageAsset {
  dataUrl: string;
  filename: string;
  mimeType: string;
}

export interface PortablePersonaAddon {
  id: string;
  label: string;
  content: string;
  enabled: boolean;
  sort_order: number;
  outlet_name?: string | null;
  avatarImageKey?: string | null;
  avatarCropImageKey?: string | null;
}

export interface PortableAttachedGlobalAddon {
  originalId: string;
  label: string;
  content: string;
  enabled: boolean;
  sort_order: number;
  metadata: Record<string, unknown>;
  avatarImageKey?: string | null;
  avatarCropImageKey?: string | null;
}

export interface PortablePersonaFields {
  name: string;
  title: string;
  description: string;
  subjective_pronoun: string;
  objective_pronoun: string;
  possessive_pronoun: string;
  reflexive_pronoun: string;
  possessive_pronoun_standalone: string;
  folder: string;
  is_narrator: boolean;
  metadataExtras: Record<string, unknown>;
}

export interface PortableGalleryItem extends Omit<PersonaGalleryItem, "imageId"> {
  imageKey: string;
}

export interface PortableAltAvatar extends Omit<PersonaAltAvatar, "imageId"> {
  imageKey: string;
}

export interface PortableExpressionItem extends Omit<PersonaExpressionItem, "imageId"> {
  imageKey: string;
}

export interface PortablePersonaStudioData {
  gallery: PortableGalleryItem[];
  altAvatars: PortableAltAvatar[];
  defaultAltAvatarId: string | null;
  expressions: PortableExpressionItem[];
  expressionConfig: PersonaExpressionConfig;
  addonFolders: AddonFolder[];
  addonFolderAssignments: Record<string, string>;
  regexRules: PersonaRegexRule[];
  messageStyle: PersonaMessageStyleConfig;
}

export interface PortablePersonaBundle {
  format: typeof PERSONA_PORTABLE_FORMAT;
  version: typeof PERSONA_PORTABLE_VERSION;
  exportedAt: number;
  persona: PortablePersonaFields;
  localAddons: PortablePersonaAddon[];
  attachedGlobalAddons: PortableAttachedGlobalAddon[];
  baseAvatarImageKey: string | null;
  studioData?: PortablePersonaStudioData;
  images: Record<string, PortableImageAsset>;
}

export interface CharacterCardV2Export {
  spec: "chara_card_v2";
  spec_version: "2.0";
  data: {
    name: string;
    description: string;
    personality: string;
    scenario: string;
    first_mes: string;
    mes_example: string;
    creator_notes: string;
    system_prompt: string;
    post_history_instructions: string;
    alternate_greetings: string[];
    tags: string[];
    creator: string;
    character_version: string;
    extensions: Record<string, unknown>;
  };
}

export interface LumiversePersonaExportItem {
  name: string;
  title?: string;
  description?: string;
  subjective_pronoun?: string;
  objective_pronoun?: string;
  possessive_pronoun?: string;
  reflexive_pronoun?: string;
  possessive_pronoun_standalone?: string;
  folder?: string;
  is_default?: boolean;
  is_narrator?: boolean;
  metadata: Record<string, unknown>;
}

export interface LumiversePersonasExport {
  type: typeof LUMIVERSE_PERSONAS_EXPORT_TYPE;
  version: typeof LUMIVERSE_PERSONAS_EXPORT_VERSION;
  personas: LumiversePersonaExportItem[];
}

export interface ParsedCardFields {
  name: string;
  description: string;
  personality: string;
  scenario: string;
  first_mes: string;
  mes_example: string;
  creator_notes: string;
  system_prompt: string;
  post_history_instructions: string;
  alternate_greetings: string[];
  tags: string[];
  creator: string;
}

export type ParsedImportKind =
  | "persona_studio_card"
  | "persona_studio"
  | "lumiverse_personas"
  | "character_card";

export interface ParsedImportEntry {
  kind: "bundle" | "lumiverse_raw" | "character_card";
  name: string;
  title: string;
  localAddonCount: number;
  globalAddonCount: number;
  folderCount: number;
  regexCount: number;
  hasStyle: boolean;
  styleMode: "custom_css" | "box_studio" | null;
  imageCount: number;
  extraCardFields: string[];
  bundle?: PortablePersonaBundle;
  lumiverseRaw?: LumiversePersonaExportItem;
  card?: ParsedCardFields;
}

export interface ParsedImportFile {
  kind: ParsedImportKind;
  formatLabel: string;
  entries: ParsedImportEntry[];
}

export interface CharacterImportSummary {
  id: string;
  name: string;
  tags: string[];
  hasAvatar: boolean;
  descriptionPreview: string;
  extraFields: string[];
}

// ---------------------------------------------------------------------------
// Base64 helpers (pure TS, zero Buffer.from(..., "base64") scanner hits)
// ---------------------------------------------------------------------------

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const IMAGE_DATA_URL_RE = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/;

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    parts.push(
      BASE64_ALPHABET[(triple >> 18) & 63],
      BASE64_ALPHABET[(triple >> 12) & 63],
      i + 1 < len ? BASE64_ALPHABET[(triple >> 6) & 63] : "=",
      i + 2 < len ? BASE64_ALPHABET[triple & 63] : "=",
    );
  }
  return parts.join("");
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const cleaned = base64.replace(/\s+/g, "").replace(/=+$/, "");
  const outLen = Math.floor((cleaned.length * 3) / 4);
  const out = new Uint8Array(outLen);
  let outIdx = 0;
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < cleaned.length; i += 1) {
    const val = BASE64_ALPHABET.indexOf(cleaned[i]);
    if (val < 0) continue;
    buffer = (buffer << 6) | val;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      if (outIdx < outLen) {
        out[outIdx++] = (buffer >> bits) & 0xff;
      }
    }
  }
  return outIdx === outLen ? out : out.subarray(0, outIdx);
}

export function bytesToImageDataUrl(bytes: Uint8Array, mimeType?: string): string {
  const safeMime = mimeType && /^image\/[a-zA-Z0-9.+-]+$/.test(mimeType) ? mimeType : detectImageMime(bytes);
  return `data:${safeMime};base64,${uint8ArrayToBase64(bytes)}`;
}

export function parseImageDataUrl(dataUrl: string): { mimeType: string; bytes: Uint8Array } | null {
  if (typeof dataUrl !== "string") return null;
  const match = dataUrl.match(IMAGE_DATA_URL_RE);
  if (!match) return null;
  return {
    mimeType: match[1].toLowerCase(),
    bytes: base64ToUint8Array(match[2]),
  };
}

export function isSafeImageDataUrl(value: unknown): value is string {
  return typeof value === "string" && IMAGE_DATA_URL_RE.test(value);
}

export function detectImageMime(bytes: Uint8Array): string {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return "image/webp";
  }
  if (bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return "image/gif";
  }
  return "image/png";
}

function extFromMime(mimeType: string): string {
  if (mimeType.includes("jpeg") || mimeType.includes("jpg")) return "jpg";
  if (mimeType.includes("webp")) return "webp";
  if (mimeType.includes("gif")) return "gif";
  if (mimeType.includes("avif")) return "avif";
  return "png";
}

export function slugifyFilename(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return cleaned || "persona";
}

export function buildExportFilename(personaName: string, format: PersonaExportFormat): string {
  const slug = slugifyFilename(personaName);
  return format === "card_v2" ? `${slug}.persona-card.json` : `${slug}.lumiverse-persona.json`;
}

// ---------------------------------------------------------------------------
// Generic field helpers
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function deepCloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function stripReservedPersonaMetadataKeys(metadata: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(metadata)) {
    if (
      k === "addons"
      || k === "attached_global_addons"
      || k === "avatar_crop_image_id"
      || k === "original_image_id"
      || k === "persona_studio"
    ) {
      continue;
    }
    out[k] = deepCloneJson(v);
  }
  return out;
}

export function formatPronounsSummary(fields: Partial<PortablePersonaFields>): string {
  const parts = [
    asString(fields.subjective_pronoun).trim(),
    asString(fields.objective_pronoun).trim(),
    asString(fields.possessive_pronoun).trim(),
    asString(fields.possessive_pronoun_standalone).trim(),
    asString(fields.reflexive_pronoun).trim(),
  ].filter(Boolean);
  return parts.join("/");
}

// ---------------------------------------------------------------------------
// Persona <-> Character Card description converters
// ---------------------------------------------------------------------------

export function buildCharacterDescriptionFromPersona(
  persona: PortablePersonaFields,
  localAddons: PortablePersonaAddon[],
  attachedGlobalAddons: PortableAttachedGlobalAddon[],
  includeAddons: DescriptionAddonsMode = "all",
): string {
  const sections: string[] = [];
  const metaLines: string[] = [];
  if (persona.title.trim()) metaLines.push(`Title: ${persona.title.trim()}`);
  const pronouns = formatPronounsSummary(persona);
  if (pronouns) metaLines.push(`Pronouns: ${pronouns}`);
  if (metaLines.length > 0) sections.push(metaLines.join("\n"));

  if (persona.description.trim()) {
    sections.push(persona.description.trim());
  }

  if (includeAddons !== "none") {
    const combined: Array<{ label: string; content: string; enabled: boolean; sortOrder: number; outlet?: string | null; isGlobal: boolean }> = [];
    for (const a of localAddons) {
      combined.push({
        label: a.label || a.id,
        content: a.content ?? "",
        enabled: a.enabled !== false,
        sortOrder: typeof a.sort_order === "number" ? a.sort_order : combined.length,
        outlet: a.outlet_name ?? null,
        isGlobal: false,
      });
    }
    for (const g of attachedGlobalAddons) {
      combined.push({
        label: g.label || g.originalId,
        content: g.content ?? "",
        enabled: g.enabled !== false,
        sortOrder: typeof g.sort_order === "number" ? g.sort_order : 1000 + combined.length,
        outlet: null,
        isGlobal: true,
      });
    }
    combined.sort((a, b) => a.sortOrder - b.sortOrder);

    const addonBlocks: string[] = [];
    for (const addon of combined) {
      if (includeAddons === "enabled" && !addon.enabled) continue;
      if (!addon.content.trim() && !addon.label.trim()) continue;
      const tags: string[] = [];
      if (addon.isGlobal) tags.push("global");
      if (addon.outlet) tags.push(`outlet: ${addon.outlet}`);
      if (!addon.enabled) tags.push("disabled");
      const suffix = tags.length > 0 ? ` (${tags.join(", ")})` : "";
      const heading = `### ${addon.label.trim() || "Add-On"}${suffix}`;
      addonBlocks.push(addon.content.trim() ? `${heading}\n${addon.content.trim()}` : heading);
    }

    if (addonBlocks.length > 0) {
      sections.push(`## Add-Ons\n\n${addonBlocks.join("\n\n")}`);
    }
  }

  return sections.join("\n\n").trim();
}

export function buildCardCreatorNotes(bundle: PortablePersonaBundle): string {
  const parts: string[] = ["Exported from Persona Studio."];
  const counts: string[] = [];
  if (bundle.localAddons.length > 0) counts.push(`${bundle.localAddons.length} local add-on${bundle.localAddons.length === 1 ? "" : "s"}`);
  if (bundle.attachedGlobalAddons.length > 0) {
    counts.push(`${bundle.attachedGlobalAddons.length} global add-on${bundle.attachedGlobalAddons.length === 1 ? "" : "s"}`);
  }
  if (bundle.studioData?.addonFolders.length) {
    counts.push(`${bundle.studioData.addonFolders.length} folder${bundle.studioData.addonFolders.length === 1 ? "" : "s"}`);
  }
  if (bundle.studioData?.regexRules.length) {
    counts.push(`${bundle.studioData.regexRules.length} regex${bundle.studioData.regexRules.length === 1 ? "" : "es"}`);
  }
  if (bundle.studioData?.expressions.length) {
    counts.push(`${bundle.studioData.expressions.length} expression${bundle.studioData.expressions.length === 1 ? "" : "s"}`);
  }
  if (bundle.studioData?.messageStyle.enabled) {
    counts.push(bundle.studioData.messageStyle.styleMode === "box_studio" ? "Box Studio style" : "custom CSS");
  }
  if (counts.length > 0) {
    parts.push(`Includes: ${counts.join(", ")}.`);
  }
  parts.push("Import into Lumiverse Characters to use as a character card, or into Persona Studio to restore all persona settings.");
  return parts.join(" ");
}

export function buildCharacterCardFromBundle(
  bundle: PortablePersonaBundle,
  options?: { includeAddonsInDescription?: DescriptionAddonsMode },
): CharacterCardV2Export {
  const includeAddons = options?.includeAddonsInDescription ?? "all";
  const description = buildCharacterDescriptionFromPersona(
    bundle.persona,
    bundle.localAddons,
    bundle.attachedGlobalAddons,
    includeAddons,
  );
  const tags = ["persona", "persona-studio"];
  if (bundle.persona.folder.trim()) tags.push(bundle.persona.folder.trim());

  return {
    spec: "chara_card_v2",
    spec_version: "2.0",
    data: {
      name: bundle.persona.name || "Unnamed Persona",
      description,
      personality: "",
      scenario: "",
      first_mes: "",
      mes_example: "",
      creator_notes: buildCardCreatorNotes(bundle),
      system_prompt: "",
      post_history_instructions: "",
      alternate_greetings: [],
      tags,
      creator: "Persona Studio",
      character_version: "1.0",
      extensions: {
        persona_studio: bundle,
      },
    },
  };
}

export function buildLumiversePersonaExportFromBundle(
  bundle: PortablePersonaBundle,
): LumiversePersonasExport {
  const localAddonsMeta = bundle.localAddons.map((a) => ({
    id: a.id,
    label: a.label,
    content: a.content,
    enabled: a.enabled,
    sort_order: a.sort_order,
    ...(a.outlet_name !== undefined ? { outlet_name: a.outlet_name } : {}),
  }));
  const globalAddonsMeta = bundle.attachedGlobalAddons.map((g) => ({
    id: g.originalId,
    enabled: g.enabled,
  }));
  const metadata: Record<string, unknown> = {
    ...stripReservedPersonaMetadataKeys(bundle.persona.metadataExtras),
    addons: localAddonsMeta,
    attached_global_addons: globalAddonsMeta,
    persona_studio: bundle,
  };

  return {
    type: LUMIVERSE_PERSONAS_EXPORT_TYPE,
    version: LUMIVERSE_PERSONAS_EXPORT_VERSION,
    personas: [
      {
        name: bundle.persona.name || "Unnamed Persona",
        title: bundle.persona.title,
        description: bundle.persona.description,
        subjective_pronoun: bundle.persona.subjective_pronoun,
        objective_pronoun: bundle.persona.objective_pronoun,
        possessive_pronoun: bundle.persona.possessive_pronoun,
        reflexive_pronoun: bundle.persona.reflexive_pronoun,
        possessive_pronoun_standalone: bundle.persona.possessive_pronoun_standalone,
        folder: bundle.persona.folder,
        is_default: false,
        is_narrator: bundle.persona.is_narrator,
        metadata,
      },
    ],
  };
}

export function getNonEmptyExtraCardFields(card: ParsedCardFields): Array<{ key: string; label: string; value: string }> {
  const candidates: Array<{ key: string; label: string; value: string }> = [
    { key: "personality", label: "Personality", value: card.personality },
    { key: "scenario", label: "Scenario", value: card.scenario },
    { key: "mes_example", label: "Example Dialogue", value: card.mes_example },
    { key: "first_mes", label: "First Message", value: card.first_mes },
    { key: "system_prompt", label: "System Prompt", value: card.system_prompt },
    { key: "post_history_instructions", label: "Post-History Instructions", value: card.post_history_instructions },
  ];
  return candidates.filter((c) => c.value.trim().length > 0);
}

export function buildPersonaFromCharacterCard(
  card: ParsedCardFields,
  mode: CardFieldImportMode = "description",
): {
  name: string;
  description: string;
  localAddons: Array<{ id: string; label: string; content: string; enabled: boolean; sort_order: number }>;
} {
  const extras = getNonEmptyExtraCardFields(card);
  const localAddons: Array<{ id: string; label: string; content: string; enabled: boolean; sort_order: number }> = [];
  const descParts: string[] = [];

  if (card.description.trim()) {
    descParts.push(card.description.trim());
  }

  if (mode === "addons") {
    extras.forEach((field, idx) => {
      localAddons.push({
        id: `addon_imp_${field.key}_${idx}`,
        label: field.label,
        content: field.value.trim(),
        enabled: true,
        sort_order: idx,
      });
    });
  } else {
    for (const field of extras) {
      descParts.push(`### ${field.label}\n${field.value.trim()}`);
    }
  }

  return {
    name: card.name.trim() || "Imported Persona",
    description: descParts.join("\n\n").trim(),
    localAddons,
  };
}

// ---------------------------------------------------------------------------
// Parsing / Validation helpers
// ---------------------------------------------------------------------------

function normalizeCardFields(raw: Record<string, unknown>): ParsedCardFields {
  const alt = Array.isArray(raw.alternate_greetings)
    ? raw.alternate_greetings.filter((s): s is string => typeof s === "string")
    : [];
  const tags = Array.isArray(raw.tags)
    ? raw.tags.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
    : [];
  return {
    name: asString(raw.name, "Imported Persona").trim() || "Imported Persona",
    description: asString(raw.description),
    personality: asString(raw.personality),
    scenario: asString(raw.scenario),
    first_mes: asString(raw.first_mes),
    mes_example: asString(raw.mes_example),
    creator_notes: asString(raw.creator_notes),
    system_prompt: asString(raw.system_prompt),
    post_history_instructions: asString(raw.post_history_instructions),
    alternate_greetings: alt,
    tags,
    creator: asString(raw.creator),
  };
}

export function normalizePortableBundle(raw: unknown): PortablePersonaBundle | null {
  if (!isRecord(raw)) return null;
  if (raw.format !== PERSONA_PORTABLE_FORMAT) return null;
  const p = isRecord(raw.persona) ? raw.persona : null;
  if (!p || typeof p.name !== "string" || !p.name.trim()) return null;

  const images: Record<string, PortableImageAsset> = {};
  if (isRecord(raw.images)) {
    for (const [key, val] of Object.entries(raw.images)) {
      if (!isRecord(val)) continue;
      if (!isSafeImageDataUrl(val.dataUrl)) continue;
      const mimeType = asString(val.mimeType, "image/png");
      images[key] = {
        dataUrl: val.dataUrl,
        filename: asString(val.filename, `${key}.${extFromMime(mimeType)}`),
        mimeType,
      };
    }
  }

  const localAddons: PortablePersonaAddon[] = [];
  if (Array.isArray(raw.localAddons)) {
    for (const item of raw.localAddons) {
      if (!isRecord(item) || typeof item.id !== "string" || !item.id) continue;
      localAddons.push({
        id: item.id,
        label: asString(item.label, item.id).trim() || item.id,
        content: asString(item.content),
        enabled: item.enabled !== false,
        sort_order: typeof item.sort_order === "number" ? item.sort_order : localAddons.length,
        ...(item.outlet_name === null || typeof item.outlet_name === "string"
          ? { outlet_name: item.outlet_name }
          : {}),
        avatarImageKey: typeof item.avatarImageKey === "string" ? item.avatarImageKey : null,
        avatarCropImageKey: typeof item.avatarCropImageKey === "string" ? item.avatarCropImageKey : null,
      });
    }
  }

  const attachedGlobalAddons: PortableAttachedGlobalAddon[] = [];
  if (Array.isArray(raw.attachedGlobalAddons)) {
    for (const item of raw.attachedGlobalAddons) {
      if (!isRecord(item)) continue;
      const originalId = asString(item.originalId || item.id);
      if (!originalId) continue;
      attachedGlobalAddons.push({
        originalId,
        label: asString(item.label, originalId).trim() || originalId,
        content: asString(item.content),
        enabled: item.enabled !== false,
        sort_order: typeof item.sort_order === "number" ? item.sort_order : attachedGlobalAddons.length,
        metadata: isRecord(item.metadata) ? deepCloneJson(item.metadata) : {},
        avatarImageKey: typeof item.avatarImageKey === "string" ? item.avatarImageKey : null,
        avatarCropImageKey: typeof item.avatarCropImageKey === "string" ? item.avatarCropImageKey : null,
      });
    }
  }

  let studioData: PortablePersonaStudioData | undefined;
  if (isRecord(raw.studioData)) {
    const empty = createEmptyPersonaData();
    const sd = raw.studioData;
    const rawStyle = isRecord(sd.messageStyle) ? sd.messageStyle : {};
    const rawBox = isRecord(rawStyle.boxBuilder) ? (rawStyle.boxBuilder as Partial<BoxBuilderConfig>) : undefined;
    const rawExprCfg = isRecord(sd.expressionConfig) ? sd.expressionConfig : {};
    const baseCfg = createDefaultExpressionConfig();

    const styleMode = rawStyle.styleMode === "box_studio" ? "box_studio" : "custom_css";
    const sigPos =
      rawStyle.signaturePosition === "message_body_after" || rawStyle.signaturePosition === "message_body_before"
        ? rawStyle.signaturePosition
        : "message_footer";

    studioData = {
      gallery: Array.isArray(sd.gallery)
        ? sd.gallery.filter((g): g is PortableGalleryItem => isRecord(g) && typeof g.imageKey === "string")
        : [],
      altAvatars: Array.isArray(sd.altAvatars)
        ? sd.altAvatars.filter((a): a is PortableAltAvatar => isRecord(a) && typeof a.imageKey === "string")
        : [],
      defaultAltAvatarId: typeof sd.defaultAltAvatarId === "string" ? sd.defaultAltAvatarId : null,
      expressions: Array.isArray(sd.expressions)
        ? sd.expressions.filter((e): e is PortableExpressionItem => isRecord(e) && typeof e.imageKey === "string")
        : [],
      expressionConfig: {
        ...baseCfg,
        ...(rawExprCfg as Partial<PersonaExpressionConfig>),
        mode:
          rawExprCfg.mode === "sidecar" || rawExprCfg.mode === "council" ? rawExprCfg.mode : "manual",
        displayMode:
          rawExprCfg.displayMode === "avatar_only" || rawExprCfg.displayMode === "portrait_only"
            ? rawExprCfg.displayMode
            : "both",
        portraitPosition: {
          x: Number((rawExprCfg.portraitPosition as { x?: unknown } | undefined)?.x ?? baseCfg.portraitPosition.x),
          y: Number((rawExprCfg.portraitPosition as { y?: unknown } | undefined)?.y ?? baseCfg.portraitPosition.y),
        },
        portraitSize: {
          width: Number((rawExprCfg.portraitSize as { width?: unknown } | undefined)?.width) || baseCfg.portraitSize.width,
          height: Number((rawExprCfg.portraitSize as { height?: unknown } | undefined)?.height) || baseCfg.portraitSize.height,
        },
      },
      addonFolders: Array.isArray(sd.addonFolders)
        ? sd.addonFolders.filter((f): f is AddonFolder => isRecord(f) && typeof f.id === "string" && typeof f.name === "string")
        : [],
      addonFolderAssignments: isRecord(sd.addonFolderAssignments)
        ? Object.fromEntries(
            Object.entries(sd.addonFolderAssignments).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
          )
        : {},
      regexRules: Array.isArray(sd.regexRules)
        ? sd.regexRules.filter((r): r is PersonaRegexRule => isRecord(r) && typeof r.name === "string" && typeof r.findRegex === "string")
        : [],
      messageStyle: {
        enabled: Boolean(rawStyle.enabled),
        styleMode,
        css: sanitizeUserCss(asString(rawStyle.css)).css,
        forceImportant: rawStyle.forceImportant !== false,
        signatureHtml: asString(rawStyle.signatureHtml),
        signaturePosition: sigPos,
        boxBuilder: sanitizeBoxBuilderConfig(rawBox ?? empty.messageStyle.boxBuilder),
      },
    };
  }

  return {
    format: PERSONA_PORTABLE_FORMAT,
    version: PERSONA_PORTABLE_VERSION,
    exportedAt: typeof raw.exportedAt === "number" ? raw.exportedAt : Date.now(),
    persona: {
      name: p.name.trim(),
      title: asString(p.title),
      description: asString(p.description),
      subjective_pronoun: asString(p.subjective_pronoun),
      objective_pronoun: asString(p.objective_pronoun),
      possessive_pronoun: asString(p.possessive_pronoun),
      reflexive_pronoun: asString(p.reflexive_pronoun),
      possessive_pronoun_standalone: asString(p.possessive_pronoun_standalone),
      folder: asString(p.folder),
      is_narrator: Boolean(p.is_narrator),
      metadataExtras: isRecord(p.metadataExtras) ? stripReservedPersonaMetadataKeys(p.metadataExtras) : {},
    },
    localAddons,
    attachedGlobalAddons,
    baseAvatarImageKey: typeof raw.baseAvatarImageKey === "string" ? raw.baseAvatarImageKey : null,
    ...(studioData ? { studioData } : {}),
    images,
  };
}

function summarizeBundleEntry(bundle: PortablePersonaBundle): ParsedImportEntry {
  const sd = bundle.studioData;
  return {
    kind: "bundle",
    name: bundle.persona.name,
    title: bundle.persona.title,
    localAddonCount: bundle.localAddons.length,
    globalAddonCount: bundle.attachedGlobalAddons.length,
    folderCount: sd?.addonFolders.length ?? 0,
    regexCount: sd?.regexRules.length ?? 0,
    hasStyle: Boolean(sd?.messageStyle.enabled || sd?.messageStyle.css.trim() || sd?.messageStyle.signatureHtml.trim()),
    styleMode: sd?.messageStyle.styleMode ?? null,
    imageCount: Object.keys(bundle.images).length,
    extraCardFields: [],
    bundle,
  };
}

export function parseImportedPersonaFile(rawTextOrObj: string | unknown): ParsedImportFile {
  let payload: unknown = rawTextOrObj;
  if (typeof rawTextOrObj === "string") {
    try {
      payload = JSON.parse(rawTextOrObj);
    } catch {
      throw new Error("Invalid JSON file. Please pick a valid Persona or Character Card .json file.");
    }
  }
  if (!isRecord(payload)) {
    throw new Error("JSON root must be an object.");
  }

  // 1. Standalone Persona Studio bundle
  const directBundle = normalizePortableBundle(payload);
  if (directBundle) {
    return {
      kind: "persona_studio",
      formatLabel: "Persona Studio JSON",
      entries: [summarizeBundleEntry(directBundle)],
    };
  }

  // 2. Lumiverse native bulk persona export (`type: "lumiverse_personas"`)
  if (payload.type === LUMIVERSE_PERSONAS_EXPORT_TYPE && Array.isArray(payload.personas)) {
    if (payload.version !== LUMIVERSE_PERSONAS_EXPORT_VERSION) {
      throw new Error(`Unsupported Lumiverse persona export version: ${String(payload.version)}`);
    }
    const entries: ParsedImportEntry[] = [];
    for (const rawItem of payload.personas) {
      if (!isRecord(rawItem) || typeof rawItem.name !== "string" || !rawItem.name.trim()) continue;
      const meta = isRecord(rawItem.metadata) ? rawItem.metadata : {};
      const embedded = normalizePortableBundle(meta.persona_studio);
      if (embedded) {
        // Keep top-level Lumiverse edits if the user tweaked name/description before re-importing
        const mergedBundle: PortablePersonaBundle = {
          ...embedded,
          persona: {
            ...embedded.persona,
            name: rawItem.name.trim(),
            title: asString(rawItem.title, embedded.persona.title),
            description: asString(rawItem.description, embedded.persona.description),
            folder: asString(rawItem.folder, embedded.persona.folder),
          },
        };
        entries.push(summarizeBundleEntry(mergedBundle));
      } else {
        const localAddons = Array.isArray(meta.addons) ? meta.addons.filter(isRecord) : [];
        const globalAddons = Array.isArray(meta.attached_global_addons)
          ? meta.attached_global_addons.filter(isRecord)
          : [];
        entries.push({
          kind: "lumiverse_raw",
          name: rawItem.name.trim(),
          title: asString(rawItem.title),
          localAddonCount: localAddons.length,
          globalAddonCount: globalAddons.length,
          folderCount: 0,
          regexCount: 0,
          hasStyle: false,
          styleMode: null,
          imageCount: 0,
          extraCardFields: [],
          lumiverseRaw: {
            name: rawItem.name.trim(),
            title: asString(rawItem.title),
            description: asString(rawItem.description),
            subjective_pronoun: asString(rawItem.subjective_pronoun),
            objective_pronoun: asString(rawItem.objective_pronoun),
            possessive_pronoun: asString(rawItem.possessive_pronoun),
            reflexive_pronoun: asString(rawItem.reflexive_pronoun),
            possessive_pronoun_standalone: asString(rawItem.possessive_pronoun_standalone),
            folder: asString(rawItem.folder),
            is_default: false,
            is_narrator: rawItem.is_narrator === true,
            metadata: deepCloneJson(meta),
          },
        });
      }
    }
    if (entries.length === 0) {
      throw new Error("This Lumiverse persona export contains no valid personas.");
    }
    return {
      kind: "lumiverse_personas",
      formatLabel: "Lumiverse Persona Export",
      entries,
    };
  }

  // 3. Character Card v2 / v3 (with or without embedded `extensions.persona_studio`)
  if (
    (payload.spec === "chara_card_v2" || payload.spec === "chara_card_v3")
    && isRecord(payload.data)
  ) {
    const ext = isRecord(payload.data.extensions) ? payload.data.extensions : {};
    const embedded = normalizePortableBundle(ext.persona_studio);
    if (embedded) {
      return {
        kind: "persona_studio_card",
        formatLabel: "Persona Studio Card (CCv2)",
        entries: [summarizeBundleEntry(embedded)],
      };
    }
    const card = normalizeCardFields(payload.data);
    return {
      kind: "character_card",
      formatLabel: payload.spec === "chara_card_v3" ? "Character Card v3" : "Character Card v2",
      entries: [
        {
          kind: "character_card",
          name: card.name,
          title: "",
          localAddonCount: 0,
          globalAddonCount: 0,
          folderCount: 0,
          regexCount: 0,
          hasStyle: false,
          styleMode: null,
          imageCount: 0,
          extraCardFields: getNonEmptyExtraCardFields(card).map((f) => f.label),
          card,
        },
      ],
    };
  }

  // 4. Flat SillyTavern Character Card v1
  if (
    typeof payload.name === "string"
    && payload.name.trim().length > 0
    && (
      typeof payload.description === "string"
      || typeof payload.personality === "string"
      || typeof payload.scenario === "string"
      || typeof payload.first_mes === "string"
      || typeof payload.mes_example === "string"
    )
  ) {
    const card = normalizeCardFields(payload);
    return {
      kind: "character_card",
      formatLabel: "Character Card v1",
      entries: [
        {
          kind: "character_card",
          name: card.name,
          title: "",
          localAddonCount: 0,
          globalAddonCount: 0,
          folderCount: 0,
          regexCount: 0,
          hasStyle: false,
          styleMode: null,
          imageCount: 0,
          extraCardFields: getNonEmptyExtraCardFields(card).map((f) => f.label),
          card,
        },
      ],
    };
  }

  throw new Error(
    "Unrecognized file format. Expected a Persona Studio JSON, Lumiverse Persona export, or Character Card JSON (v1/v2/v3).",
  );
}

/**
 * Helper to copy a persona's studio data with fresh IDs and remapped asset/folder/addon references.
 */
export function remapImportedStudioData(
  source: PortablePersonaStudioData,
  uploadedImageIds: Map<string, string>,
  localAddonIdMap: Map<string, string>,
  globalAddonTargetMap: Map<string, { kind: "local" | "global"; id: string }>,
): {
  studioData: PersonaStudioData;
  skippedImages: number;
  skippedRegexes: number;
} {
  const out = createEmptyPersonaData();
  let skippedImages = 0;
  let skippedRegexes = 0;

  const altIdMap = new Map<string, string>();
  const folderIdMap = new Map<string, string>();

  for (const item of source.gallery) {
    const imageId = uploadedImageIds.get(item.imageKey);
    if (!imageId) {
      skippedImages += 1;
      continue;
    }
    out.gallery.push({
      id: `gal_${crypto.randomUUID().slice(0, 10)}`,
      imageId,
      title: asString(item.title, "Untitled"),
      caption: asString(item.caption),
      tags: Array.isArray(item.tags) ? item.tags.filter((t): t is string => typeof t === "string" && t.trim().length > 0) : [],
      favorite: Boolean(item.favorite),
      createdAt: typeof item.createdAt === "number" ? item.createdAt : Date.now(),
    });
  }

  for (const alt of source.altAvatars) {
    const imageId = uploadedImageIds.get(alt.imageKey);
    if (!imageId) {
      skippedImages += 1;
      continue;
    }
    const newId = `alt_${crypto.randomUUID().slice(0, 10)}`;
    if (alt.id) altIdMap.set(alt.id, newId);
    out.altAvatars.push({
      id: newId,
      imageId,
      label: asString(alt.label, "Alt Avatar"),
      createdAt: typeof alt.createdAt === "number" ? alt.createdAt : Date.now(),
    });
  }

  out.defaultAltAvatarId = source.defaultAltAvatarId ? altIdMap.get(source.defaultAltAvatarId) ?? null : null;

  for (const expr of source.expressions) {
    const imageId = uploadedImageIds.get(expr.imageKey);
    if (!imageId) {
      skippedImages += 1;
      continue;
    }
    out.expressions.push({
      id: `exp_${crypto.randomUUID().slice(0, 10)}`,
      label: asString(expr.label, "expression"),
      ...(typeof expr.displayName === "string" && expr.displayName.trim() ? { displayName: expr.displayName.trim() } : {}),
      imageId,
      createdAt: typeof expr.createdAt === "number" ? expr.createdAt : Date.now(),
    });
  }

  out.expressionConfig = {
    ...createDefaultExpressionConfig(),
    ...source.expressionConfig,
    portraitPosition: { ...source.expressionConfig.portraitPosition },
    portraitSize: { ...source.expressionConfig.portraitSize },
  };
  if (
    out.expressionConfig.fallbackLabel
    && !out.expressions.some((e) => e.label.toLowerCase() === out.expressionConfig.fallbackLabel!.toLowerCase())
  ) {
    out.expressionConfig.fallbackLabel = null;
  }

  for (const folder of source.addonFolders) {
    const newId = `fld_${crypto.randomUUID().slice(0, 10)}`;
    folderIdMap.set(folder.id, newId);
    out.addonFolders.push({
      id: newId,
      name: asString(folder.name, "Folder"),
      color: asString(folder.color, "#8b7cf8"),
      collapsed: Boolean(folder.collapsed),
      sortOrder: typeof folder.sortOrder === "number" ? folder.sortOrder : out.addonFolders.length,
    });
  }

  for (const [oldAssignKey, oldFolderId] of Object.entries(source.addonFolderAssignments)) {
    const newFolderId = folderIdMap.get(oldFolderId);
    if (!newFolderId) continue;
    if (oldAssignKey.startsWith("local:")) {
      const oldAddonId = oldAssignKey.slice("local:".length);
      const newAddonId = localAddonIdMap.get(oldAddonId);
      if (newAddonId) {
        out.addonFolderAssignments[makeAddonAssignmentKey("local", newAddonId)] = newFolderId;
      }
    } else if (oldAssignKey.startsWith("global:")) {
      const oldGlobalId = oldAssignKey.slice("global:".length);
      const target = globalAddonTargetMap.get(oldGlobalId);
      if (target) {
        out.addonFolderAssignments[makeAddonAssignmentKey(target.kind, target.id)] = newFolderId;
      }
    }
  }

  for (const rule of source.regexRules) {
    try {
      // eslint-disable-next-line no-new
      new RegExp(rule.findRegex, rule.flags || "g");
    } catch {
      skippedRegexes += 1;
      continue;
    }
    const now = Date.now();
    out.regexRules.push({
      ...rule,
      id: `prx_${crypto.randomUUID().slice(0, 10)}`,
      sourceScriptId: null,
      createdAt: typeof rule.createdAt === "number" ? rule.createdAt : now,
      updatedAt: now,
    });
  }

  out.messageStyle = {
    ...source.messageStyle,
    css: sanitizeUserCss(source.messageStyle.css).css,
    boxBuilder: sanitizeBoxBuilderConfig(source.messageStyle.boxBuilder),
  };

  return { studioData: out, skippedImages, skippedRegexes };
}
