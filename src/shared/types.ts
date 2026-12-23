import type {
  RegexMacroModeDTO,
  RegexPlacementDTO,
  RegexScopeDTO,
  RegexTargetDTO,
} from "lumiverse-spindle-types";

export const EXTENSION_ID = "persona_studio";
export const COUNCIL_EXPRESSION_TOOL_NAME = "persona_studio_set_expression";
export const USER_STORE_FILE = "persona_studio_store.json";
export const GLOBAL_ADDONS_BUCKET_ID = "__global__";

export interface PersonaGalleryItem {
  id: string;
  imageId: string;
  title: string;
  caption: string;
  tags: string[];
  favorite: boolean;
  createdAt: number;
}

export interface PersonaAltAvatar {
  id: string;
  imageId: string;
  label: string;
  createdAt: number;
}

export interface PersonaExpressionItem {
  id: string;
  label: string;
  /** Human-readable spelling. Matching and macros use the normalized label. */
  displayName?: string;
  imageId: string;
  createdAt: number;
}

export type ExpressionMode = "manual" | "sidecar" | "council";
export type ExpressionDisplayMode = "both" | "avatar_only" | "portrait_only";

export interface PersonaExpressionConfig {
  mode: ExpressionMode;
  displayMode: ExpressionDisplayMode;
  /** Follow the current chat expression instead of using historical message stamps. */
  useAsAvatar: boolean;
  sidecarConnectionId: string | null;
  sidecarModel: string | null;
  fallbackLabel: string | null;
  portraitVisible: boolean;
  portraitPosition: { x: number; y: number };
  portraitSize: { width: number; height: number };
}

export interface AddonFolder {
  id: string;
  name: string;
  color: string;
  collapsed: boolean;
  sortOrder: number;
}

// The host supports Memory and multiple targets ahead of the pinned Spindle declarations.
export type PersonaRegexPlacement = RegexPlacementDTO | "memory";
export type PersonaRegexTarget = RegexTargetDTO | RegexTargetDTO[];

export interface PersonaRegexRule {
  id: string;
  name: string;
  folder?: string;
  findRegex: string;
  replaceString: string;
  flags: string;
  placement: PersonaRegexPlacement[];
  target: PersonaRegexTarget;
  minDepth: number | null;
  maxDepth: number | null;
  trimStrings: string[];
  runOnEdit: boolean;
  substituteMacros: RegexMacroModeDTO;
  disabled: boolean;
  sortOrder: number;
  description: string;
  sourceScriptId?: string | null;
  createdAt: number;
  updatedAt: number;
}

export type SignaturePosition =
  | "message_footer"
  | "message_body_after"
  | "message_body_before";

export type PersonaStyleMode = "custom_css" | "box_studio";

export type BoxFrameStyle =
  | "none"
  | "solid"
  | "double_ornate"
  | "dashed_stitch"
  | "neon_glow"
  | "retro_bevel"
  | "ribbon_accent"
  | "lace_scallop";

export type BoxShadowIntensity = "none" | "soft" | "dramatic" | "neon";

export type BoxDecoIconId =
  | "none"
  | "candy"
  | "skull"
  | "cherries"
  | "heart"
  | "sparkle"
  | "crown"
  | "moon"
  | "butterfly"
  | "paw"
  | "bow"
  | "flower"
  | "bat"
  | "star"
  | "music";

export type BoxDecoPlacement =
  | "top_right"
  | "top_left"
  | "bottom_right"
  | "bottom_left"
  | "top_corners"
  | "all_corners"
  | "watermark";

export type BoxAvatarPosition = "default" | "right" | "left" | "top_center" | "hidden";
export type BoxAvatarShape = "default" | "circle" | "rounded" | "square" | "arch";
export type BoxAvatarRing = "none" | "frame_match" | "double_ring";
export type BoxDialogueStyle = "normal" | "bold" | "glow" | "pill_tint";
export type BoxPaddingSize = "compact" | "normal" | "cozy";

