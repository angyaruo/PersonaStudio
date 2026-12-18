import type {
  PersonaDTO,
  SharedRpcRequestContextDTO,
  SpindleAPI,
} from "lumiverse-spindle-types";
import {
  BOX_STUDIO_PRESETS,
  getBoxPresetById,
  sanitizeBoxBuilderConfig,
} from "../shared/box-studio";
import { sanitizeUserCss } from "../shared/css-scoper";
import { normalizeExpressionLabel } from "../shared/expression-matcher";
import {
  GLOBAL_ADDONS_BUCKET_ID,
  getOrCreateChatState,
  getOrCreatePersonaData,
  makeAddonAssignmentKey,
  type AddonFolder,
  type PersonaAttachedGlobalAddonSummary,
  type PersonaLocalAddonSummary,
  type PersonaRegexRule,
  type PersonaStudioData,
  type PersonaStudioUserStore,
  type SignaturePosition,
} from "../shared/types";
import type { PerUserStoreManager } from "./store";

type PersonaExpressionConfig = PersonaStudioData["expressionConfig"];
type ExpressionMode = PersonaExpressionConfig["mode"];
type ExpressionDisplayMode = PersonaExpressionConfig["displayMode"];
type RegexPlacement = PersonaRegexRule["placement"][number];
type RegexTarget = Extract<PersonaRegexRule["target"], string>;
type RegexMacroMode = PersonaRegexRule["substituteMacros"];

// ---------------------------------------------------------------------------
// LumiAgent Phone Line Wire Types (mirrors AMousePad/LumiAgent protocol.ts)
// ---------------------------------------------------------------------------

export interface PhonelineSurfaceDescriptor {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly scope: "global" | "per_character";
}

export interface PhonelineSurfaceManifest {
  readonly extension: {
    readonly id: string;
    readonly name: string;
    readonly version: string;
  };
  readonly surfaces: readonly PhonelineSurfaceDescriptor[];
}

export interface PhonelineListItem {
  readonly id: string;
  readonly label: string;
  readonly brief?: Record<string, unknown>;
}

export interface PhonelineGrepHit {
  readonly itemId: string;
  readonly itemLabel?: string;
  readonly fieldPath: string;
  readonly line: number;
  readonly match: string;
  readonly preview: string;
}

export type PhonelineRequestEnvelope =
  | { op: "describe" }
  | { op: "system_prompt"; userId: string; characterId?: string | null }
  | { op: "check_read"; userId: string; characterId?: string | null; extPath: string }
  | { op: "check_write"; userId: string; characterId?: string | null; extPath: string }
  | { op: "list_items"; userId: string; surfaceId: string; characterId?: string | null }
  | { op: "read_item"; userId: string; surfaceId: string; itemId: string; field?: string }
  | { op: "write_field"; userId: string; surfaceId: string; itemId: string; field: string; value: unknown }
  | {
      op: "grep_items";
      userId: string;
      surfaceId: string;
      characterId?: string | null;
      pattern: string;
      ignoreCase?: boolean;
      fieldPrefix?: string;
      head?: number;
    };

export interface PhonelineDeps {
  storeManager: PerUserStoreManager;
  resolveActivePersona: (userId: string) => Promise<PersonaDTO | null>;
  resolveActiveChatId: (userId: string, explicitChatId?: string | null) => Promise<string | null>;
  extractLocalAddons: (persona: PersonaDTO) => PersonaLocalAddonSummary[];
  extractAttachedGlobalAddons: (persona: PersonaDTO) => PersonaAttachedGlobalAddonSummary[];
  pushMacroValues: (store: PersonaStudioUserStore, personaId: string | null, chatId: string | null) => void;
  pushSnapshotToUser: (
    userId: string,
    opts?: { explicitChatId?: string | null; syncRegex?: boolean; notice?: string },
  ) => Promise<unknown>;
  autoGroupBucketAddons: (
    userId: string,
    bucketId: string,
  ) => Promise<{ createdFolders: number; assignedCount: number }>;
}

const LUMIAGENT_PROBE_ENDPOINT = "lumiagent.phoneline_probe";
const PHONELINE_ENDPOINT = "phoneline";

const OPTIONAL_PHONELINE_PERMISSIONS = [
  "personas",
  "chats",
  "regex_scripts",
] as const;

const KNOWN_SURFACE_IDS = new Set([
  "persona_studio.styles",
  "persona_studio.regexes",
  "persona_studio.addon_folders",
  "persona_studio.expressions",
  "persona_studio.gallery",
  "persona_studio.docs",
]);

const READ_ONLY_FIELDS_BY_SURFACE: Record<string, Set<string>> = {
  "persona_studio.styles": new Set(["personaId"]),
  "persona_studio.regexes": new Set(["personaId", "ruleId", "sourceScriptId"]),
  "persona_studio.addon_folders": new Set([
    "bucketId",
    "folderId",
    "availableAddons",
    "unassignedAddonKeys",
  ]),
  "persona_studio.expressions": new Set(["personaId", "expressionId", "imageId"]),
  "persona_studio.gallery": new Set(["personaId", "itemId", "avatarId", "imageId"]),
  "persona_studio.docs": new Set(["id", "title", "content"]),
};

const VALID_PLACEMENTS: readonly RegexPlacement[] = [
  "user_input",
  "ai_output",
  "world_info",
  "reasoning",
  "memory",
];

const VALID_TARGETS: readonly RegexTarget[] = ["prompt", "response", "display"];

function parseRegexTargets(input: unknown): PersonaRegexRule["target"] | null {
  const values = Array.isArray(input) ? input : [input];
  const targets = new Set<RegexTarget>();
  for (const value of values) {
    if (typeof value !== "string") return null;
    const target = value.trim().toLowerCase() as RegexTarget;
    if (!VALID_TARGETS.includes(target)) return null;
    targets.add(target);
  }
  if (!targets.size) return null;
  return targets.size === 1 ? [...targets][0] : [...targets];
}

const VALID_MACRO_MODES: readonly RegexMacroMode[] = [
  "none",
  "find",
  "raw",
  "escaped",
  "after",
];

const VALID_EXPRESSION_MODES: readonly ExpressionMode[] = [
  "manual",
  "sidecar",
  "council",
];

const VALID_DISPLAY_MODES: readonly ExpressionDisplayMode[] = [
  "both",
  "avatar_only",
  "portrait_only",
];

const VALID_SIGNATURE_POSITIONS: readonly SignaturePosition[] = [
  "message_footer",
  "message_body_after",
  "message_body_before",
];

// ---------------------------------------------------------------------------
// Surface Manifest (LumiAgent SurfaceManifest: extension + SurfaceDescriptor[])
// ---------------------------------------------------------------------------

function buildManifest(extensionVersion: string): PhonelineSurfaceManifest {
  return {
    extension: {
      id: "persona_studio",
      name: "Persona Studio",
      version: extensionVersion,
    },
    surfaces: [
      {
        id: "persona_studio.styles",
        label: "Persona User-Message Styles & Signatures",
        scope: "global",
        description:
          'Per-persona Box Studio visual boxes or custom CSS overrides (scoped strictly to user messages) and HTML signatures. Item ID is "<personaId>". Fields: enabled (bool), forceImportant (bool), styleMode ("box_studio" | "custom_css"), boxPreset (preset ID), boxBuilder (object), css (string), signatureHtml (string), signaturePosition ("message_footer" | "message_body_after" | "message_body_before"). Read persona_studio.docs before editing.',
      },
      {
        id: "persona_studio.regexes",
        label: "Persona-Attached Regex Rules",
        scope: "global",
        description:
          'Regex scripts scoped to a persona and synced automatically per chat. Item IDs are "<personaId>::<ruleId>". Editable fields: name, findRegex, replaceString, flags, placement, target ("prompt" | "response" | "display"), minDepth, maxDepth, trimStrings, runOnEdit, substituteMacros, disabled, sortOrder, description, action ("delete"). To create a rule, call update_external on item "<personaId>::__new__" with field="create" and a JSON object { name, findRegex, ... }.',
      },
      {
        id: "persona_studio.addon_folders",
        label: "Persona & Global Add-on Folders",
        scope: "global",
        description:
          'Add-on folders for personas and "__global__". Use item "bucket::<bucketId>" (fields: assignments map "<local|global>:<id>" -> "<folderId|null>", createFolder, deleteFolderId, action="auto_group") or "folder::<bucketId>::<folderId>" (fields: name, color, collapsed, sortOrder, assignedAddonKeys, action="delete").',
      },
      {
        id: "persona_studio.expressions",
        label: "Persona Expressions & Config",
        scope: "global",
        description:
          'Persona expression sprites and detection settings. Use "config::<personaId>" (mode, displayMode, useAsAvatar, sidecarConnectionId, sidecarModel, fallbackLabel, portraitVisible, queuedNextLabel, activeLabel) or "sprite::<personaId>::<expressionId>" (label, isFallback, isActiveInCurrentChat).',
      },
      {
        id: "persona_studio.gallery",
        label: "Persona Gallery & Alternate Avatars",
        scope: "global",
        description:
          'Dedicated persona image galleries and chat alternate avatars. Use "item::<personaId>::<itemId>" (title, caption, tags, favorite, promoteToAltAvatar) or "avatar::<personaId>::<avatarId>" (label, isActiveForChat).',
      },
      {
        id: "persona_studio.docs",
        label: "Persona Studio guide",
        scope: "global",
        description:
          "Read-only reference docs covering Persona Studio surfaces, field schemas, CSS scoping, regex sync, add-on folder keys, and expression settings. Use list_external then read_external by topic ID.",
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Coercion & Validation Helpers (revert-safe for LumiAgent parseExternalValue)
// ---------------------------------------------------------------------------

function coerceBoolean(val: unknown): { ok: true; value: boolean } | { ok: false; error: string } {
  if (typeof val === "boolean") return { ok: true, value: val };
  if (typeof val === "number") {
    if (val === 1) return { ok: true, value: true };
    if (val === 0) return { ok: true, value: false };
    return { ok: false, error: `Expected boolean (got number ${val}).` };
  }
  if (typeof val === "string") {
    const norm = val.trim().toLowerCase();
    if (norm === "true" || norm === "1" || norm === "yes" || norm === "on") {
      return { ok: true, value: true };
    }
    if (norm === "false" || norm === "0" || norm === "no" || norm === "off") {
      return { ok: true, value: false };
    }
    return { ok: false, error: `Expected boolean string ("true" or "false"), got "${val}".` };
  }
  return { ok: false, error: "Expected a boolean value." };
}

function coerceNullableString(
  val: unknown,
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (val === null) return { ok: true, value: null };
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed || trimmed.toLowerCase() === "null") return { ok: true, value: null };
    return { ok: true, value: trimmed };
  }
  return { ok: false, error: "Expected a string or null." };
}

function coerceNullableInt(
  val: unknown,
  allowNull: boolean,
): { ok: true; value: number | null } | { ok: false; error: string } {
  if (val === null || (typeof val === "string" && (val.trim() === "" || val.trim().toLowerCase() === "null"))) {
    return allowNull ? { ok: true, value: null } : { ok: false, error: "Expected an integer, not null." };
  }
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return { ok: false, error: "Expected a finite integer." };
    return { ok: true, value: Math.trunc(val) };
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      return { ok: false, error: `Expected an integer string, got "${val}".` };
    }
    return { ok: true, value: Number.parseInt(trimmed, 10) };
  }
  return { ok: false, error: "Expected an integer." };
}