export interface BoxBuilderConfig {
  presetId: string;
  bodyBgMode: "solid" | "gradient";
  bodyBgColor: string;
  bodyBgColor2: string;
  bodyBgAngle: number;
  bodyBgOpacity: number;
  hideAvatarBg: boolean;
  textColor: string;
  dialogueColor: string;
  dialogueStyle: BoxDialogueStyle;
  italicColor: string;
  nameColor: string;
  cornerUniform: boolean;
  cornerRadius: number;
  cornerTL: number;
  cornerTR: number;
  cornerBR: number;
  cornerBL: number;
  paddingSize: BoxPaddingSize;
  frameStyle: BoxFrameStyle;
  frameColor: string;
  frameAccentColor: string;
  borderWidth: number;
  shadowIntensity: BoxShadowIntensity;
  decoIcon: BoxDecoIconId;
  decoPlacement: BoxDecoPlacement;
  decoColor: string;
  decoSize: number;
  decoOpacity: number;
  avatarPosition: BoxAvatarPosition;
  avatarShape: BoxAvatarShape;
  avatarRing: BoxAvatarRing;
}

export interface PersonaMessageStyleConfig {
  enabled: boolean;
  styleMode: PersonaStyleMode;
  css: string;
  forceImportant: boolean;
  signatureHtml: string;
  signaturePosition: SignaturePosition;
  boxBuilder: BoxBuilderConfig;
}

export interface PersonaStudioData {
  gallery: PersonaGalleryItem[];
  altAvatars: PersonaAltAvatar[];
  defaultAltAvatarId: string | null;
  expressions: PersonaExpressionItem[];
  expressionConfig: PersonaExpressionConfig;
  addonFolders: AddonFolder[];
  /** Key format: `"local:<addonId>"` or `"global:<addonId>"` -> `folderId`. */
  addonFolderAssignments: Record<string, string>;
  regexRules: PersonaRegexRule[];
  messageStyle: PersonaMessageStyleConfig;
}

export interface MessageVisualStamp {
  personaId: string;
  expressionLabel?: string | null;
  expressionImageId?: string | null;
  altAvatarId?: string | null;
  altAvatarImageId?: string | null;
}

export interface ChatPersonaVisualState {
  /**
   * Keyed by personaId:
   * - `string`: use that alt avatar ID in this chat
   * - `null`: explicitly use the persona's base avatar in this chat (overriding persona default alt)
   * - absent/`undefined`: inherit persona's `defaultAltAvatarId`
   */
  activeAltAvatarByPersona: Record<string, string | null>;
  /** Queued expression label to stamp onto the next user message sent by this persona in this chat. */
  queuedNextExpressionByPersona: Record<string, string | null>;
  /** Currently active expression label for this persona in this chat (drives portrait sprite + macro). */
  activeExpressionByPersona: Record<string, string | null>;
  /** Per-message visual stamp captured when each user message was sent or detected. */
  messageVisuals: Record<string, MessageVisualStamp>;
}

export interface PersonaStudioUserStore {
  version: 1;
  globalStyleKillSwitch: boolean;
  personas: Record<string, PersonaStudioData>;
  chats: Record<string, ChatPersonaVisualState>;
}

export interface PersonaLocalAddonSummary {
  id: string;
  label: string;
  enabled: boolean;
  sortOrder: number;
  avatarImageId: string | null;
}

export interface PersonaAttachedGlobalAddonSummary {
  id: string;
  enabled: boolean;
}

export interface PersonaSummary {
  id: string;
  name: string;
  title: string;
  imageId: string | null;
  isDefault: boolean;
  localAddons: PersonaLocalAddonSummary[];
  attachedGlobalAddons: PersonaAttachedGlobalAddonSummary[];
}

export interface GlobalAddonSummary {
  id: string;
  label: string;
  sortOrder: number;
}

export interface ConnectionSummary {
  id: string;
  name: string;
  provider: string;
  model: string;
}

export interface LibraryRegexSummary {
  id: string;
  name: string;
  findRegex: string;
  replaceString: string;
  flags: string;
  scope: RegexScopeDTO;
  target: PersonaRegexTarget;
  placement: PersonaRegexPlacement[];
  folder: string;
  description: string;
  canMutate: boolean;
  managedByPersonaStudio: boolean;
}

export interface PersonaStudioSnapshot {
  activeChatId: string | null;
  activePersonaId: string | null;
  grantedPermissions: string[];
  personas: PersonaSummary[];
  globalAddons: GlobalAddonSummary[];
  connections: ConnectionSummary[];
  libraryRegexes: LibraryRegexSummary[];
  store: PersonaStudioUserStore;
  syncedRegexCount: number;
}

// ---------------------------------------------------------------------------
// Frontend -> Backend IPC Protocol
// ---------------------------------------------------------------------------

export interface PersonaRegexRuleInput {
  id?: string;
  name: string;
  folder?: string;
  findRegex: string;
  replaceString?: string;
  flags?: string;
  placement?: PersonaRegexPlacement[];
  target?: PersonaRegexTarget;
  minDepth?: number | null;
  maxDepth?: number | null;
  trimStrings?: string[];
  runOnEdit?: boolean;
  substituteMacros?: RegexMacroModeDTO;
  disabled?: boolean;
  sortOrder?: number;
  description?: string;
}

// Base64 text plus the JSON envelope must fit in a single Spindle WebSocket message.
export const UPLOAD_PART_CHARS = 768 * 1024;
export const JSON_TRANSFER_PART_CHARS = 512 * 1024;
export const MAX_JSON_TRANSFER_PARTS = 256;
export interface ImageUploadPart {
  type: "ps:upload:part";
  destination: "gallery" | "expressions";
  personaId: string;
  filename: string;
  transferId: string;
  index: number;
  last: boolean;
  data: string;
}
export interface ImageUploadAck {
  type: "ps:upload:ack";
  transferId: string;
  index: number;
  error?: string;
}

export interface PersonaExportOptionsDTO {
  format: "card_v2" | "lumiverse_persona";
  includeAddonsInDescription: "all" | "enabled" | "none";
  includeImages: boolean;
  includeGalleryImages: boolean;
  includeStudioData: boolean;
}

export interface PersonaImportPart {
  type: "ps:import:part";
  transferId: string;
  index: number;
  last: boolean;
  data: string;
  cardFieldMode: "description" | "addons";
  importImages: boolean;
  importStudioData: boolean;
  switchToImported: boolean;
}

export interface PersonaImportAck {
  type: "ps:import:ack";
  transferId: string;
  index: number;
  error?: string;
  createdPersonaId?: string;
  summary?: string;
}

export interface PersonaExportStartMsg {
  type: "ps:export:start";
  exportId: string;
  filename: string;
  mimeType: string;
  totalParts: number;
  byteLength: number;
  summary: string;
}

export interface PersonaExportPartMsg {
  type: "ps:export:part";
  exportId: string;
  index: number;
  last: boolean;
  data: string;
}

export interface CharacterSummaryForImport {
  id: string;
  name: string;
  tags: string[];
  hasAvatar: boolean;
  descriptionPreview: string;
  extraFields: string[];
}