function coerceStringArray(
  val: unknown,
  options?: { trimItems?: boolean; dropEmpty?: boolean },
): { ok: true; value: string[] } | { ok: false; error: string } {
  const trimItems = options?.trimItems ?? true;
  const dropEmpty = options?.dropEmpty ?? true;
  const normalize = (arr: unknown[]): string[] => {
    const out: string[] = [];
    for (const item of arr) {
      const s = trimItems ? String(item).trim() : String(item);
      if (dropEmpty && !s) continue;
      out.push(s);
    }
    return out;
  };
  if (Array.isArray(val)) return { ok: true, value: normalize(val) };
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return { ok: true, value: [] };
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return { ok: true, value: normalize(parsed) };
        return { ok: false, error: "JSON value must be an array of strings." };
      } catch (err) {
        return {
          ok: false,
          error: `Invalid JSON array: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }
    return { ok: true, value: normalize(trimmed.split(",")) };
  }
  return { ok: false, error: "Expected a string array (JSON array or comma-separated)." };
}

function parseJsonObjectInput(
  val: unknown,
): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  if (val && typeof val === "object" && !Array.isArray(val)) {
    return { ok: true, value: val as Record<string, unknown> };
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return { ok: true, value: parsed as Record<string, unknown> };
      }
      return { ok: false, error: "Expected a JSON object." };
    } catch (err) {
      return {
        ok: false,
        error: `Invalid JSON object: ${err instanceof Error ? err.message : String(err)}`,
      };
    }
  }
  return { ok: false, error: "Expected an object or JSON object string." };
}

function isDangerousHtmlSignature(html: string): boolean {
  if (/<script\b/i.test(html)) return true;
  if (/<iframe\b|<object\b|<embed\b/i.test(html)) return true;
  if (/\son[a-z]+\s*=/i.test(html)) return true;
  if (/javascript\s*:/i.test(html)) return true;
  return false;
}

function parseExtPath(extPath: string): {
  surfaceId: string | null;
  itemId?: string;
  field?: string;
  hasSlash: boolean;
} {
  const trimmed = extPath.trim();
  const slashIdx = trimmed.indexOf("/");
  if (slashIdx === -1) {
    return {
      surfaceId: KNOWN_SURFACE_IDS.has(trimmed) ? trimmed : null,
      hasSlash: false,
    };
  }
  const head = trimmed.slice(0, slashIdx);
  const rest = trimmed.slice(slashIdx + 1);
  const parts = rest ? rest.split("/") : [];
  return {
    surfaceId: head || null,
    itemId: parts[0] || undefined,
    field: parts[1] || undefined,
    hasSlash: true,
  };
}

// ---------------------------------------------------------------------------
// Persona Catalog & Item Helpers
// ---------------------------------------------------------------------------

async function loadPersonaCatalog(
  spindle: SpindleAPI,
  userId: string,
  store: PersonaStudioUserStore,
): Promise<{
  personaMap: Map<string, PersonaDTO>;
  orderedPersonaIds: string[];
  labelFor: (id: string) => string;
}> {
  const personaMap = new Map<string, PersonaDTO>();
  if (spindle.permissions.has("personas")) {
    try {
      const res = await spindle.personas.list({ limit: 200, userId });
      for (const p of res.data) {
        personaMap.set(p.id, p);
      }
    } catch {
      // Fallback to stored persona IDs below
    }
  }

  const seen = new Set<string>();
  const orderedPersonaIds: string[] = [];
  for (const id of personaMap.keys()) {
    seen.add(id);
    orderedPersonaIds.push(id);
  }
  for (const id of Object.keys(store.personas)) {
    if (id === GLOBAL_ADDONS_BUCKET_ID || seen.has(id)) continue;
    seen.add(id);
    orderedPersonaIds.push(id);
  }

  const labelFor = (id: string): string => {
    if (id === GLOBAL_ADDONS_BUCKET_ID) return "Global Add-on Library";
    const dto = personaMap.get(id);
    return dto?.name ? `${dto.name}` : id;
  };

  return { personaMap, orderedPersonaIds, labelFor };
}

async function listBucketAddons(
  spindle: SpindleAPI,
  deps: PhonelineDeps,
  userId: string,
  bucketId: string,
  personaMap: Map<string, PersonaDTO>,
): Promise<Array<{ key: string; kind: "local" | "global"; id: string; label: string }>> {
  const out: Array<{ key: string; kind: "local" | "global"; id: string; label: string }> = [];
  if (!spindle.permissions.has("personas")) return out;

  let globalList: Array<{ id: string; label: string }> = [];
  try {
    const gRes = await spindle.global_addons.list({ limit: 200, userId });
    globalList = gRes.data.map((g) => ({ id: g.id, label: g.label || g.id }));
  } catch {
    // Ignore global add-on fetch issues
  }

  if (bucketId === GLOBAL_ADDONS_BUCKET_ID) {
    for (const g of globalList) {
      out.push({
        key: makeAddonAssignmentKey("global", g.id),
        kind: "global",
        id: g.id,
        label: g.label,
      });
    }
    return out;
  }

  let persona = personaMap.get(bucketId) ?? null;
  if (!persona) {
    try {
      persona = (await spindle.personas.get(bucketId, userId)) ?? null;
    } catch {
      persona = null;
    }
  }
  if (!persona) return out;

  for (const a of deps.extractLocalAddons(persona)) {
    out.push({
      key: makeAddonAssignmentKey("local", a.id),
      kind: "local",
      id: a.id,
      label: a.label,
    });
  }
  const gMap = new Map(globalList.map((g) => [g.id, g.label]));
  for (const att of deps.extractAttachedGlobalAddons(persona)) {
    out.push({
      key: makeAddonAssignmentKey("global", att.id),
      kind: "global",
      id: att.id,
      label: gMap.get(att.id) ?? att.id,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Docs Topics
// ---------------------------------------------------------------------------

interface DocTopic {
  id: string;
  title: string;
  content: string;
}

function buildDocsTopics(
  grantedPermissions: string[],
  userId: string,
  activePersona: PersonaDTO | null,
  activeChatId: string | null,
  orderedPersonaIds: string[],
  labelFor: (id: string) => string,
): DocTopic[] {
  const personaLines = orderedPersonaIds.length
    ? orderedPersonaIds.map((id) => `- ${labelFor(id)} (${id})`).join("\n")
    : "- (none yet)";
  return [
    {
      id: "overview",
      title: "Persona Studio Phone Line Overview",
      content: [
        "# Persona Studio Overview",
        "",
        `Active User: ${userId}`,
        `Active Persona: ${activePersona ? `${activePersona.name} (${activePersona.id})` : "none resolved"}`,
        `Active Chat: ${activeChatId ?? "none"}`,
        `Delegated Permissions: ${grantedPermissions.join(", ") || "none"}`,
        "",
        "Available Personas:",
        personaLines,
        "",
        "Surfaces exposed over Phone Line:",
        "- persona_studio.styles: Per-persona scoped CSS & HTML user-message signatures",
        "- persona_studio.regexes: Per-persona regex rules synced into active chat",
        "- persona_studio.addon_folders: Folders, add-on assignments, and auto-grouping",
        "- persona_studio.expressions: Expression sprites and sidecar/council config",
        "- persona_studio.gallery: Persona gallery items and per-chat alternate avatars",
        "- persona_studio.docs: Read-only documentation topics",
      ].join("\n"),
    },
    {
      id: "styles",
      title: "persona_studio.styles Schema & CSS Scoping",
      content: [
        "# Scoped User-Message CSS, Box Studio & HTML Signatures",
        "",
        'Item ID: "<personaId>"',
        "Fields:",
        "- personaId (string, read-only)",
        "- enabled (boolean, writable): activate style override",
        "- forceImportant (boolean, writable): append !important to beat Lumithemes",
        '- styleMode (string, writable): "box_studio" or "custom_css"',
        `- boxPreset (string, writable): apply a pre-built Box Studio body and switch styleMode to "box_studio". Presets: ${BOX_STUDIO_PRESETS.map((p) => p.id).join(", ")}`,
        "- boxBuilder (object, writable): Box Studio settings (bodyBgMode, bodyBgColor, bodyBgColor2, bodyBgAngle, bodyBgOpacity, hideAvatarBg, textColor, dialogueColor, dialogueStyle, italicColor, nameColor, cornerUniform, cornerRadius, cornerTL/TR/BR/BL, paddingSize, frameStyle, frameColor, frameAccentColor, borderWidth, shadowIntensity, decoIcon, decoPlacement, decoColor, decoSize, decoOpacity, avatarPosition, avatarShape, avatarRing)",
        '- css (string, writable): raw CSS used in "custom_css" mode, sanitized via sanitizeUserCss() and scoped strictly to user messages',
        "- signatureHtml (string, writable): HTML signature shown on user messages",
        '- signaturePosition (string, writable): "message_footer", "message_body_after", or "message_body_before"',
        "",
        "Dangerous at-rules (@import, @charset), behavior:, expression(), and javascript: URLs are stripped automatically.",
      ].join("\n"),
    },
    {
      id: "regexes",
      title: "persona_studio.regexes Schema & Chat Sync",
      content: [
        "# Persona-Attached Regex Rules",
        "",
        'Existing Rule Item ID: "<personaId>::<ruleId>"',
        'Create New Rule: update_external(surface_id="persona_studio.regexes", item_id="<personaId>::__new__", field="create", value={ name, findRegex, replaceString, flags, placement, target })',
        'Delete Rule: update_external(..., field="action", value="delete")',
        "",
        "Fields:",
        "- personaId (read-only), ruleId (read-only), sourceScriptId (read-only)",
        "- name (string), findRegex (string), replaceString (string), flags (string)",
        '- placement (string[]): "user_input", "ai_output", "world_info", "reasoning", "memory"',
        '- target (string or array): "prompt", "response", "display". An empty folder uses the managed persona folder.',
        "- minDepth (number|null), maxDepth (number|null), trimStrings (string[])",
        '- runOnEdit (boolean), substituteMacros ("none"|"find"|"raw"|"escaped"|"after"), disabled (boolean), sortOrder (number), description (string)',
        "",
        "Native non-Persona-Studio regex scripts are excluded and never altered.",
      ].join("\n"),
    },
    {
      id: "addon_folders",
      title: "persona_studio.addon_folders Schema & Keys",
      content: [
        "# Add-on Folders & Assignment Keys",
        "",
        `Bucket ID: "${GLOBAL_ADDONS_BUCKET_ID}" for Global Add-on Library, or "<personaId>" for a specific persona.`,
        '- Assignment keys use "local:<addonId>" for local persona add-ons and "global:<addonId>" for global add-ons.',
        '- Bucket item ("bucket::<bucketId>"): read folders, assignments, availableAddons, unassignedAddonKeys; write assignments, createFolder, deleteFolderId, or action="auto_group".',
        '- Folder item ("folder::<bucketId>::<folderId>"): write name, color, collapsed, sortOrder, assignedAddonKeys, or action="delete".',
      ].join("\n"),
    },
    {
      id: "expressions",
      title: "persona_studio.expressions Schema",
      content: [
        "# Persona Expressions",
        "",
        '- Config item ("config::<personaId>"): mode ("manual" | "sidecar" | "council"), displayMode ("both" | "avatar_only" | "portrait_only"), useAsAvatar (live expression when avatar display is enabled), sidecarConnectionId, sidecarModel, fallbackLabel, portraitVisible, queuedNextLabel, activeLabel.',
        '- Sprite item ("sprite::<personaId>::<expressionId>"): label, isFallback, isActiveInCurrentChat, imageId (read-only).',
      ].join("\n"),
    },
    {
      id: "gallery",
      title: "persona_studio.gallery Schema",
      content: [
        "# Persona Gallery & Alternate Avatars",
        "",
        '- Gallery item ("item::<personaId>::<itemId>"): title, caption, tags (string[]), favorite (boolean), promoteToAltAvatar (boolean), imageId (read-only).',
        '- Alt avatar item ("avatar::<personaId>::<avatarId>"): label, isActiveForChat (boolean), imageId (read-only).',
      ].join("\n"),
    },
  ];
}

// ---------------------------------------------------------------------------
// Surface Handlers
// ---------------------------------------------------------------------------

async function handleListItems(
  spindle: SpindleAPI,
  deps: PhonelineDeps,
  userId: string,
  surfaceId: string,
): Promise<{ items: PhonelineListItem[]; total: number }> {
  const store = await deps.storeManager.read(userId);
  const { orderedPersonaIds, labelFor } = await loadPersonaCatalog(spindle, userId, store);

  switch (surfaceId) {
    case "persona_studio.styles": {
      const items: PhonelineListItem[] = orderedPersonaIds.map((pid) => {
        const data = store.personas[pid];
        const style = data?.messageStyle;
        return {
          id: pid,
          label: `${labelFor(pid)} (${pid})`,
          brief: {
            enabled: style?.enabled ?? false,
            forceImportant: style?.forceImportant ?? true,
            styleMode: style?.styleMode ?? "custom_css",
            boxPreset: style?.boxBuilder.presetId ?? "minimal_clean",
            cssChars: style?.css.length ?? 0,
            hasSignature: Boolean(style?.signatureHtml.trim()),
            signaturePosition: style?.signaturePosition ?? "message_footer",
          },
        };
      });
      return { items, total: items.length };
    }

    case "persona_studio.regexes": {
      const items: PhonelineListItem[] = [];
      for (const pid of orderedPersonaIds) {
        const data = store.personas[pid];
        if (!data) continue;
        for (const r of data.regexRules) {
          items.push({
            id: `${pid}::${r.id}`,
            label: `[${labelFor(pid)}] ${r.name}`,
            brief: {
              personaId: pid,
              disabled: r.disabled,
              findRegex: r.findRegex,
              flags: r.flags,
              target: r.target,
              placement: r.placement,
            },
          });
        }
      }
      return { items, total: items.length };
    }

    case "persona_studio.addon_folders": {
      const items: PhonelineListItem[] = [];
      const buckets = [GLOBAL_ADDONS_BUCKET_ID, ...orderedPersonaIds];
      for (const bid of buckets) {
        const data = store.personas[bid];
        const folderCount = data?.addonFolders.length ?? 0;
        const assignedCount = Object.keys(data?.addonFolderAssignments ?? {}).length;
        items.push({
          id: `bucket::${bid}`,
          label: `[${labelFor(bid)}] Bucket Overview & Auto-Group`,
          brief: {
            kind: "bucket",
            bucketId: bid,
            folderCount,
            assignedCount,
          },
        });
        for (const f of data?.addonFolders ?? []) {
          const addonCount = Object.values(data!.addonFolderAssignments).filter((fid) => fid === f.id).length;
          items.push({
            id: `folder::${bid}::${f.id}`,
            label: `[${labelFor(bid)}] Folder: ${f.name}`,
            brief: {
              kind: "folder",
              bucketId: bid,
              addonCount,
              color: f.color,
              collapsed: f.collapsed,
            },
          });
        }
      }
      return { items, total: items.length };
    }

    case "persona_studio.expressions": {
      const items: PhonelineListItem[] = [];
      const activeChatId = await deps.resolveActiveChatId(userId);
      const chatState = activeChatId ? store.chats[activeChatId] : undefined;
      for (const pid of orderedPersonaIds) {
        const data = store.personas[pid];
        items.push({
          id: `config::${pid}`,
          label: `[${labelFor(pid)}] Expression Config`,
          brief: {
            kind: "config",
            personaId: pid,
            mode: data?.expressionConfig.mode ?? "manual",
            displayMode: data?.expressionConfig.displayMode ?? "both",
            spriteCount: data?.expressions.length ?? 0,
            activeLabel: chatState?.activeExpressionByPersona[pid] ?? null,
          },
        });
        for (const expr of data?.expressions ?? []) {
          items.push({
            id: `sprite::${pid}::${expr.id}`,
            label: `[${labelFor(pid)}] Sprite: ${expr.label}`,
            brief: {
              kind: "sprite",
              personaId: pid,
              isFallback: data?.expressionConfig.fallbackLabel === expr.label,
              imageId: expr.imageId,
            },
          });
        }
      }
      return { items, total: items.length };
    }

    case "persona_studio.gallery": {
      const items: PhonelineListItem[] = [];
      const activeChatId = await deps.resolveActiveChatId(userId);
      const chatState = activeChatId ? store.chats[activeChatId] : undefined;
      for (const pid of orderedPersonaIds) {
        const data = store.personas[pid];
        if (!data) continue;
        for (const g of data.gallery) {
          items.push({
            id: `item::${pid}::${g.id}`,
            label: `[${labelFor(pid)}] Gallery: ${g.title}`,
            brief: {
              kind: "gallery_item",
              personaId: pid,
              favorite: g.favorite,
              tags: g.tags,
              imageId: g.imageId,
            },
          });
        }
        const activeAvatarId = chatState?.activeAltAvatarByPersona[pid] ?? null;
        for (const av of data.altAvatars) {
          items.push({
            id: `avatar::${pid}::${av.id}`,
            label: `[${labelFor(pid)}] Alt Avatar: ${av.label}`,
            brief: {
              kind: "alt_avatar",
              personaId: pid,
              activeInChat: activeAvatarId === av.id,
              imageId: av.imageId,
            },
          });
        }
      }
      return { items, total: items.length };
    }

    case "persona_studio.docs": {
      const activePersona = await deps.resolveActivePersona(userId);
      const activeChatId = await deps.resolveActiveChatId(userId);
      const granted = await spindle.permissions.getGranted();
      const docs = buildDocsTopics(granted, userId, activePersona, activeChatId, orderedPersonaIds, labelFor);
      return {
        items: docs.map((d) => ({
          id: d.id,
          label: d.title,
          brief: { topicId: d.id, readOnly: true },
        })),
        total: docs.length,
      };
    }

    default:
      throw new Error(`Unknown surface "${surfaceId}".`);
  }
}

async function readFullItem(
  spindle: SpindleAPI,
  deps: PhonelineDeps,
  userId: string,
  surfaceId: string,
  itemId: string,
): Promise<{ item: Record<string, unknown>; meta?: Record<string, unknown> }> {
  const store = await deps.storeManager.read(userId);
  const { personaMap, orderedPersonaIds, labelFor } = await loadPersonaCatalog(spindle, userId, store);

  switch (surfaceId) {
    case "persona_studio.styles": {
      if (!orderedPersonaIds.includes(itemId)) {
        throw new Error(`Persona "${itemId}" not found.`);
      }
      const data = getOrCreatePersonaData({ ...store, personas: { ...store.personas } }, itemId);
      return {
        item: {
          personaId: itemId,
          enabled: data.messageStyle.enabled,
          forceImportant: data.messageStyle.forceImportant,
          styleMode: data.messageStyle.styleMode,
          boxPreset: data.messageStyle.boxBuilder.presetId,
          boxBuilder: { ...data.messageStyle.boxBuilder },
          css: data.messageStyle.css,
          signatureHtml: data.messageStyle.signatureHtml,
          signaturePosition: data.messageStyle.signaturePosition,
        },
        meta: { personaName: labelFor(itemId) },
      };
    }

    case "persona_studio.regexes": {
      const sep = itemId.indexOf("::");
      if (sep === -1) {
        throw new Error(`Invalid regex item ID "${itemId}". Expected "<personaId>::<ruleId>".`);
      }
      const pid = itemId.slice(0, sep);
      const rid = itemId.slice(sep + 2);
      if (rid === "__new__") {
        if (!orderedPersonaIds.includes(pid)) {
          throw new Error(`Persona "${pid}" not found.`);
        }
        return {
          item: {
            personaId: pid,
            ruleId: "__new__",
            folder: "",
            name: "",
            findRegex: "",
            replaceString: "",
            flags: "g",
            placement: ["user_input", "ai_output"],
            target: "display",
            minDepth: null,
            maxDepth: null,
            trimStrings: [],
            runOnEdit: false,
            substituteMacros: "none",
            disabled: false,
            sortOrder: store.personas[pid]?.regexRules.length ?? 0,
            description: "",
            sourceScriptId: null,
            create: null,
            action: null,
          },
          meta: { template: true, personaName: labelFor(pid) },
        };
      }
      const data = store.personas[pid];
      const rule = data?.regexRules.find((r) => r.id === rid);
      if (!rule) {
        throw new Error(`Regex rule "${itemId}" not found.`);
      }
      return {
        item: {
          personaId: pid,
          ruleId: rule.id,
          folder: rule.folder ?? "",
          name: rule.name,
          findRegex: rule.findRegex,
          replaceString: rule.replaceString,
          flags: rule.flags,
          placement: [...rule.placement],
          target: rule.target,
          minDepth: rule.minDepth,
          maxDepth: rule.maxDepth,
          trimStrings: [...rule.trimStrings],
          runOnEdit: rule.runOnEdit,
          substituteMacros: rule.substituteMacros,
          disabled: rule.disabled,
          sortOrder: rule.sortOrder,
          description: rule.description,
          sourceScriptId: rule.sourceScriptId,
          action: null,
        },
        meta: { personaName: labelFor(pid) },
      };
    }

    case "persona_studio.addon_folders": {
      if (itemId.startsWith("bucket::")) {
        const bid = itemId.slice("bucket::".length);
        if (bid !== GLOBAL_ADDONS_BUCKET_ID && !orderedPersonaIds.includes(bid)) {
          throw new Error(`Bucket "${bid}" not found.`);
        }
        const data = store.personas[bid];
        const available = await listBucketAddons(spindle, deps, userId, bid, personaMap);
        const assignments = { ...(data?.addonFolderAssignments ?? {}) };
        const unassignedAddonKeys = available.filter((a) => !assignments[a.key]).map((a) => a.key);
        return {
          item: {
            bucketId: bid,
            folders: (data?.addonFolders ?? []).map((f) => ({ ...f })),
            assignments,
            availableAddons: available,
            unassignedAddonKeys,
            createFolder: null,
            deleteFolderId: null,
            action: null,
          },
          meta: { bucketLabel: labelFor(bid) },
        };
      }
      if (itemId.startsWith("folder::")) {
        const rest = itemId.slice("folder::".length);
        const sep = rest.indexOf("::");
        if (sep === -1) {
          throw new Error(`Invalid folder item ID "${itemId}".`);
        }
        const bid = rest.slice(0, sep);
        const fid = rest.slice(sep + 2);
        const data = store.personas[bid];
        const folder = data?.addonFolders.find((f) => f.id === fid);
        if (!folder) {
          throw new Error(`Folder "${itemId}" not found.`);
        }
        const assignedAddonKeys = Object.entries(data!.addonFolderAssignments)
          .filter(([, targetFid]) => targetFid === fid)
          .map(([k]) => k)
          .sort();
        return {
          item: {
            bucketId: bid,
            folderId: folder.id,
            name: folder.name,
            color: folder.color,
            collapsed: folder.collapsed,
            sortOrder: folder.sortOrder,
            assignedAddonKeys,
            action: null,
          },
          meta: { bucketLabel: labelFor(bid) },
        };
      }
      throw new Error(`Invalid add-on folder item ID "${itemId}".`);
    }

    case "persona_studio.expressions": {
      const activeChatId = await deps.resolveActiveChatId(userId);
      const chatState = activeChatId ? store.chats[activeChatId] : undefined;
      if (itemId.startsWith("config::")) {
        const pid = itemId.slice("config::".length);
        if (!orderedPersonaIds.includes(pid)) {
          throw new Error(`Persona "${pid}" not found.`);
        }
        const data = getOrCreatePersonaData({ ...store, personas: { ...store.personas } }, pid);
        const cfg = data.expressionConfig;
        return {
          item: {
            personaId: pid,
            mode: cfg.mode,
            displayMode: cfg.displayMode,
            useAsAvatar: cfg.useAsAvatar,
            sidecarConnectionId: cfg.sidecarConnectionId,
            sidecarModel: cfg.sidecarModel,
            fallbackLabel: cfg.fallbackLabel,
            portraitVisible: cfg.portraitVisible,
            queuedNextLabel: chatState?.queuedNextExpressionByPersona[pid] ?? null,
            activeLabel: chatState?.activeExpressionByPersona[pid] ?? null,
          },
          meta: {
            personaName: labelFor(pid),
            activeChatId,
            availableLabels: data.expressions.map((e) => e.label),
          },
        };
      }
      if (itemId.startsWith("sprite::")) {
        const rest = itemId.slice("sprite::".length);
        const sep = rest.indexOf("::");
        if (sep === -1) {
          throw new Error(`Invalid expression item ID "${itemId}".`);
        }
        const pid = rest.slice(0, sep);
        const eid = rest.slice(sep + 2);
        const data = store.personas[pid];
        const expr = data?.expressions.find((e) => e.id === eid);
        if (!expr) {
          throw new Error(`Expression sprite "${itemId}" not found.`);
        }
        return {
          item: {
            personaId: pid,
            expressionId: expr.id,
            label: expr.label,
            imageId: expr.imageId,
            isFallback: data!.expressionConfig.fallbackLabel === expr.label,
            isActiveInCurrentChat: chatState?.activeExpressionByPersona[pid] === expr.label,
          },
          meta: { personaName: labelFor(pid), activeChatId },
        };
      }
      throw new Error(`Invalid expression item ID "${itemId}".`);
    }

    case "persona_studio.gallery": {
      const activeChatId = await deps.resolveActiveChatId(userId);
      const chatState = activeChatId ? store.chats[activeChatId] : undefined;
      if (itemId.startsWith("item::")) {
        const rest = itemId.slice("item::".length);
        const sep = rest.indexOf("::");
        if (sep === -1) {
          throw new Error(`Invalid gallery item ID "${itemId}".`);
        }
        const pid = rest.slice(0, sep);
        const gid = rest.slice(sep + 2);
        const data = store.personas[pid];
        const item = data?.gallery.find((g) => g.id === gid);
        if (!item) {
          throw new Error(`Gallery item "${itemId}" not found.`);
        }
        return {
          item: {
            personaId: pid,
            itemId: item.id,
            imageId: item.imageId,
            title: item.title,
            caption: item.caption,
            tags: [...item.tags],
            favorite: item.favorite,
            promoteToAltAvatar: data!.altAvatars.some((a) => a.imageId === item.imageId),
          },
          meta: { personaName: labelFor(pid) },
        };
      }
      if (itemId.startsWith("avatar::")) {
        const rest = itemId.slice("avatar::".length);
        const sep = rest.indexOf("::");
        if (sep === -1) {
          throw new Error(`Invalid avatar item ID "${itemId}".`);
        }
        const pid = rest.slice(0, sep);
        const aid = rest.slice(sep + 2);
        const data = store.personas[pid];
        const avatar = data?.altAvatars.find((a) => a.id === aid);
        if (!avatar) {
          throw new Error(`Alternate avatar "${itemId}" not found.`);
        }
        return {
          item: {
            personaId: pid,
            avatarId: avatar.id,
            imageId: avatar.imageId,
            label: avatar.label,
            isActiveForChat: chatState?.activeAltAvatarByPersona[pid] === avatar.id,
          },
          meta: { personaName: labelFor(pid), activeChatId },
        };
      }
      throw new Error(`Invalid gallery item ID "${itemId}".`);
    }

    case "persona_studio.docs": {
      const activePersona = await deps.resolveActivePersona(userId);
      const activeChatId = await deps.resolveActiveChatId(userId);
      const granted = await spindle.permissions.getGranted();
      const docs = buildDocsTopics(granted, userId, activePersona, activeChatId, orderedPersonaIds, labelFor);
      const found = docs.find((d) => d.id === itemId);
      if (!found) {
        throw new Error(`Doc topic "${itemId}" not found.`);
      }
      return {
        item: {
          id: found.id,
          title: found.title,
          content: found.content,
        },
      };
    }

    default:
      throw new Error(`Unknown surface "${surfaceId}".`);
  }
}

async function handleReadItem(
  spindle: SpindleAPI,
  deps: PhonelineDeps,
  userId: string,
  surfaceId: string,
  itemId: string,
  field?: string,
): Promise<{ value: unknown; meta?: Record<string, unknown> }> {
  const res = await readFullItem(spindle, deps, userId, surfaceId, itemId);
  if (field !== undefined) {
    if (!Object.hasOwn(res.item, field)) {
      throw new Error(`Unknown field "${field}" on ${surfaceId}/${itemId}.`);
    }
    return { value: res.item[field], ...(res.meta ? { meta: res.meta } : {}) };
  }
  return { value: res.item, ...(res.meta ? { meta: res.meta } : {}) };
}

async function handleWriteField(
  spindle: SpindleAPI,
  deps: PhonelineDeps,
  userId: string,
  surfaceId: string,
  itemId: string,
  field: string,
  value: unknown,
): Promise<{ ok: boolean; error?: string }> {
  if (surfaceId === "persona_studio.docs") {
    return { ok: false, error: "Surface persona_studio.docs is read-only." };
  }
  if (!KNOWN_SURFACE_IDS.has(surfaceId)) {
    return { ok: false, error: `Unknown surface "${surfaceId}".` };
  }
  if (READ_ONLY_FIELDS_BY_SURFACE[surfaceId]?.has(field)) {
    return { ok: false, error: `Field "${field}" on ${surfaceId} is read-only.` };
  }

  const preReadStore = await deps.storeManager.read(userId);
  const { orderedPersonaIds } = await loadPersonaCatalog(spindle, userId, preReadStore);

  // -------------------- 1. STYLES --------------------
  if (surfaceId === "persona_studio.styles") {
    if (!orderedPersonaIds.includes(itemId)) {
      return { ok: false, error: `Persona "${itemId}" not found.` };
    }
    let writeErr: string | null = null;
    const { store } = await deps.storeManager.mutate(userId, (s) => {
      const data = getOrCreatePersonaData(s, itemId);
      switch (field) {
        case "enabled": {
          const parsed = coerceBoolean(value);
          if (!parsed.ok) {
            writeErr = parsed.error;
            return;
          }
          data.messageStyle.enabled = parsed.value;
          break;
        }
        case "forceImportant": {
          const parsed = coerceBoolean(value);
          if (!parsed.ok) {
            writeErr = parsed.error;
            return;
          }
          data.messageStyle.forceImportant = parsed.value;
          break;
        }
        case "css": {
          if (typeof value !== "string") {
            writeErr = "CSS must be a string.";
            return;
          }
          data.messageStyle.css = sanitizeUserCss(value).css;
          break;
        }
        case "signatureHtml": {
          if (typeof value !== "string") {
            writeErr = "signatureHtml must be a string.";
            return;
          }
          if (isDangerousHtmlSignature(value)) {
            writeErr = "Signature HTML cannot contain <script>, embedded objects, event handlers, or javascript: URLs.";
            return;
          }
          data.messageStyle.signatureHtml = value;
          break;
        }
        case "signaturePosition": {
          if (typeof value !== "string") {
            writeErr = 'signaturePosition must be "message_footer", "message_body_after", or "message_body_before".';
            return;
          }
          const norm = value.trim().toLowerCase() as SignaturePosition;
          if (!VALID_SIGNATURE_POSITIONS.includes(norm)) {
            writeErr = `Invalid signaturePosition "${value}". Allowed: ${VALID_SIGNATURE_POSITIONS.join(", ")}.`;
            return;
          }
          data.messageStyle.signaturePosition = norm;
          break;
        }
        case "styleMode": {
          if (typeof value !== "string") {
            writeErr = 'styleMode must be "custom_css" or "box_studio".';
            return;
          }
          const norm = value.trim().toLowerCase();
          if (norm !== "custom_css" && norm !== "box_studio") {
            writeErr = `Invalid styleMode "${value}". Allowed: custom_css, box_studio.`;
            return;
          }
          data.messageStyle.styleMode = norm;
          break;
        }
        case "boxPreset": {
          if (typeof value !== "string" || !value.trim()) {
            writeErr = "boxPreset must be a non-empty preset ID string.";
            return;
          }
          const preset = getBoxPresetById(value.trim());
          if (!preset) {
            writeErr = `Unknown boxPreset "${value}". Allowed: ${BOX_STUDIO_PRESETS.map((p) => p.id).join(", ")}.`;
            return;
          }
          data.messageStyle.boxBuilder = preset;
          data.messageStyle.styleMode = "box_studio";
          break;
        }
        case "boxBuilder": {
          const parsed = parseJsonObjectInput(value);
          if (!parsed.ok) {
            writeErr = parsed.error;
            return;
          }
          data.messageStyle.boxBuilder = sanitizeBoxBuilderConfig(
            { ...data.messageStyle.boxBuilder, ...parsed.value },
            data.messageStyle.boxBuilder,
          );
          break;
        }
        default:
          writeErr = `Unsupported field "${field}" on persona_studio.styles.`;
      }
    });
    if (writeErr) return { ok: false, error: writeErr };
    const chatId = await deps.resolveActiveChatId(userId);
    const activePersona = await deps.resolveActivePersona(userId);
    deps.pushMacroValues(store, activePersona?.id ?? itemId, chatId);
    await deps.pushSnapshotToUser(userId, { notice: `LumiAgent updated styles for persona ${itemId}.` });
    return { ok: true };
  }

  // -------------------- 2. REGEXES --------------------
  if (surfaceId === "persona_studio.regexes") {
    const sep = itemId.indexOf("::");
    if (sep === -1) {
      return { ok: false, error: `Invalid regex item ID "${itemId}". Expected "<personaId>::<ruleId>".` };
    }
    const pid = itemId.slice(0, sep);
    const rid = itemId.slice(sep + 2);

    if (rid === "__new__" && field === "create") {
      if (!orderedPersonaIds.includes(pid)) {
        return { ok: false, error: `Persona "${pid}" not found.` };
      }
      const parsedObj = parseJsonObjectInput(value);
      if (!parsedObj.ok) return { ok: false, error: parsedObj.error };
      const spec = parsedObj.value;
      const name = typeof spec.name === "string" ? spec.name.trim() : "";
      const findRegex = typeof spec.findRegex === "string" ? spec.findRegex : "";
      const flags = typeof spec.flags === "string" ? spec.flags : "g";
      if (!name) return { ok: false, error: "Regex rule name is required." };
      if (!findRegex.trim()) return { ok: false, error: "findRegex pattern is required." };
      try {
        // eslint-disable-next-line no-new
        new RegExp(findRegex, flags);
      } catch (err) {
        return {
          ok: false,
          error: `Invalid regex pattern: ${err instanceof Error ? err.message : String(err)}`,
        };
      }

      let placement: RegexPlacement[] = ["user_input", "ai_output"];
      if (spec.placement !== undefined) {
        const arr = coerceStringArray(spec.placement);
        if (!arr.ok) return { ok: false, error: arr.error };
        const invalid = arr.value.filter((p) => !VALID_PLACEMENTS.includes(p as RegexPlacement));
        if (invalid.length > 0) {
          return { ok: false, error: `Invalid placement(s): ${invalid.join(", ")}` };
        }
        if (arr.value.length > 0) placement = arr.value as RegexPlacement[];
      }

      const target = parseRegexTargets(spec.target ?? "display");
      if (!target) return { ok: false, error: "Choose at least one valid regex target." };

      const now = Date.now();
      const { store } = await deps.storeManager.mutate(userId, (s) => {
        const data = getOrCreatePersonaData(s, pid);
        const newRule: PersonaRegexRule = {
          id: `prx_${crypto.randomUUID().slice(0, 10)}`,
          name,
          folder: typeof spec.folder === "string" ? spec.folder.trim() : "",
          findRegex,
          replaceString: typeof spec.replaceString === "string" ? spec.replaceString : "",
          flags,
          placement,
          target,
          minDepth: typeof spec.minDepth === "number" ? Math.trunc(spec.minDepth) : null,
          maxDepth: typeof spec.maxDepth === "number" ? Math.trunc(spec.maxDepth) : null,
          trimStrings: Array.isArray(spec.trimStrings)
            ? spec.trimStrings.map((t) => String(t))
            : [],
          runOnEdit: Boolean(spec.runOnEdit),
          substituteMacros:
            typeof spec.substituteMacros === "string"
            && VALID_MACRO_MODES.includes(spec.substituteMacros as RegexMacroMode)
              ? (spec.substituteMacros as RegexMacroMode)
              : "none",
          disabled: Boolean(spec.disabled),
          sortOrder:
            typeof spec.sortOrder === "number" ? Math.trunc(spec.sortOrder) : data.regexRules.length,
          description: typeof spec.description === "string" ? spec.description : "",
          sourceScriptId: null,
          createdAt: now,
          updatedAt: now,
        };
        data.regexRules.push(newRule);
      });
      const chatId = await deps.resolveActiveChatId(userId);
      const activePersona = await deps.resolveActivePersona(userId);
      deps.pushMacroValues(store, activePersona?.id ?? pid, chatId);
      await deps.pushSnapshotToUser(userId, {
        explicitChatId: chatId,
        syncRegex: true,
        notice: `LumiAgent added regex "${name}".`,
      });
      return { ok: true };
    }

    let writeErr: string | null = null;
    const { store } = await deps.storeManager.mutate(userId, (s) => {
      const data = s.personas[pid];
      const idx = data?.regexRules.findIndex((r) => r.id === rid) ?? -1;
      if (!data || idx === -1) {
        writeErr = `Regex rule "${itemId}" not found.`;
        return;
      }
      const rule = data.regexRules[idx];
      const now = Date.now();
      switch (field) {
        case "action": {
          if (typeof value === "string" && value.trim().toLowerCase() === "delete") {
            data.regexRules.splice(idx, 1);
            return;
          }
          writeErr = `Unsupported action "${String(value)}" on regex rule.`;
          return;
        }
        case "name": {
          if (typeof value !== "string" || !value.trim()) {
            writeErr = "Regex name must be a non-empty string.";
            return;
          }
          rule.name = value.trim();
          break;
        }
        case "folder": {
          if (typeof value !== "string") {
            writeErr = "folder must be a string.";
            return;
          }
          rule.folder = value.trim();
          break;
        }
        case "findRegex": {
          if (typeof value !== "string" || !value.trim()) {
            writeErr = "findRegex must be a non-empty string.";
            return;
          }
          try {
            // eslint-disable-next-line no-new
            new RegExp(value, rule.flags ?? "g");
          } catch (err) {
            writeErr = `Invalid regex pattern: ${err instanceof Error ? err.message : String(err)}`;
            return;
          }
          rule.findRegex = value;
          break;
        }
        case "replaceString": {
          if (typeof value !== "string") {
            writeErr = "replaceString must be a string.";
            return;
          }
          rule.replaceString = value;
          break;
        }
        case "flags": {
          if (typeof value !== "string") {
            writeErr = "flags must be a string.";
            return;
          }
          const cleaned = value.trim();
          try {
            // eslint-disable-next-line no-new
            new RegExp(rule.findRegex, cleaned);
          } catch (err) {
            writeErr = `Invalid regex flags "${cleaned}": ${err instanceof Error ? err.message : String(err)}`;
            return;
          }
          rule.flags = cleaned;
          break;
        }
        case "placement": {
          const parsed = coerceStringArray(value);
          if (!parsed.ok) {
            writeErr = parsed.error;
            return;
          }
          const invalid = parsed.value.filter((p) => !VALID_PLACEMENTS.includes(p as RegexPlacement));
          if (invalid.length > 0) {
            writeErr = `Invalid placement(s): ${invalid.join(", ")}. Allowed: ${VALID_PLACEMENTS.join(", ")}.`;
            return;
          }
          if (parsed.value.length === 0) {
            writeErr = "placement must contain at least one entry.";
            return;
          }
          rule.placement = parsed.value as RegexPlacement[];
          break;
        }
        case "target": {
          const norm = parseRegexTargets(value);
          if (!norm) {
            writeErr = "Choose at least one target from prompt, response, display.";
            return;
          }
          rule.target = norm;
          break;
        }
        case "minDepth":
        case "maxDepth": {
          const parsed = coerceNullableInt(value, true);
          if (!parsed.ok) {
            writeErr = parsed.error;
            return;
          }
          if (field === "minDepth") rule.minDepth = parsed.value;
          else rule.maxDepth = parsed.value;
          break;
        }
        case "trimStrings": {
          const parsed = coerceStringArray(value, { trimItems: false, dropEmpty: false });
          if (!parsed.ok) {
            writeErr = parsed.error;
            return;
          }
          rule.trimStrings = parsed.value;
          break;
        }
        case "runOnEdit":
        case "disabled": {
          const parsed = coerceBoolean(value);
          if (!parsed.ok) {
            writeErr = parsed.error;
            return;
          }
          if (field === "runOnEdit") rule.runOnEdit = parsed.value;
          else rule.disabled = parsed.value;
          break;
        }
        case "substituteMacros": {
          if (typeof value !== "string") {
            writeErr = 'substituteMacros must be "none", "find", "raw", "escaped", or "after".';
            return;
          }
          const norm = value.trim().toLowerCase() as RegexMacroMode;
          if (!VALID_MACRO_MODES.includes(norm)) {
            writeErr = `Invalid substituteMacros "${value}". Allowed: ${VALID_MACRO_MODES.join(", ")}.`;
            return;
          }
          rule.substituteMacros = norm;
          break;
        }
        case "sortOrder": {
          const parsed = coerceNullableInt(value, false);
          if (!parsed.ok || parsed.value === null) {
            writeErr = parsed.ok ? "sortOrder cannot be null." : parsed.error;
            return;
          }
          rule.sortOrder = parsed.value;
          break;
        }
        case "description": {
          if (typeof value !== "string") {
            writeErr = "description must be a string.";
            return;
          }
          rule.description = value;
          break;
        }
        default:
          writeErr = `Unsupported field "${field}" on persona_studio.regexes.`;
          return;
      }
      rule.updatedAt = now;
    });
    if (writeErr) return { ok: false, error: writeErr };
    const chatId = await deps.resolveActiveChatId(userId);
    const activePersona = await deps.resolveActivePersona(userId);
    deps.pushMacroValues(store, activePersona?.id ?? pid, chatId);
    await deps.pushSnapshotToUser(userId, {
      explicitChatId: chatId,
      syncRegex: true,
      notice: "LumiAgent updated persona regexes.",
    });
    return { ok: true };
  }

  // -------------------- 3. ADD-ON FOLDERS --------------------
  if (surfaceId === "persona_studio.addon_folders") {
    if (itemId.startsWith("bucket::")) {
      const bid = itemId.slice("bucket::".length);
      if (bid !== GLOBAL_ADDONS_BUCKET_ID && !orderedPersonaIds.includes(bid)) {
        return { ok: false, error: `Bucket "${bid}" not found.` };
      }

      if (field === "action") {
        if (typeof value === "string" && value.trim().toLowerCase() === "auto_group") {
          try {
            await deps.autoGroupBucketAddons(userId, bid);
            return { ok: true };
          } catch (err) {
            return { ok: false, error: err instanceof Error ? err.message : String(err) };
          }
        }
        return { ok: false, error: `Unsupported bucket action "${String(value)}". Expected "auto_group".` };
      }

      if (field === "createFolder") {
        let name = "";
        let color = "#8b7cf8";
        if (typeof value === "string" && !value.trim().startsWith("{")) {
          name = value.trim();
        } else {
          const parsed = parseJsonObjectInput(value);
          if (!parsed.ok) return { ok: false, error: parsed.error };
          name = typeof parsed.value.name === "string" ? parsed.value.name.trim() : "";
          if (typeof parsed.value.color === "string" && parsed.value.color.trim()) {
            color = parsed.value.color.trim();
          }
        }
        if (!name) return { ok: false, error: "Folder name cannot be empty." };
        const { store } = await deps.storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, bid);
          const folder: AddonFolder = {
            id: `fld_${crypto.randomUUID().slice(0, 10)}`,
            name,
            color,
            collapsed: false,
            sortOrder: data.addonFolders.length,
          };
          data.addonFolders.push(folder);
        });
        const chatId = await deps.resolveActiveChatId(userId);
        const activePersona = await deps.resolveActivePersona(userId);
        deps.pushMacroValues(store, activePersona?.id ?? null, chatId);
        await deps.pushSnapshotToUser(userId, { notice: `LumiAgent created add-on folder "${name}".` });
        return { ok: true };
      }

      if (field === "deleteFolderId") {
        if (typeof value !== "string" || !value.trim()) {
          return { ok: false, error: "deleteFolderId must be a folder ID string." };
        }
        const targetFid = value.trim();
        let found = false;
        await deps.storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, bid);
          const before = data.addonFolders.length;
          data.addonFolders = data.addonFolders.filter((f) => f.id !== targetFid);
          found = data.addonFolders.length !== before;
          if (!found) return;
          for (const [k, fid] of Object.entries(data.addonFolderAssignments)) {
            if (fid === targetFid) delete data.addonFolderAssignments[k];
          }
        });
        if (!found) return { ok: false, error: `Folder "${targetFid}" not found in bucket "${bid}".` };
        await deps.pushSnapshotToUser(userId, { notice: "LumiAgent deleted add-on folder." });
        return { ok: true };
      }

      if (field === "assignments") {
        const parsed = parseJsonObjectInput(value);
        if (!parsed.ok) return { ok: false, error: parsed.error };
        let writeErr: string | null = null;
        await deps.storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, bid);
          const validFolderIds = new Set(data.addonFolders.map((f) => f.id));
          for (const [addonKey, target] of Object.entries(parsed.value)) {
            if (!addonKey.startsWith("local:") && !addonKey.startsWith("global:")) {
              writeErr = `Invalid add-on key "${addonKey}". Expected "local:<id>" or "global:<id>".`;
              return;
            }
            if (target === null || target === "") {
              delete data.addonFolderAssignments[addonKey];
              continue;
            }
            if (typeof target !== "string" || !validFolderIds.has(target)) {
              writeErr = `Unknown target folder ID "${String(target)}" for "${addonKey}".`;
              return;
            }
            data.addonFolderAssignments[addonKey] = target;
          }
        });
        if (writeErr) return { ok: false, error: writeErr };
        await deps.pushSnapshotToUser(userId, { notice: "LumiAgent updated add-on folder assignments." });
        return { ok: true };
      }

      return { ok: false, error: `Unsupported field "${field}" on bucket:: item.` };
    }

    if (itemId.startsWith("folder::")) {
      const rest = itemId.slice("folder::".length);
      const sep = rest.indexOf("::");
      if (sep === -1) return { ok: false, error: `Invalid folder item ID "${itemId}".` };
      const bid = rest.slice(0, sep);
      const fid = rest.slice(sep + 2);

      let writeErr: string | null = null;
      await deps.storeManager.mutate(userId, (s) => {
        const data = s.personas[bid];
        const idx = data?.addonFolders.findIndex((f) => f.id === fid) ?? -1;
        if (!data || idx === -1) {
          writeErr = `Folder "${itemId}" not found.`;
          return;
        }
        const folder = data.addonFolders[idx];
        switch (field) {
          case "action": {
            if (typeof value === "string" && value.trim().toLowerCase() === "delete") {
              data.addonFolders.splice(idx, 1);
              for (const [k, targetFid] of Object.entries(data.addonFolderAssignments)) {
                if (targetFid === fid) delete data.addonFolderAssignments[k];
              }
              return;
            }
            writeErr = `Unsupported action "${String(value)}" on folder.`;
            return;
          }
          case "name": {
            if (typeof value !== "string" || !value.trim()) {
              writeErr = "Folder name must be non-empty.";
              return;
            }
            folder.name = value.trim();
            break;
          }
          case "color": {
            if (typeof value !== "string" || !value.trim()) {
              writeErr = "Folder color must be a non-empty CSS color string.";
              return;
            }
            folder.color = value.trim().slice(0, 40);
            break;
          }
          case "collapsed": {
            const parsed = coerceBoolean(value);
            if (!parsed.ok) {
              writeErr = parsed.error;
              return;
            }
            folder.collapsed = parsed.value;
            break;
          }
          case "sortOrder": {
            const parsed = coerceNullableInt(value, false);
            if (!parsed.ok || parsed.value === null) {
              writeErr = parsed.ok ? "sortOrder cannot be null." : parsed.error;
              return;
            }
            folder.sortOrder = parsed.value;
            break;
          }
          case "assignedAddonKeys": {
            const parsed = coerceStringArray(value);
            if (!parsed.ok) {
              writeErr = parsed.error;
              return;
            }
            for (const key of parsed.value) {
              if (!key.startsWith("local:") && !key.startsWith("global:")) {
                writeErr = `Invalid add-on key "${key}". Expected "local:<id>" or "global:<id>".`;
                return;
              }
            }
            for (const [k, targetFid] of Object.entries(data.addonFolderAssignments)) {
              if (targetFid === fid) delete data.addonFolderAssignments[k];
            }
            for (const key of parsed.value) {
              data.addonFolderAssignments[key] = fid;
            }
            break;
          }
          default:
            writeErr = `Unsupported field "${field}" on folder:: item.`;
        }
      });
      if (writeErr) return { ok: false, error: writeErr };
      await deps.pushSnapshotToUser(userId, { notice: "LumiAgent updated add-on folder." });
      return { ok: true };
    }

    return { ok: false, error: `Invalid add-on folder item ID "${itemId}".` };
  }

  // -------------------- 4. EXPRESSIONS --------------------
  if (surfaceId === "persona_studio.expressions") {
    const activeChatId = await deps.resolveActiveChatId(userId);
    if (itemId.startsWith("config::")) {
      const pid = itemId.slice("config::".length);
      if (!orderedPersonaIds.includes(pid)) return { ok: false, error: `Persona "${pid}" not found.` };
      let writeErr: string | null = null;
      const { store } = await deps.storeManager.mutate(userId, (s) => {
        const data = getOrCreatePersonaData(s, pid);
        const cfg: PersonaExpressionConfig = data.expressionConfig;
        switch (field) {
          case "mode": {
            if (typeof value !== "string") {
              writeErr = "mode must be a string.";
              return;
            }
            const norm = value.trim().toLowerCase() as ExpressionMode;
            if (!VALID_EXPRESSION_MODES.includes(norm)) {
              writeErr = `Invalid mode "${value}". Allowed: ${VALID_EXPRESSION_MODES.join(", ")}.`;
              return;
            }
            cfg.mode = norm;
            break;
          }
          case "displayMode": {
            if (typeof value !== "string") {
              writeErr = "displayMode must be a string.";
              return;
            }
            const norm = value.trim().toLowerCase() as ExpressionDisplayMode;
            if (!VALID_DISPLAY_MODES.includes(norm)) {
              writeErr = `Invalid displayMode "${value}". Allowed: ${VALID_DISPLAY_MODES.join(", ")}.`;
              return;
            }
            cfg.displayMode = norm;
            break;
          }
          case "sidecarConnectionId": {
            const parsed = coerceNullableString(value);
            if (!parsed.ok) {
              writeErr = parsed.error;
              return;
            }
            cfg.sidecarConnectionId = parsed.value;
            break;
          }
          case "sidecarModel": {
            const parsed = coerceNullableString(value);
            if (!parsed.ok) {
              writeErr = parsed.error;
              return;
            }
            cfg.sidecarModel = parsed.value;
            break;
          }
          case "useAsAvatar":
          case "portraitVisible": {
            const parsed = coerceBoolean(value);
            if (!parsed.ok) {
              writeErr = parsed.error;
              return;
            }
            cfg[field] = parsed.value;
            break;
          }
          case "fallbackLabel": {
            const parsed = coerceNullableString(value);
            if (!parsed.ok) {
              writeErr = parsed.error;
              return;
            }
            if (parsed.value === null) {
              cfg.fallbackLabel = null;
            } else {
              const matched = data.expressions.find(
                (e) => e.label.toLowerCase() === parsed.value!.toLowerCase(),
              );
              cfg.fallbackLabel = matched?.label ?? normalizeExpressionLabel(parsed.value);
            }
            break;
          }
          case "queuedNextLabel":
          case "activeLabel": {
            if (!activeChatId) {
              writeErr = "No active chat available for setting chat expression state.";
              return;
            }
            const parsed = coerceNullableString(value);
            if (!parsed.ok) {
              writeErr = parsed.error;
              return;
            }
            const chatState = getOrCreateChatState(s, activeChatId);
            const targetMap =
              field === "queuedNextLabel"
                ? chatState.queuedNextExpressionByPersona
                : chatState.activeExpressionByPersona;
            if (parsed.value === null) {
              delete targetMap[pid];
            } else {
              const matched = data.expressions.find(
                (e) => e.label.toLowerCase() === parsed.value!.toLowerCase(),
              );
              if (!matched && data.expressions.length > 0) {
                writeErr = `Expression "${parsed.value}" does not match any uploaded sprite for persona "${pid}".`;
                return;
              }
              targetMap[pid] = matched?.label ?? normalizeExpressionLabel(parsed.value);
            }
            break;
          }
          default:
            writeErr = `Unsupported field "${field}" on expressions config.`;
        }
      });
      if (writeErr) return { ok: false, error: writeErr };
      const activePersona = await deps.resolveActivePersona(userId);
      deps.pushMacroValues(store, activePersona?.id ?? pid, activeChatId);
      await deps.pushSnapshotToUser(userId, {
        explicitChatId: activeChatId,
        notice: "LumiAgent updated persona expression configuration.",
      });
      return { ok: true };
    }

    if (itemId.startsWith("sprite::")) {
      const rest = itemId.slice("sprite::".length);
      const sep = rest.indexOf("::");
      if (sep === -1) return { ok: false, error: `Invalid expression sprite ID "${itemId}".` };
      const pid = rest.slice(0, sep);
      const eid = rest.slice(sep + 2);
      let writeErr: string | null = null;
      const { store } = await deps.storeManager.mutate(userId, (s) => {
        const data = s.personas[pid];
        const expr = data?.expressions.find((e) => e.id === eid);
        if (!data || !expr) {
          writeErr = `Expression sprite "${itemId}" not found.`;
          return;
        }
        switch (field) {
          case "label": {
            if (typeof value !== "string") {
              writeErr = "Expression label must be a string.";
              return;
            }
            const normalized = normalizeExpressionLabel(value);
            if (!normalized) {
              writeErr = "Expression label cannot be empty.";
              return;
            }
            const prevLabel = expr.label;
            expr.label = normalized;
            if (data.expressionConfig.fallbackLabel === prevLabel) {
              data.expressionConfig.fallbackLabel = normalized;
            }
            for (const cs of Object.values(s.chats)) {
              if (cs.activeExpressionByPersona[pid] === prevLabel) {
                cs.activeExpressionByPersona[pid] = normalized;
              }
              if (cs.queuedNextExpressionByPersona[pid] === prevLabel) {
                cs.queuedNextExpressionByPersona[pid] = normalized;
              }
            }
            break;
          }
          case "isFallback": {
            const parsed = coerceBoolean(value);
            if (!parsed.ok) {
              writeErr = parsed.error;
              return;
            }
            if (parsed.value) {
              data.expressionConfig.fallbackLabel = expr.label;
            } else if (data.expressionConfig.fallbackLabel === expr.label) {
              data.expressionConfig.fallbackLabel = null;
            }
            break;
          }
          case "isActiveInCurrentChat": {
            if (!activeChatId) {
              writeErr = "No active chat available for setting active expression.";
              return;
            }
            const parsed = coerceBoolean(value);
            if (!parsed.ok) {
              writeErr = parsed.error;
              return;
            }
            const cs = getOrCreateChatState(s, activeChatId);
            if (parsed.value) {
              cs.activeExpressionByPersona[pid] = expr.label;
            } else if (cs.activeExpressionByPersona[pid] === expr.label) {
              delete cs.activeExpressionByPersona[pid];
            }
            break;
          }
          default:
            writeErr = `Unsupported field "${field}" on expression sprite.`;
        }
      });
      if (writeErr) return { ok: false, error: writeErr };
      const activePersona = await deps.resolveActivePersona(userId);
      deps.pushMacroValues(store, activePersona?.id ?? pid, activeChatId);
      await deps.pushSnapshotToUser(userId, {
        explicitChatId: activeChatId,
        notice: "LumiAgent updated persona expression sprite.",
      });
      return { ok: true };
    }

    return { ok: false, error: `Invalid expression item ID "${itemId}".` };
  }

  // -------------------- 5. GALLERY & ALT AVATARS --------------------
  if (surfaceId === "persona_studio.gallery") {
    const activeChatId = await deps.resolveActiveChatId(userId);
    if (itemId.startsWith("item::")) {
      const rest = itemId.slice("item::".length);
      const sep = rest.indexOf("::");
      if (sep === -1) return { ok: false, error: `Invalid gallery item ID "${itemId}".` };
      const pid = rest.slice(0, sep);
      const gid = rest.slice(sep + 2);
      let writeErr: string | null = null;
      await deps.storeManager.mutate(userId, (s) => {
        const data = s.personas[pid];
        const item = data?.gallery.find((g) => g.id === gid);
        if (!data || !item) {
          writeErr = `Gallery item "${itemId}" not found.`;
          return;
        }
        switch (field) {
          case "title": {
            if (typeof value !== "string" || !value.trim()) {
              writeErr = "Gallery title must be a non-empty string.";
              return;
            }
            item.title = value.trim();
            break;
          }
          case "caption": {
            if (typeof value !== "string") {
              writeErr = "Gallery caption must be a string.";
              return;
            }
            item.caption = value;
            break;
          }
          case "tags": {
            const parsed = coerceStringArray(value);
            if (!parsed.ok) {
              writeErr = parsed.error;
              return;
            }
            item.tags = parsed.value;
            break;
          }
          case "favorite": {
            const parsed = coerceBoolean(value);
            if (!parsed.ok) {
              writeErr = parsed.error;
              return;
            }
            item.favorite = parsed.value;
            break;
          }
          case "promoteToAltAvatar": {
            const parsed = coerceBoolean(value);
            if (!parsed.ok) {
              writeErr = parsed.error;
              return;
            }
            if (parsed.value) {
              const existing = data.altAvatars.find((a) => a.imageId === item.imageId);
              if (!existing) {
                data.altAvatars.push({
                  id: `alt_${crypto.randomUUID().slice(0, 10)}`,
                  imageId: item.imageId,
                  label: item.title || "Alt Look",
                  createdAt: Date.now(),
                });
              }
            } else {
              data.altAvatars = data.altAvatars.filter((a) => a.imageId !== item.imageId);
            }
            break;
          }
          default:
            writeErr = `Unsupported field "${field}" on gallery item.`;
        }
      });
      if (writeErr) return { ok: false, error: writeErr };
      await deps.pushSnapshotToUser(userId, { notice: "LumiAgent updated persona gallery item." });
      return { ok: true };
    }

    if (itemId.startsWith("avatar::")) {
      const rest = itemId.slice("avatar::".length);
      const sep = rest.indexOf("::");
      if (sep === -1) return { ok: false, error: `Invalid avatar item ID "${itemId}".` };
      const pid = rest.slice(0, sep);
      const aid = rest.slice(sep + 2);
      let writeErr: string | null = null;
      const { store } = await deps.storeManager.mutate(userId, (s) => {
        const data = s.personas[pid];
        const avatar = data?.altAvatars.find((a) => a.id === aid);
        if (!data || !avatar) {
          writeErr = `Alternate avatar "${itemId}" not found.`;
          return;
        }
        switch (field) {
          case "label": {
            if (typeof value !== "string" || !value.trim()) {
              writeErr = "Avatar label must be a non-empty string.";
              return;
            }
            avatar.label = value.trim();
            break;
          }
          case "isActiveForChat": {
            if (!activeChatId) {
              writeErr = "No active chat available for switching alternate avatar.";
              return;
            }
            const parsed = coerceBoolean(value);
            if (!parsed.ok) {
              writeErr = parsed.error;
              return;
            }
            const cs = getOrCreateChatState(s, activeChatId);
            if (parsed.value) {
              cs.activeAltAvatarByPersona[pid] = avatar.id;
            } else if (cs.activeAltAvatarByPersona[pid] === avatar.id) {
              delete cs.activeAltAvatarByPersona[pid];
            }
            break;
          }
          default:
            writeErr = `Unsupported field "${field}" on alternate avatar.`;
        }
      });
      if (writeErr) return { ok: false, error: writeErr };
      const activePersona = await deps.resolveActivePersona(userId);
      deps.pushMacroValues(store, activePersona?.id ?? pid, activeChatId);
      await deps.pushSnapshotToUser(userId, {
        explicitChatId: activeChatId,
        notice: "LumiAgent updated persona alternate avatar.",
      });
      return { ok: true };
    }

    return { ok: false, error: `Invalid gallery item ID "${itemId}".` };
  }

  return { ok: false, error: `Unsupported surface "${surfaceId}".` };
}

function flattenForGrep(
  obj: unknown,
  prefix: string,
  out: Array<{ fieldPath: string; text: string }>,
): void {
  if (obj === null || obj === undefined) return;
  if (typeof obj === "string") {
    out.push({ fieldPath: prefix, text: obj });
    return;
  }
  if (typeof obj === "number" || typeof obj === "boolean") {
    out.push({ fieldPath: prefix, text: String(obj) });
    return;
  }
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      flattenForGrep(obj[i], `${prefix}[${i}]`, out);
    }
    return;
  }
  if (typeof obj === "object") {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      const next = prefix ? `${prefix}.${k}` : k;
      flattenForGrep(v, next, out);
    }
  }
}

async function handleGrepItems(
  spindle: SpindleAPI,
  deps: PhonelineDeps,
  userId: string,
  surfaceId: string,
  pattern: string,
  options: { ignoreCase?: boolean; fieldPrefix?: string; head?: number },
): Promise<{ hits: PhonelineGrepHit[]; truncated: boolean }> {
  let re: RegExp;
  try {
    re = new RegExp(pattern, options.ignoreCase ? "i" : "");
  } catch (err) {
    throw new Error(
      `Invalid grep regex pattern: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const head = Math.min(Math.max(1, Math.trunc(Number(options.head) || 50)), 200);
  const listed = await handleListItems(spindle, deps, userId, surfaceId);

  const hits: PhonelineGrepHit[] = [];
  let truncated = false;
  const fp = options.fieldPrefix?.trim() ?? "";

  for (const li of listed.items) {
    let full: { item: Record<string, unknown> };
    try {
      full = await readFullItem(spindle, deps, userId, surfaceId, li.id);
    } catch {
      continue;
    }
    const flat: Array<{ fieldPath: string; text: string }> = [];
    flattenForGrep(full.item, "", flat);
    for (const entry of flat) {
      if (fp && entry.fieldPath !== fp && !entry.fieldPath.startsWith(`${fp}.`) && !entry.fieldPath.startsWith(`${fp}[`)) {
        continue;
      }
      const lines = entry.text.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const lineText = lines[i];
        const m = re.exec(lineText);
        if (!m) continue;
        if (hits.length >= head) {
          truncated = true;
          return { hits, truncated };
        }
        hits.push({
          itemId: li.id,
          itemLabel: li.label,
          fieldPath: entry.fieldPath,
          line: i + 1,
          match: m[0],
          preview: lineText.slice(0, 200),
        });
      }
    }
  }

  return { hits, truncated };
}