export type FrontendToBackendMessage =
  | ImageUploadPart
  | PersonaImportPart
  | { type: "ps:init"; activeChatId?: string | null }
  | { type: "ps:refresh"; activeChatId?: string | null }
  | {
      type: "ps:export:persona";
      personaId: string;
      options: PersonaExportOptionsDTO;
    }
  | {
      type: "ps:export:to_character";
      personaId: string;
      includeAddonsInDescription: "all" | "enabled" | "none";
      includeAvatar: boolean;
    }
  | {
      type: "ps:import:list_characters";
    }
  | {
      type: "ps:import:from_character";
      characterId: string;
      cardFieldMode: "description" | "addons";
      importAvatar: boolean;
      switchToImported: boolean;
    }
  | {
      type: "ps:gallery:upload";
      personaId: string;
      items: Array<{
        dataUrl: string;
        filename: string;
        title?: string;
        caption?: string;
        tags?: string[];
      }>;
    }
  | {
      type: "ps:gallery:update_item";
      personaId: string;
      itemId: string;
      patch: {
        title?: string;
        caption?: string;
        tags?: string[];
        favorite?: boolean;
      };
    }
  | {
      type: "ps:gallery:delete_item";
      personaId: string;
      itemId: string;
      deleteImageAsset?: boolean;
    }
  | {
      type: "ps:gallery:promote_to_avatar";
      personaId: string;
      itemId: string;
      label?: string;
      activateInChatId?: string | null;
      setAsPersonaDefault?: boolean;
    }
  | {
      type: "ps:gallery:promote_to_expression";
      personaId: string;
      itemId: string;
      label: string;
    }
  | {
      type: "ps:avatar:upload";
      personaId: string;
      dataUrl: string;
      filename: string;
      label?: string;
      activateInChatId?: string | null;
      setAsPersonaDefault?: boolean;
    }
  | {
      type: "ps:avatar:rename";
      personaId: string;
      avatarId: string;
      label: string;
    }
  | {
      type: "ps:avatar:delete";
      personaId: string;
      avatarId: string;
      deleteImageAsset?: boolean;
    }
  | {
      type: "ps:avatar:set_default";
      personaId: string;
      avatarId: string | null;
    }
  | {
      type: "ps:avatar:set_chat_active";
      chatId: string;
      personaId: string;
      /** `string` = alt avatar id; `null` = force base persona avatar; `"inherit"` = clear chat override. */
      avatarId: string | null | "inherit";
    }
  | {
      type: "ps:expr:upload_batch";
      personaId: string;
      items: Array<{
        dataUrl: string;
        filename: string;
        label?: string;
      }>;
    }
  | {
      type: "ps:expr:rename";
      personaId: string;
      expressionId: string;
      label: string;
    }
  | {
      type: "ps:expr:delete";
      personaId: string;
      expressionId: string;
      deleteImageAsset?: boolean;
    }
  | {
      type: "ps:expr:update_config";
      personaId: string;
      patch: Partial<PersonaExpressionConfig>;
    }
  | {
      type: "ps:expr:queue_next";
      chatId: string;
      personaId: string;
      label: string | null;
    }
  | {
      type: "ps:expr:set_active";
      chatId: string;
      personaId: string;
      label: string | null;
      messageId?: string | null;
    }
  | {
      type: "ps:expr:detect_now";
      chatId: string;
      personaId: string;
      messageId?: string | null;
    }
  | {
      type: "ps:expr:list_models";
      connectionId: string;
    }
  | {
      type: "ps:folders:create";
      personaId: string;
      name: string;
      color?: string;
    }
  | {
      type: "ps:folders:update";
      personaId: string;
      folderId: string;
      patch: { name?: string; color?: string; collapsed?: boolean; sortOrder?: number };
    }
  | {
      type: "ps:folders:delete";
      personaId: string;
      folderId: string;
    }
  | {
      type: "ps:folders:assign";
      personaId: string;
      addonKind: "local" | "global";
      addonId: string;
      folderId: string | null;
    }
  | {
      type: "ps:folders:bulk_toggle";
      personaId: string;
      folderId: string | null;
      enabled: boolean;
    }
  | {
      type: "ps:folders:auto_group";
      personaId: string;
    }
  | {
      type: "ps:regex:upsert";
      personaId: string;
      rule: PersonaRegexRuleInput;
      activeChatId?: string | null;
    }
  | {
      type: "ps:regex:delete";
      personaId: string;
      ruleId: string;
      activeChatId?: string | null;
    }
  | {
      type: "ps:regex:toggle";
      personaId: string;
      ruleId: string;
      disabled: boolean;
      activeChatId?: string | null;
    }
  | {
      type: "ps:regex:import_library";
      personaId: string;
      sourceScriptId: string;
      activeChatId?: string | null;
    }
  | {
      type: "ps:regex:sync_now";
      activeChatId?: string | null;
    }
  | {
      type: "ps:style:update";
      personaId: string;
      styleSaveId?: string;
      patch: Partial<Omit<PersonaMessageStyleConfig, "boxBuilder">> & {
        boxBuilder?: Partial<BoxBuilderConfig>;
      };
    }
  | {
      type: "ps:style:set_killswitch";
      enabled: boolean;
    };

export type BackendToFrontendMessage =
  | ImageUploadAck
  | PersonaImportAck
  | PersonaExportStartMsg
  | PersonaExportPartMsg
  | {
      type: "ps:characters";
      characters: CharacterSummaryForImport[];
    }
  | {
      type: "ps:snapshot";
      snapshot: PersonaStudioSnapshot;
      regexSavedFor?: string;
      styleSaveId?: string;
      notice?: string;
    }
  | {
      type: "ps:models";
      connectionId: string;
      models: Array<{ id: string; label: string }>;
    }
  | {
      type: "ps:toast";
      level: "info" | "success" | "warn" | "error";
      message: string;
    }
  | {
      type: "ps:error";
      action: string;
      styleSaveId?: string;
      message: string;
    };

export function isFrontendMessage(raw: unknown): raw is FrontendToBackendMessage {
  return (
    typeof raw === "object"
    && raw !== null
    && typeof (raw as { type?: unknown }).type === "string"
    && (raw as { type: string }).type.startsWith("ps:")
  );
}

export function isBackendMessage(raw: unknown): raw is BackendToFrontendMessage {
  if (typeof raw !== "object" || raw === null) return false;
  const t = (raw as { type?: unknown }).type;
  return (
    t === "ps:snapshot"
    || t === "ps:models"
    || t === "ps:toast"
    || t === "ps:error"
    || t === "ps:upload:ack"
    || t === "ps:import:ack"
    || t === "ps:export:start"
    || t === "ps:export:part"
    || t === "ps:characters"
  );
}

// ---------------------------------------------------------------------------
// Store Factories, Normalization & Resolution Helpers
// ---------------------------------------------------------------------------

export function makeAddonAssignmentKey(kind: "local" | "global", addonId: string): string {
  return `${kind}:${addonId}`;
}

export function createDefaultExpressionConfig(): PersonaExpressionConfig {
  return {
    mode: "manual",
    displayMode: "both",
    useAsAvatar: false,
    sidecarConnectionId: null,
    sidecarModel: null,
    fallbackLabel: null,
    portraitVisible: true,
    portraitPosition: { x: 24, y: 120 },
    portraitSize: { width: 200, height: 324 },
  };
}

export function createDefaultBoxBuilderConfig(): BoxBuilderConfig {
  return {
    presetId: "minimal_clean",
    bodyBgMode: "gradient",
    bodyBgColor: "#1b192b",
    bodyBgColor2: "#26213c",
    bodyBgAngle: 145,
    bodyBgOpacity: 92,
    hideAvatarBg: false,
    textColor: "#eceef5",
    dialogueColor: "#c4b5fd",
    dialogueStyle: "normal",
    italicColor: "#aeb6cf",
    nameColor: "#ffffff",
    cornerUniform: true,
    cornerRadius: 14,
    cornerTL: 14,
    cornerTR: 14,
    cornerBR: 14,
    cornerBL: 14,
    paddingSize: "normal",
    frameStyle: "ribbon_accent",
    frameColor: "#8b7cf8",
    frameAccentColor: "#a78bfa",
    borderWidth: 1,
    shadowIntensity: "soft",
    decoIcon: "none",
    decoPlacement: "top_right",
    decoColor: "#a78bfa",
    decoSize: 22,
    decoOpacity: 65,
    avatarPosition: "default",
    avatarShape: "default",
    avatarRing: "none",
  };
}

export function createDefaultMessageStyleConfig(): PersonaMessageStyleConfig {
  return {
    enabled: false,
    styleMode: "custom_css",
    css: "",
    forceImportant: true,
    signatureHtml: "",
    signaturePosition: "message_footer",
    boxBuilder: createDefaultBoxBuilderConfig(),
  };
}

export function createEmptyPersonaData(): PersonaStudioData {
  return {
    gallery: [],
    altAvatars: [],
    defaultAltAvatarId: null,
    expressions: [],
    expressionConfig: createDefaultExpressionConfig(),
    addonFolders: [],
    addonFolderAssignments: {},
    regexRules: [],
    messageStyle: createDefaultMessageStyleConfig(),
  };
}

export function createEmptyChatState(): ChatPersonaVisualState {
  return {
    activeAltAvatarByPersona: {},
    queuedNextExpressionByPersona: {},
    activeExpressionByPersona: {},
    messageVisuals: {},
  };
}

export function createDefaultUserStore(): PersonaStudioUserStore {
  return {
    version: 1,
    globalStyleKillSwitch: false,
    personas: {},
    chats: {},
  };
}