// ---------------------------------------------------------------------------
// Dynamic Phoneline Registration & Dispatcher
// ---------------------------------------------------------------------------

let registeredPolicyKey: string | null = null;

export function syncLumiAgentPhonelineRegistration(
  spindle: SpindleAPI,
  deps: PhonelineDeps,
): boolean {
  const hasChars = spindle.permissions.has("characters");
  if (!hasChars) {
    if (registeredPolicyKey !== null) {
      try {
        spindle.rpcPool.unregister(PHONELINE_ENDPOINT);
      } catch {
        // Ignore teardown errors on permission revoke
      }
      registeredPolicyKey = null;
    }
    return false;
  }

  const requiredPerms = [
    "characters",
    ...OPTIONAL_PHONELINE_PERMISSIONS.filter((p) => spindle.permissions.has(p)),
  ];
  const nextPolicyKey = requiredPerms.join(",");

  if (registeredPolicyKey !== nextPolicyKey) {
    const version = spindle.manifest.version || "1.2.0";
    spindle.rpcPool.handle(
      PHONELINE_ENDPOINT,
      async (ctx: SharedRpcRequestContextDTO) => {
        if (ctx.requesterExtensionId !== "lumiagent") {
          throw new Error(`Unauthorized Phone Line caller: ${ctx.requesterExtensionId}`);
        }
        if (!spindle.permissions.has("characters")) {
          throw new Error('Permission "characters" is required for Persona Studio Phone Line.');
        }

        const rawReq = await spindle.rpcPool.read<PhonelineRequestEnvelope | null | undefined>(
          `${ctx.requesterExtensionId}.phoneline_request`,
        );
        if (!rawReq || typeof rawReq !== "object" || typeof (rawReq as { op?: unknown }).op !== "string") {
          throw new Error("Invalid Phone Line request envelope.");
        }

        switch (rawReq.op) {
          case "describe":
            return buildManifest(version);

          case "system_prompt": {
            const uid = typeof rawReq.userId === "string" ? rawReq.userId.trim() : "";
            if (!uid) return { text: null };
            const store = await deps.storeManager.read(uid);
            const { orderedPersonaIds, labelFor } = await loadPersonaCatalog(spindle, uid, store);
            const active = await deps.resolveActivePersona(uid);
            const activeChat = await deps.resolveActiveChatId(uid);
            const personaHint = active
              ? `${labelFor(active.id)} (${active.id})`
              : orderedPersonaIds.length > 0
                ? `${labelFor(orderedPersonaIds[0])} (${orderedPersonaIds[0]})`
                : "none";
            return {
              text: [
                `Persona Studio is connected via Phone Line (${orderedPersonaIds.length} persona(s), active persona: ${personaHint}, active chat: ${activeChat ?? "none"}).`,
                "Use list_external / read_external / edit_external / update_external on persona_studio.styles, persona_studio.regexes, persona_studio.addon_folders, persona_studio.expressions, persona_studio.gallery, and persona_studio.docs.",
                "Do not write Persona Studio state under character.extensions; read persona_studio.docs first for exact item IDs and field schemas.",
              ].join(" "),
            };
          }

          case "check_read": {
            const uid = typeof rawReq.userId === "string" ? rawReq.userId.trim() : "";
            if (!uid) return { ok: false, message: "Missing userId in Phone Line check_read." };
            const extPath = String(rawReq.extPath ?? "").trim();
            const parsed = parseExtPath(extPath);
            if (parsed.hasSlash && parsed.surfaceId && !KNOWN_SURFACE_IDS.has(parsed.surfaceId)) {
              return { ok: false, message: `Unknown Persona Studio surface "${parsed.surfaceId}".` };
            }
            return { ok: true };
          }

          case "check_write": {
            const uid = typeof rawReq.userId === "string" ? rawReq.userId.trim() : "";
            if (!uid) return { ok: false, message: "Missing userId in Phone Line check_write." };
            const extPath = String(rawReq.extPath ?? "").trim();
            const parsed = parseExtPath(extPath);
            if (
              !parsed.hasSlash
              && (extPath === "persona_studio"
                || extPath.startsWith("persona_studio.")
                || extPath.startsWith("character.extensions.persona_studio"))
              && !KNOWN_SURFACE_IDS.has(extPath)
            ) {
              return {
                ok: false,
                message:
                  "Persona Studio stores data in per-persona userStorage, not under character.extensions. Use list_external, read_external, edit_external, or update_external on persona_studio.* surfaces instead.",
              };
            }
            if (!parsed.surfaceId) {
              return {
                ok: false,
                message:
                  "Persona Studio stores data in per-persona userStorage, not under character.extensions. Use list_external, read_external, edit_external, or update_external on persona_studio.* surfaces instead.",
              };
            }
            if (!KNOWN_SURFACE_IDS.has(parsed.surfaceId)) {
              return { ok: false, message: `Unknown Persona Studio surface "${parsed.surfaceId}".` };
            }
            if (parsed.surfaceId === "persona_studio.docs") {
              return { ok: false, message: "Surface persona_studio.docs is read-only." };
            }
            if (
              parsed.surfaceId === "persona_studio.regexes"
              && parsed.itemId
              && (parsed.itemId.startsWith("lumiverse:") || parsed.itemId.startsWith("native:"))
            ) {
              return {
                ok: false,
                message: "Native non-Persona-Studio regex scripts cannot be modified via Persona Studio.",
              };
            }
            if (parsed.field && READ_ONLY_FIELDS_BY_SURFACE[parsed.surfaceId]?.has(parsed.field)) {
              return {
                ok: false,
                message: `Field "${parsed.field}" on ${parsed.surfaceId} is read-only.`,
              };
            }
            return { ok: true };
          }

          case "list_items": {
            const uid = typeof rawReq.userId === "string" ? rawReq.userId.trim() : "";
            if (!uid) throw new Error("Missing userId in Phone Line list_items request.");
            return await handleListItems(spindle, deps, uid, String(rawReq.surfaceId ?? ""));
          }

          case "read_item": {
            const uid = typeof rawReq.userId === "string" ? rawReq.userId.trim() : "";
            if (!uid) throw new Error("Missing userId in Phone Line read_item request.");
            return await handleReadItem(
              spindle,
              deps,
              uid,
              String(rawReq.surfaceId ?? ""),
              String(rawReq.itemId ?? ""),
              rawReq.field,
            );
          }

          case "write_field": {
            const uid = typeof rawReq.userId === "string" ? rawReq.userId.trim() : "";
            if (!uid) return { ok: false, error: "Missing userId." };
            return await handleWriteField(
              spindle,
              deps,
              uid,
              String(rawReq.surfaceId ?? ""),
              String(rawReq.itemId ?? ""),
              String(rawReq.field ?? ""),
              rawReq.value,
            );
          }

          case "grep_items": {
            const uid = typeof rawReq.userId === "string" ? rawReq.userId.trim() : "";
            if (!uid) throw new Error("Missing userId in Phone Line grep_items request.");
            return await handleGrepItems(
              spindle,
              deps,
              uid,
              String(rawReq.surfaceId ?? ""),
              String(rawReq.pattern ?? ""),
              {
                ignoreCase: rawReq.ignoreCase,
                fieldPrefix: rawReq.fieldPrefix,
                head: rawReq.head,
              },
            );
          }

          default:
            throw new Error(`Unsupported Phone Line op: ${String((rawReq as { op?: unknown }).op)}`);
        }
      },
      { requires: requiredPerms },
    );
    registeredPolicyKey = nextPolicyKey;
    void spindle.rpcPool.read(LUMIAGENT_PROBE_ENDPOINT).catch(() => {});
  }

  return true;
}

export function resetLumiAgentPhonelineForTest(): void {
  registeredPolicyKey = null;
}