export function normalizeUserStore(raw: unknown): PersonaStudioUserStore {
  const base = createDefaultUserStore();
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Partial<PersonaStudioUserStore>;
  base.globalStyleKillSwitch = Boolean(obj.globalStyleKillSwitch);

  if (obj.personas && typeof obj.personas === "object") {
    for (const [personaId, entry] of Object.entries(obj.personas)) {
      if (!entry || typeof entry !== "object") continue;
      const e = entry as Partial<PersonaStudioData>;
      const empty = createEmptyPersonaData();
      base.personas[personaId] = {
        gallery: Array.isArray(e.gallery) ? e.gallery : [],
        altAvatars: Array.isArray(e.altAvatars) ? e.altAvatars : [],
        defaultAltAvatarId: typeof e.defaultAltAvatarId === "string" ? e.defaultAltAvatarId : null,
        expressions: Array.isArray(e.expressions) ? e.expressions : [],
        expressionConfig: {
          ...empty.expressionConfig,
          ...(e.expressionConfig && typeof e.expressionConfig === "object" ? e.expressionConfig : {}),
          portraitPosition: {
            x: Number(e.expressionConfig?.portraitPosition?.x ?? empty.expressionConfig.portraitPosition.x),
            y: Number(e.expressionConfig?.portraitPosition?.y ?? empty.expressionConfig.portraitPosition.y),
          },
          portraitSize: {
            width: Number(e.expressionConfig?.portraitSize?.width) || empty.expressionConfig.portraitSize.width,
            height: Number(e.expressionConfig?.portraitSize?.height) || empty.expressionConfig.portraitSize.height,
          },
        },
        addonFolders: Array.isArray(e.addonFolders) ? e.addonFolders : [],
        addonFolderAssignments:
          e.addonFolderAssignments && typeof e.addonFolderAssignments === "object"
            ? { ...e.addonFolderAssignments }
            : {},
        regexRules: Array.isArray(e.regexRules) ? e.regexRules : [],
        messageStyle: {
          ...empty.messageStyle,
          ...(e.messageStyle && typeof e.messageStyle === "object" ? e.messageStyle : {}),
          styleMode:
            e.messageStyle?.styleMode === "box_studio" ? "box_studio" : empty.messageStyle.styleMode,
          boxBuilder: {
            ...empty.messageStyle.boxBuilder,
            ...(e.messageStyle?.boxBuilder && typeof e.messageStyle.boxBuilder === "object"
              ? e.messageStyle.boxBuilder
              : {}),
          },
        },
      };
    }
  }

  if (obj.chats && typeof obj.chats === "object") {
    for (const [chatId, entry] of Object.entries(obj.chats)) {
      if (!entry || typeof entry !== "object") continue;
      const c = entry as Partial<ChatPersonaVisualState>;
      base.chats[chatId] = {
        activeAltAvatarByPersona:
          c.activeAltAvatarByPersona && typeof c.activeAltAvatarByPersona === "object"
            ? { ...c.activeAltAvatarByPersona }
            : {},
        queuedNextExpressionByPersona:
          c.queuedNextExpressionByPersona && typeof c.queuedNextExpressionByPersona === "object"
            ? { ...c.queuedNextExpressionByPersona }
            : {},
        activeExpressionByPersona:
          c.activeExpressionByPersona && typeof c.activeExpressionByPersona === "object"
            ? { ...c.activeExpressionByPersona }
            : {},
        messageVisuals:
          c.messageVisuals && typeof c.messageVisuals === "object"
            ? { ...c.messageVisuals }
            : {},
      };
    }
  }

  return base;
}

export function getOrCreatePersonaData(
  store: PersonaStudioUserStore,
  personaId: string,
): PersonaStudioData {
  if (!store.personas[personaId]) {
    store.personas[personaId] = createEmptyPersonaData();
  }
  return store.personas[personaId];
}

export function getOrCreateChatState(
  store: PersonaStudioUserStore,
  chatId: string,
): ChatPersonaVisualState {
  if (!store.chats[chatId]) {
    store.chats[chatId] = createEmptyChatState();
  }
  return store.chats[chatId];
}

export function resolveEffectiveAltAvatar(
  store: PersonaStudioUserStore,
  personaId: string,
  chatId: string | null,
): PersonaAltAvatar | null {
  const data = store.personas[personaId];
  if (!data) return null;
  const chatState = chatId ? store.chats[chatId] : undefined;
  let targetId: string | null = data.defaultAltAvatarId;
  if (chatState && Object.prototype.hasOwnProperty.call(chatState.activeAltAvatarByPersona, personaId)) {
    targetId = chatState.activeAltAvatarByPersona[personaId];
  }
  if (!targetId) return null;
  return data.altAvatars.find((a) => a.id === targetId) ?? null;
}

export function resolveEffectiveExpression(
  store: PersonaStudioUserStore,
  personaId: string,
  chatId: string | null,
): PersonaExpressionItem | null {
  const data = store.personas[personaId];
  if (!data || data.expressions.length === 0) return null;
  const chatState = chatId ? store.chats[chatId] : undefined;
  const activeLabel = chatState?.activeExpressionByPersona[personaId] ?? data.expressionConfig.fallbackLabel;
  if (!activeLabel) return null;
  const lower = activeLabel.toLowerCase();
  return data.expressions.find((e) => e.label.toLowerCase() === lower) ?? null;
}

export function imageUrlFromId(imageId: string): string {
  return `/api/v1/images/${encodeURIComponent(imageId)}`;
}
