import type {
  ConnectionProfileDTO,
  GlobalAddonDTO,
  MessageContentProcessorCtxDTO,
  MessageContentProcessorResultDTO,
  PersonaDTO,
  SpindleAPI,
  ToolInvocationPayloadDTO,
} from "lumiverse-spindle-types";
import {
  applyCouncilExpressionInvocation,
  detectPersonaExpressionViaSidecar,
  registerCouncilExpressionTool,
  renameExpression,
  unregisterCouncilExpressionTool,
} from "./backend/expressions-engine";
import {
  createRuleFromLibraryScript,
  listLibraryRegexes,
  syncPersonaRegexesForChat,
} from "./backend/regex-sync";
import { PerUserStoreManager } from "./backend/store";
import { receiveImagePart } from "./backend/image-transfer";
import {
  buildPersonaExportPayload,
  exportPersonaToCharacterLibrary,
  importPersonaFromCharacterLibrary,
  importPersonaJsonText,
  listCharactersForImport,
  receiveJsonImportPart,
} from "./backend/persona-portability";
import { sanitizeUserCss } from "./shared/css-scoper";
import { inferLabelFromFilename, normalizeExpressionLabel } from "./shared/expression-matcher";
import {
  COUNCIL_EXPRESSION_TOOL_NAME,
  GLOBAL_ADDONS_BUCKET_ID,
  JSON_TRANSFER_PART_CHARS,
  getOrCreateChatState,
  getOrCreatePersonaData,
  isFrontendMessage,
  makeAddonAssignmentKey,
  resolveEffectiveAltAvatar,
  resolveEffectiveExpression,
  type BackendToFrontendMessage,
  type ConnectionSummary,
  type FrontendToBackendMessage,
  type GlobalAddonSummary,
  type MessageVisualStamp,
  type PersonaAttachedGlobalAddonSummary,
  type PersonaLocalAddonSummary,
  type PersonaRegexRule,
  type PersonaStudioSnapshot,
  type PersonaStudioUserStore,
  type PersonaSummary,
} from "./shared/types";

import { sanitizeBoxBuilderConfig } from "./shared/box-studio";
import { syncLumiAgentPhonelineRegistration } from "./backend/lumiagent-phoneline";

declare const spindle: SpindleAPI;

const storeManager = new PerUserStoreManager(spindle);
const lastSyncedCountByUser = new Map<string, number>();

interface PendingMessageVisual {
  stamp: MessageVisualStamp;
  wasManuallyQueued: boolean;
  createdAt: number;
}
const pendingVisualByUserChat = new Map<string, PendingMessageVisual>();

let councilToolRegistered = false;
let messageProcessorRegistered = false;

// ---------------------------------------------------------------------------
// Free-tier Push Macros
// ---------------------------------------------------------------------------

function registerPushMacros(): void {
  spindle.registerMacro({
    name: "persona_expression",
    category: "persona",
    description: "Currently active expression label for the user's persona in the active chat.",
    handler: "persona_expression",
  });
  spindle.registerMacro({
    name: "persona_avatar_label",
    category: "persona",
    description: "Currently active alternate avatar label for the user's persona in the active chat.",
    handler: "persona_avatar_label",
  });
  spindle.updateMacroValue("persona_expression", "");
  spindle.updateMacroValue("persona_avatar_label", "");
}

function pushMacroValues(
  store: PersonaStudioUserStore,
  personaId: string | null,
  chatId: string | null,
): void {
  if (!personaId) {
    spindle.updateMacroValue("persona_expression", "");
    spindle.updateMacroValue("persona_avatar_label", "");
    return;
  }
  const activeExpr = resolveEffectiveExpression(store, personaId, chatId);
  const activeAlt = resolveEffectiveAltAvatar(store, personaId, chatId);
  spindle.updateMacroValue("persona_expression", activeExpr?.label ?? "");
  spindle.updateMacroValue("persona_avatar_label", activeAlt?.label ?? "");
}

// ---------------------------------------------------------------------------
// Persona / Host Helpers
// ---------------------------------------------------------------------------

function extractLocalAddons(persona: PersonaDTO): PersonaLocalAddonSummary[] {
  const raw = persona.metadata?.addons;
  if (!Array.isArray(raw)) return [];
  const items: PersonaLocalAddonSummary[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== "string" || !rec.id) continue;
    items.push({
      id: rec.id,
      label: typeof rec.label === "string" && rec.label.trim() ? rec.label : rec.id,
      enabled: rec.enabled !== false,
      sortOrder: typeof rec.sort_order === "number" ? rec.sort_order : items.length,
      avatarImageId: typeof rec.avatar_image_id === "string" ? rec.avatar_image_id : null,
    });
  }
  return items.sort((a, b) => a.sortOrder - b.sortOrder);
}

function extractAttachedGlobalAddons(persona: PersonaDTO): PersonaAttachedGlobalAddonSummary[] {
  const raw = persona.metadata?.attached_global_addons;
  if (!Array.isArray(raw)) return [];
  const items: PersonaAttachedGlobalAddonSummary[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== "string" || !rec.id) continue;
    items.push({
      id: rec.id,
      enabled: rec.enabled !== false,
    });
  }
  return items;
}

function mapPersonaSummary(p: PersonaDTO): PersonaSummary {
  return {
    id: p.id,
    name: p.name,
    title: p.title || "",
    imageId: p.image_id ?? null,
    isDefault: Boolean(p.is_default),
    localAddons: extractLocalAddons(p),
    attachedGlobalAddons: extractAttachedGlobalAddons(p),
  };
}

function mapGlobalAddonSummary(a: GlobalAddonDTO): GlobalAddonSummary {
  return {
    id: a.id,
    label: a.label || a.id,
    sortOrder: typeof a.sort_order === "number" ? a.sort_order : 0,
  };
}

function mapConnectionSummary(c: ConnectionProfileDTO): ConnectionSummary {
  return {
    id: c.id,
    name: c.name,
    provider: c.provider,
    model: c.model,
  };
}

async function resolveActivePersona(
  userId: string,
  cachedPersonas?: PersonaDTO[],
): Promise<PersonaDTO | null> {
  if (!spindle.permissions.has("personas")) return null;
  try {
    const active = await spindle.personas.getActive(userId);
    if (active) {
      storeManager.setActivePersonaId(userId, active.id);
      return active;
    }
    const def = await spindle.personas.getDefault(userId);
    if (def) {
      storeManager.setActivePersonaId(userId, def.id);
      return def;
    }
    const list = cachedPersonas ?? (await spindle.personas.list({ limit: 100, userId })).data;
    if (list.length > 0) {
      storeManager.setActivePersonaId(userId, list[0].id);
      return list[0];
    }
  } catch {
    // Gracefully degrade when persona API is unavailable
  }
  storeManager.setActivePersonaId(userId, null);
  return null;
}

async function resolveActiveChatId(
  userId: string,
  explicitChatId?: string | null,
): Promise<string | null> {
  if (explicitChatId !== undefined) {
    storeManager.setActiveChatId(userId, explicitChatId);
    return explicitChatId;
  }
  const tracked = storeManager.getActiveChatId(userId);
  if (tracked) return tracked;
  if (spindle.permissions.has("chats")) {
    try {
      const activeChat = await spindle.chats.getActive(userId);
      if (activeChat?.id) {
        storeManager.setActiveChatId(userId, activeChat.id);
        return activeChat.id;
      }
    } catch {
      // Ignore if no active chat
    }
  }
  return null;
}

async function syncRegexesForUser(
  userId: string,
  store: PersonaStudioUserStore,
  chatId: string | null,
  activePersona: PersonaDTO | null,
): Promise<number> {
  const res = await syncPersonaRegexesForChat(spindle, {
    userId,
    chatId,
    activePersonaId: activePersona?.id ?? storeManager.getActivePersonaId(userId),
    activePersonaName: activePersona?.name ?? null,
    store,
  });
  if (!res.skipped) {
    lastSyncedCountByUser.set(userId, res.syncedCount);
    return res.syncedCount;
  }
  return lastSyncedCountByUser.get(userId) ?? 0;
}

async function buildSnapshot(
  userId: string,
  opts?: { explicitChatId?: string | null; syncRegex?: boolean },
): Promise<PersonaStudioSnapshot> {
  const store = await storeManager.read(userId);
  const grantedPermissions = await spindle.permissions.getGranted();
  const activeChatId = await resolveActiveChatId(userId, opts?.explicitChatId);

  let rawPersonas: PersonaDTO[] = [];
  let personas: PersonaSummary[] = [];
  let globalAddons: GlobalAddonSummary[] = [];
  let activePersona: PersonaDTO | null = null;

  if (spindle.permissions.has("personas")) {
    try {
      const pRes = await spindle.personas.list({ limit: 200, userId });
      rawPersonas = pRes.data;
      personas = rawPersonas.map(mapPersonaSummary);
      activePersona = await resolveActivePersona(userId, rawPersonas);
    } catch {
      // ignore transient error
    }
    try {
      const gRes = await spindle.global_addons.list({ limit: 200, userId });
      globalAddons = gRes.data.map(mapGlobalAddonSummary);
    } catch {
      // ignore transient error
    }
  }

  let connections: ConnectionSummary[] = [];
  if (spindle.permissions.has("generation")) {
    try {
      const cList = await spindle.connections.list(userId);
      connections = cList.map(mapConnectionSummary);
    } catch {
      // ignore transient error
    }
  }

  const activePersonaId = activePersona?.id ?? storeManager.getActivePersonaId(userId);
  let syncedRegexCount = lastSyncedCountByUser.get(userId) ?? 0;
  if (opts?.syncRegex) {
    syncedRegexCount = await syncRegexesForUser(userId, store, activeChatId, activePersona);
  }

  const libraryRegexes = await listLibraryRegexes(spindle, userId);
  if (!opts?.syncRegex && activeChatId) {
    syncedRegexCount = libraryRegexes.filter(
      (r) => r.managedByPersonaStudio && r.scope === "chat",
    ).length;
    lastSyncedCountByUser.set(userId, syncedRegexCount);
  }

  pushMacroValues(store, activePersonaId, activeChatId);

  return {
    activeChatId,
    activePersonaId,
    grantedPermissions,
    personas,
    globalAddons,
    connections,
    libraryRegexes,
    store,
    syncedRegexCount,
  };
}

function sendToUser(
  userId: string,
  payload: BackendToFrontendMessage,
  frontendSessionId?: string,
): void {
  if (!userId) return;
  if (frontendSessionId) {
    spindle.sendToFrontend(payload, userId, { frontendSessionId });
  } else {
    spindle.sendToFrontend(payload, userId);
  }
}

async function pushSnapshotToUser(
  userId: string,
  opts?: {
    styleSaveId?: string;
    regexSavedFor?: string;
    frontendSessionId?: string;
    explicitChatId?: string | null;
    syncRegex?: boolean;
    notice?: string;
  },
): Promise<PersonaStudioSnapshot> {
  const snapshot = await buildSnapshot(userId, {
    explicitChatId: opts?.explicitChatId,
    syncRegex: opts?.syncRegex,
  });
  sendToUser(
    userId,
    {
      type: "ps:snapshot",
      snapshot,
      ...(opts?.styleSaveId ? { styleSaveId: opts.styleSaveId } : {}),
      ...(opts?.regexSavedFor ? { regexSavedFor: opts.regexSavedFor } : {}),
      ...(opts?.notice ? { notice: opts.notice } : {}),
    },
    opts?.frontendSessionId,
  );
  return snapshot;
}

async function autoGroupBucketAddons(
  userId: string,
  bucketId: string,
): Promise<{ createdFolders: number; assignedCount: number }> {
  if (!spindle.permissions.has("personas")) {
    throw new Error('Grant the "personas" permission to auto-group add-ons.');
  }
  const FOLDER_PALETTE = [
    "#8b7cf8",
    "#ec6fa6",
    "#4ecdc4",
    "#f59e0b",
    "#60a5fa",
    "#a78bfa",
    "#34d399",
    "#f97316",
  ];
  const extractPrefix = (label: string): string | null => {
    const trimmed = label.trim();
    const bracketMatch = trimmed.match(/^\[([^\]]{1,28})\]\s*\S/);
    if (bracketMatch) return bracketMatch[1].trim();
    const colonMatch = trimmed.match(/^([^:/|\-]{1,28}?)\s*(?::|\/|\|)\s+\S/);
    if (colonMatch) return colonMatch[1].trim();
    return null;
  };

  const itemsToGroup: Array<{ kind: "local" | "global"; id: string; label: string }> = [];
  if (bucketId === GLOBAL_ADDONS_BUCKET_ID) {
    const gRes = await spindle.global_addons.list({ limit: 200, userId });
    for (const g of gRes.data) {
      itemsToGroup.push({ kind: "global", id: g.id, label: g.label || "" });
    }
  } else {
    const persona = await spindle.personas.get(bucketId, userId);
    if (!persona) throw new Error("Persona not found.");
    for (const a of extractLocalAddons(persona)) {
      itemsToGroup.push({ kind: "local", id: a.id, label: a.label });
    }
    const gRes = await spindle.global_addons.list({ limit: 200, userId });
    const gMap = new Map(gRes.data.map((g) => [g.id, g.label]));
    for (const att of extractAttachedGlobalAddons(persona)) {
      const lbl = gMap.get(att.id);
      if (lbl) itemsToGroup.push({ kind: "global", id: att.id, label: lbl });
    }
  }

  let createdFolders = 0;
  let assignedCount = 0;
  const { store } = await storeManager.mutate(userId, (s) => {
    const data = getOrCreatePersonaData(s, bucketId);
    const byLowerName = new Map(
      data.addonFolders.map((f) => [f.name.trim().toLowerCase(), f]),
    );
    for (const item of itemsToGroup) {
      const prefix = extractPrefix(item.label);
      if (!prefix) continue;
      const key = prefix.toLowerCase();
      let folder = byLowerName.get(key);
      if (!folder) {
        folder = {
          id: `fld_${crypto.randomUUID().slice(0, 10)}`,
          name: prefix,
          color: FOLDER_PALETTE[data.addonFolders.length % FOLDER_PALETTE.length],
          collapsed: false,
          sortOrder: data.addonFolders.length,
        };
        data.addonFolders.push(folder);
        byLowerName.set(key, folder);
        createdFolders += 1;
      }
      const assignKey = makeAddonAssignmentKey(item.kind, item.id);
      if (data.addonFolderAssignments[assignKey] !== folder.id) {
        data.addonFolderAssignments[assignKey] = folder.id;
        assignedCount += 1;
      }
    }
  });
  const chatId = await resolveActiveChatId(userId);
  const activePersona = await resolveActivePersona(userId);
  pushMacroValues(store, activePersona?.id ?? null, chatId);
  await pushSnapshotToUser(userId, {
    notice:
      assignedCount > 0
        ? `Auto-grouped ${assignedCount} add-on${assignedCount === 1 ? "" : "s"} into ${createdFolders > 0 ? `${createdFolders} new ` : ""}folder(s).`
        : 'No "Prefix : Name" patterns found to auto-group.',
  });
  return { createdFolders, assignedCount };
}

const phonelineDeps = {
  storeManager,
  resolveActivePersona,
  resolveActiveChatId,
  extractLocalAddons,
  extractAttachedGlobalAddons,
  pushMacroValues,
  pushSnapshotToUser,
  autoGroupBucketAddons,
};

// ---------------------------------------------------------------------------
// Dynamic Permission Wiring (0-perm safe startup + live grant/revoke)
// ---------------------------------------------------------------------------

function syncPermissionGatedRegistrations(): void {
  // Council tool
  const hasTools = spindle.permissions.has("tools");
  if (hasTools && !councilToolRegistered) {
    councilToolRegistered = registerCouncilExpressionTool(spindle);
  } else if (!hasTools && councilToolRegistered) {
    unregisterCouncilExpressionTool(spindle);
    councilToolRegistered = false;
  }

  // Message content processor (registered once, checks permission dynamically inside)
  const hasChatMutation = spindle.permissions.has("chat_mutation");
  if (hasChatMutation && !messageProcessorRegistered) {
    spindle.registerMessageContentProcessor(handleMessageContentProcess, 50);
    messageProcessorRegistered = true;
  }

  // LumiAgent Phone Line RPC surface (0-perm safe: requires "characters")
  syncLumiAgentPhonelineRegistration(spindle, phonelineDeps);
}

async function handleMessageContentProcess(
  ctx: MessageContentProcessorCtxDTO,
): Promise<MessageContentProcessorResultDTO | void> {
  if (!spindle.permissions.has("chat_mutation")) return;
  if (ctx.origin !== "create" || !ctx.isUser) return;

  const userId = ctx.userId;
  if (!userId) return;
  storeManager.setActiveChatId(userId, ctx.chatId);

  const activePersona = await resolveActivePersona(userId);
  const personaId = activePersona?.id ?? storeManager.getActivePersonaId(userId);
  if (!personaId) return;

  const { store, result } = await storeManager.mutate(userId, (s) => {
    const pData = s.personas[personaId];
    const chatState = getOrCreateChatState(s, ctx.chatId);
    const queuedLabel = chatState.queuedNextExpressionByPersona[personaId] ?? null;

    let expressionLabel: string | null = null;
    let expressionImageId: string | null = null;
    let wasManuallyQueued = false;

    if (queuedLabel && pData) {
      const matched = pData.expressions.find(
        (e) => e.label.toLowerCase() === queuedLabel.toLowerCase(),
      );
      if (matched) {
        expressionLabel = matched.label;
        expressionImageId = matched.imageId;
        chatState.activeExpressionByPersona[personaId] = matched.label;
        wasManuallyQueued = true;
      }
      // Consume queued expression so it applies to this message only
      delete chatState.queuedNextExpressionByPersona[personaId];
    } else if (pData && pData.expressionConfig.mode === "manual") {
      // In manual mode without a queued override, keep current active expression if set
      const current = resolveEffectiveExpression(s, personaId, ctx.chatId);
      if (current) {
        expressionLabel = current.label;
        expressionImageId = current.imageId;
      }
    }

    const activeAlt = resolveEffectiveAltAvatar(s, personaId, ctx.chatId);
    const stamp: MessageVisualStamp = {
      personaId,
      expressionLabel,
      expressionImageId,
      altAvatarId: activeAlt?.id ?? null,
      altAvatarImageId: activeAlt?.imageId ?? null,
    };

    return { stamp, wasManuallyQueued };
  });

  pendingVisualByUserChat.set(`${userId}::${ctx.chatId}`, {
    stamp: result.stamp,
    wasManuallyQueued: result.wasManuallyQueued,
    createdAt: Date.now(),
  });

  pushMacroValues(store, personaId, ctx.chatId);

  return {
    extra: {
      persona_studio: result.stamp,
    },
  };
}

// ---------------------------------------------------------------------------
// Host Event Subscriptions
// ---------------------------------------------------------------------------

function bindHostEvents(): void {
  spindle.permissions.onDenied((detail) => {
    spindle.log.warn(
      `Permission denied for "${detail.permission}" during "${detail.operation}". Degrading gracefully.`,
    );
  });

  spindle.permissions.onChanged(() => {
    syncPermissionGatedRegistrations();
    for (const userId of storeManager.listTrackedUsers()) {
      void pushSnapshotToUser(userId, { syncRegex: true }).catch(() => {});
    }
  });

  spindle.on("CHAT_SWITCHED", (payload, userId) => {
    if (!userId) return;
    const p = (payload ?? {}) as { chatId?: string | null; id?: string | null };
    const chatId = p.chatId ?? p.id ?? null;
    storeManager.setActiveChatId(userId, chatId);
    void pushSnapshotToUser(userId, { explicitChatId: chatId, syncRegex: true }).catch(() => {});
  });

  spindle.on("PERSONA_CHANGED", (payload, userId) => {
    if (!userId) return;
    const p = (payload ?? {}) as { id?: string | null; personaId?: string | null; persona?: { id?: string } | null };
    const personaId = p.id ?? p.personaId ?? p.persona?.id ?? null;
    storeManager.setActivePersonaId(userId, personaId);
    void pushSnapshotToUser(userId, { syncRegex: true }).catch(() => {});
  });

  spindle.on("SETTINGS_UPDATED", (payload, userId) => {
    if (!userId) return;
    const p = (payload ?? {}) as { key?: string; value?: unknown };
    if (p.key === "activePersonaId") {
      if (typeof p.value === "string" || p.value === null) {
        storeManager.setActivePersonaId(userId, p.value);
      }
      void pushSnapshotToUser(userId, { syncRegex: true }).catch(() => {});
    }
  });

  spindle.on("MESSAGE_SENT", (payload, userId) => {
    if (!userId) return;
    void handleMessageSentEvent(payload, userId).catch((err) => {
      spindle.log.warn(`MESSAGE_SENT handler error: ${err instanceof Error ? err.message : String(err)}`);
    });
  });

  spindle.on("TOOL_INVOCATION", async (payload: ToolInvocationPayloadDTO, userId?: string) => {
    if (payload.toolName !== COUNCIL_EXPRESSION_TOOL_NAME) return "";
    const resolvedUserId = userId ?? storeManager.listTrackedUsers()[0];
    if (!resolvedUserId) {
      return JSON.stringify({ ok: false, error: "Unable to resolve user context." });
    }
    return handleCouncilToolInvocation(payload, resolvedUserId);
  });

  spindle.on("FRONTEND_SESSION_CLOSED", () => {
    // Session cleanup hook (we route by userId/frontendSessionId on demand, so no retained sockets)
  });
}

async function handleMessageSentEvent(payload: unknown, userId: string): Promise<void> {
  const p = (payload ?? {}) as {
    chatId?: string;
    message?: {
      id?: string;
      is_user?: boolean;
      role?: string;
      content?: string;
      extra?: Record<string, unknown>;
    };
  };
  const chatId = p.chatId ?? storeManager.getActiveChatId(userId);
  const message = p.message;
  if (!chatId || !message?.id) return;

  const isUserMsg = message.is_user === true || message.role === "user";
  if (!isUserMsg) return;

  storeManager.setActiveChatId(userId, chatId);
  const activePersona = await resolveActivePersona(userId);
  const personaId = activePersona?.id ?? storeManager.getActivePersonaId(userId);
  if (!personaId) return;

  const pendingKey = `${userId}::${chatId}`;
  const pending = pendingVisualByUserChat.get(pendingKey);
  pendingVisualByUserChat.delete(pendingKey);

  const extraStamp = message.extra?.persona_studio as MessageVisualStamp | undefined;
  let wasManuallyQueued = pending?.wasManuallyQueued ?? false;

  const { store } = await storeManager.mutate(userId, (s) => {
    const chatState = getOrCreateChatState(s, chatId);
    const pData = s.personas[personaId];

    let stamp: MessageVisualStamp;
    if (extraStamp && extraStamp.personaId) {
      stamp = { ...extraStamp };
    } else if (pending) {
      stamp = { ...pending.stamp };
    } else {
      // Fallback path when message content processor did not run (e.g., chat_mutation not granted)
      const queuedLabel = chatState.queuedNextExpressionByPersona[personaId] ?? null;
      let exprLabel: string | null = null;
      let exprImageId: string | null = null;
      if (queuedLabel && pData) {
        const found = pData.expressions.find(
          (e) => e.label.toLowerCase() === queuedLabel.toLowerCase(),
        );
        if (found) {
          exprLabel = found.label;
          exprImageId = found.imageId;
          chatState.activeExpressionByPersona[personaId] = found.label;
          wasManuallyQueued = true;
        }
        delete chatState.queuedNextExpressionByPersona[personaId];
      } else if (pData && pData.expressionConfig.mode === "manual") {
        const current = resolveEffectiveExpression(s, personaId, chatId);
        if (current) {
          exprLabel = current.label;
          exprImageId = current.imageId;
        }
      }
      const activeAlt = resolveEffectiveAltAvatar(s, personaId, chatId);
      stamp = {
        personaId,
        expressionLabel: exprLabel,
        expressionImageId: exprImageId,
        altAvatarId: activeAlt?.id ?? null,
        altAvatarImageId: activeAlt?.imageId ?? null,
      };
    }

    chatState.messageVisuals[message.id!] = stamp;
  });

  // Sidecar auto-detection if configured and user didn't explicitly queue an expression for this message
  const personaData = store.personas[personaId];
  if (
    !wasManuallyQueued
    && personaData
    && personaData.expressionConfig.mode === "sidecar"
    && personaData.expressions.length > 0
    && spindle.permissions.has("generation")
  ) {
    const detection = await detectPersonaExpressionViaSidecar(spindle, {
      userId,
      chatId,
      personaId,
      personaName: activePersona?.name ?? personaId,
      store,
      latestUserText: typeof message.content === "string" ? message.content : undefined,
    });
    if (detection.label) {
      await storeManager.mutate(userId, (s) => {
        const chatState = getOrCreateChatState(s, chatId);
        chatState.activeExpressionByPersona[personaId] = detection.label;
        const prev = chatState.messageVisuals[message.id!] ?? { personaId };
        chatState.messageVisuals[message.id!] = {
          ...prev,
          personaId,
          expressionLabel: detection.label,
          expressionImageId: detection.imageId,
        };
      });
    }
  }

  await pushSnapshotToUser(userId, { explicitChatId: chatId });
}

async function handleCouncilToolInvocation(
  payload: ToolInvocationPayloadDTO,
  userId: string,
): Promise<string> {
  const activeChatId = await resolveActiveChatId(userId);
  const activePersona = await resolveActivePersona(userId);
  const personaId = activePersona?.id ?? storeManager.getActivePersonaId(userId);

  let latestUserMessageId: string | null = null;
  if (activeChatId && spindle.permissions.has("chat_mutation")) {
    try {
      const msgs = await spindle.chat.getMessages(activeChatId);
      for (let i = msgs.length - 1; i >= 0; i -= 1) {
        const m = msgs[i] as unknown as { id?: string; is_user?: boolean; role?: string };
        if (m.id && (m.is_user === true || m.role === "user")) {
          latestUserMessageId = m.id;
          break;
        }
      }
    } catch {
      // ignore if unable to read messages
    }
  }

  const { store, result } = await storeManager.mutate(userId, (s) =>
    applyCouncilExpressionInvocation(payload, {
      chatId: activeChatId,
      personaId,
      store: s,
      latestUserMessageId,
    }),
  );

  if (result.applied) {
    pushMacroValues(store, personaId, activeChatId);
    await pushSnapshotToUser(userId, { explicitChatId: activeChatId });
  }
  return result.toolResponseJson;
}

// ---------------------------------------------------------------------------
// Frontend IPC Request Handlers
// ---------------------------------------------------------------------------

function makeUniqueLabel(desired: string, existingLabels: string[]): string {
  const base = normalizeExpressionLabel(desired) || "expression";
  const taken = new Set(existingLabels.map((l) => l.toLowerCase()));
  if (!taken.has(base)) return base;
  let suffix = 2;
  while (taken.has(`${base}_${suffix}`)) {
    suffix += 1;
  }
  return `${base}_${suffix}`;
}

type UploadMessage = Extract<FrontendToBackendMessage, { type: "ps:gallery:upload" | "ps:expr:upload_batch" }>;

async function saveImages(userId: string, msg: UploadMessage) {
  if (!spindle.permissions.has("images")) throw new Error('Grant the "images" permission to upload images.');
  for (const item of msg.items) {
    const gallery = msg.type === "ps:gallery:upload";
    const image = await spindle.images.uploadFromDataUrl(item.dataUrl, {
      originalFilename: item.filename || (gallery ? "gallery.png" : "expression.png"), userId,
    });
    await storeManager.mutate(userId, store => {
      const data = getOrCreatePersonaData(store, msg.personaId);
      if (gallery) {
        const meta = item as Extract<UploadMessage, { type: "ps:gallery:upload" }>["items"][number];
        data.gallery.unshift({
          id: `gal_${crypto.randomUUID().slice(0, 10)}`, imageId: image.id,
          title: meta.title?.trim() || item.filename.replace(/\.[^.]+$/, "") || "Untitled",
          caption: meta.caption?.trim() ?? "",
          tags: (meta.tags ?? []).map(t => t.trim()).filter(Boolean),
          favorite: false, createdAt: Date.now(),
        });
      } else {
        const label = ("label" in item && item.label?.trim()) || inferLabelFromFilename(item.filename);
        data.expressions.push({
          id: `exp_${crypto.randomUUID().slice(0, 10)}`, imageId: image.id,
          label: makeUniqueLabel(label, data.expressions.map(e => e.label)), createdAt: Date.now(),
        });
      }
    });
  }
}

async function handleFrontendMessage(
  msg: FrontendToBackendMessage,
  userId: string,
  frontendSessionId?: string,
): Promise<void> {
  try {
    switch (msg.type) {
      case "ps:init":
      case "ps:refresh": {
        await pushSnapshotToUser(userId, {
          frontendSessionId,
          explicitChatId: msg.activeChatId,
          syncRegex: msg.type === "ps:init",
        });
        return;
      }

      // -------------------- 0. EXPORT / IMPORT & CHARACTER CARDS --------------------
      case "ps:export:persona": {
        const store = await storeManager.read(userId);
        const result = await buildPersonaExportPayload(
          spindle,
          userId,
          store,
          msg.personaId,
          msg.options,
        );
        const exportId = `exp_${crypto.randomUUID().slice(0, 12)}`;
        const totalParts = Math.max(1, Math.ceil(result.json.length / JSON_TRANSFER_PART_CHARS));
        const byteLength = new TextEncoder().encode(result.json).byteLength;
        sendToUser(
          userId,
          {
            type: "ps:export:start",
            exportId,
            filename: result.filename,
            mimeType: result.mimeType,
            totalParts,
            byteLength,
            summary: result.summary,
          },
          frontendSessionId,
        );
        for (let i = 0; i < totalParts; i += 1) {
          const start = i * JSON_TRANSFER_PART_CHARS;
          const chunk = result.json.slice(start, start + JSON_TRANSFER_PART_CHARS);
          sendToUser(
            userId,
            {
              type: "ps:export:part",
              exportId,
              index: i,
              last: i === totalParts - 1,
              data: chunk,
            },
            frontendSessionId,
          );
        }
        return;
      }

      case "ps:export:to_character": {
        const store = await storeManager.read(userId);
        const result = await exportPersonaToCharacterLibrary(
          spindle,
          userId,
          store,
          msg.personaId,
          {
            includeAddonsInDescription: msg.includeAddonsInDescription,
            includeAvatar: msg.includeAvatar,
          },
        );
        sendToUser(
          userId,
          { type: "ps:toast", level: "success", message: result.summary },
          frontendSessionId,
        );
        await pushSnapshotToUser(userId, { notice: result.summary });
        return;
      }

      case "ps:import:part": {
        let error: string | undefined;
        let createdPersonaId: string | undefined;
        let summary: string | undefined;
        try {
          const fullJson = receiveJsonImportPart(userId, frontendSessionId, msg);
          if (fullJson !== null) {
            const res = await importPersonaJsonText(spindle, storeManager, userId, fullJson, {
              cardFieldMode: msg.cardFieldMode,
              importImages: msg.importImages,
              importStudioData: msg.importStudioData,
              switchToImported: msg.switchToImported,
            });
            createdPersonaId = res.createdPersonaIds[res.createdPersonaIds.length - 1];
            summary = res.summary;
          }
        } catch (err) {
          error = err instanceof Error ? err.message : String(err);
        }
        sendToUser(
          userId,
          {
            type: "ps:import:ack",
            transferId: msg.transferId,
            index: msg.index,
            ...(error ? { error } : {}),
            ...(createdPersonaId ? { createdPersonaId } : {}),
            ...(summary ? { summary } : {}),
          },
          frontendSessionId,
        );
        if (!error && summary) {
          await pushSnapshotToUser(userId, { syncRegex: true, notice: summary });
        }
        return;
      }

      case "ps:import:list_characters": {
        const characters = await listCharactersForImport(spindle, userId);
        sendToUser(userId, { type: "ps:characters", characters }, frontendSessionId);
        return;
      }

      case "ps:import:from_character": {
        const res = await importPersonaFromCharacterLibrary(
          spindle,
          storeManager,
          userId,
          msg.characterId,
          {
            cardFieldMode: msg.cardFieldMode,
            importAvatar: msg.importAvatar,
            switchToImported: msg.switchToImported,
          },
        );
        await pushSnapshotToUser(userId, { syncRegex: true, notice: res.summary });
        return;
      }

      // -------------------- 1. PERSONA IMAGE GALLERY --------------------
      case "ps:upload:part": {
        let error: string | undefined;
        try {
          if (!spindle.permissions.has("images")) throw new Error("Images permission required.");
          const dataUrl = receiveImagePart(userId, frontendSessionId, msg);
          if (dataUrl !== null) {
            await saveImages(userId, {
              type: msg.destination === "gallery" ? "ps:gallery:upload" : "ps:expr:upload_batch",
              personaId: msg.personaId,
              items: [{ filename: msg.filename, dataUrl }],
            });
          }
        } catch (err) {
          error = err instanceof Error ? err.message : String(err);
        }
        sendToUser(userId, {
          type: "ps:upload:ack", transferId: msg.transferId, index: msg.index, ...(error ? { error } : {}),
        }, frontendSessionId);
        return;
      }

      case "ps:gallery:upload":
      case "ps:expr:upload_batch": {
        await saveImages(userId, msg);
        await pushSnapshotToUser(userId, { notice: `Uploaded ${msg.items.length} image(s).` });
        return;
      }

      case "ps:gallery:update_item": {
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const item = data.gallery.find((g) => g.id === msg.itemId);
          if (!item) throw new Error("Gallery item not found.");
          if (typeof msg.patch.title === "string") item.title = msg.patch.title.trim() || item.title;
          if (typeof msg.patch.caption === "string") item.caption = msg.patch.caption.trim();
          if (Array.isArray(msg.patch.tags)) {
            item.tags = msg.patch.tags.map((t) => t.trim()).filter(Boolean);
          }
          if (typeof msg.patch.favorite === "boolean") item.favorite = msg.patch.favorite;
        });
        await pushSnapshotToUser(userId);
        return;
      }

      case "ps:gallery:delete_item": {
        let removedImageId: string | null = null;
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const idx = data.gallery.findIndex((g) => g.id === msg.itemId);
          if (idx === -1) return;
          removedImageId = data.gallery[idx].imageId;
          data.gallery.splice(idx, 1);
        });
        if (msg.deleteImageAsset && removedImageId && spindle.permissions.has("images")) {
          await spindle.images.delete(removedImageId, userId).catch(() => {});
        }
        await pushSnapshotToUser(userId, { notice: "Removed image from persona gallery." });
        return;
      }

      case "ps:gallery:promote_to_avatar": {
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const item = data.gallery.find((g) => g.id === msg.itemId);
          if (!item) throw new Error("Gallery item not found.");
          let avatar = data.altAvatars.find((a) => a.imageId === item.imageId);
          if (!avatar) {
            avatar = {
              id: `alt_${crypto.randomUUID().slice(0, 10)}`,
              imageId: item.imageId,
              label: (msg.label ?? "").trim() || item.title || "Alternate Avatar",
              createdAt: Date.now(),
            };
            data.altAvatars.push(avatar);
          }
          if (msg.setAsPersonaDefault) {
            data.defaultAltAvatarId = avatar.id;
          }
          if (msg.activateInChatId) {
            const chatState = getOrCreateChatState(s, msg.activateInChatId);
            chatState.activeAltAvatarByPersona[msg.personaId] = avatar.id;
          }
        });
        await pushSnapshotToUser(userId, { notice: "Promoted gallery image to alternate avatar." });
        return;
      }

      case "ps:gallery:promote_to_expression": {
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const item = data.gallery.find((g) => g.id === msg.itemId);
          if (!item) throw new Error("Gallery item not found.");
          const normalized = normalizeExpressionLabel(msg.label || item.title);
          if (!normalized) throw new Error("Expression label cannot be empty.");
          const existing = data.expressions.find(
            (e) => e.label.toLowerCase() === normalized.toLowerCase(),
          );
          if (existing) {
            existing.imageId = item.imageId;
          } else {
            data.expressions.push({
              id: `exp_${crypto.randomUUID().slice(0, 10)}`,
              label: normalized,
              imageId: item.imageId,
              createdAt: Date.now(),
            });
          }
        });
        await pushSnapshotToUser(userId, { notice: `Mapped gallery image to expression "${msg.label}".` });
        return;
      }

      // -------------------- 2. ALTERNATE AVATARS --------------------
      case "ps:avatar:upload": {
        if (!spindle.permissions.has("images")) {
          throw new Error('Grant the "images" permission to upload alternate avatars.');
        }
        const img = await spindle.images.uploadFromDataUrl(msg.dataUrl, {
          originalFilename: msg.filename || "avatar.png",
          userId,
        });
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const avatar = {
            id: `alt_${crypto.randomUUID().slice(0, 10)}`,
            imageId: img.id,
            label: (msg.label ?? "").trim() || msg.filename.replace(/\.[^.]+$/, "") || "Alt Avatar",
            createdAt: Date.now(),
          };
          data.altAvatars.push(avatar);
          if (msg.setAsPersonaDefault) {
            data.defaultAltAvatarId = avatar.id;
          }
          if (msg.activateInChatId) {
            const chatState = getOrCreateChatState(s, msg.activateInChatId);
            chatState.activeAltAvatarByPersona[msg.personaId] = avatar.id;
          }
        });
        await pushSnapshotToUser(userId, { notice: "Uploaded alternate avatar." });
        return;
      }

      case "ps:avatar:rename": {
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const avatar = data.altAvatars.find((a) => a.id === msg.avatarId);
          if (!avatar) throw new Error("Alternate avatar not found.");
          avatar.label = msg.label.trim() || avatar.label;
        });
        await pushSnapshotToUser(userId);
        return;
      }

      case "ps:avatar:delete": {
        let removedImageId: string | null = null;
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const idx = data.altAvatars.findIndex((a) => a.id === msg.avatarId);
          if (idx === -1) return;
          removedImageId = data.altAvatars[idx].imageId;
          data.altAvatars.splice(idx, 1);
          if (data.defaultAltAvatarId === msg.avatarId) {
            data.defaultAltAvatarId = null;
          }
          for (const chatState of Object.values(s.chats)) {
            if (chatState.activeAltAvatarByPersona[msg.personaId] === msg.avatarId) {
              delete chatState.activeAltAvatarByPersona[msg.personaId];
            }
          }
        });
        if (msg.deleteImageAsset && removedImageId && spindle.permissions.has("images")) {
          await spindle.images.delete(removedImageId, userId).catch(() => {});
        }
        await pushSnapshotToUser(userId, { notice: "Deleted alternate avatar." });
        return;
      }

      case "ps:avatar:set_default": {
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          data.defaultAltAvatarId = msg.avatarId;
        });
        await pushSnapshotToUser(userId, {
          notice: msg.avatarId ? "Updated default persona avatar." : "Reset persona default to base avatar.",
        });
        return;
      }

      case "ps:avatar:set_chat_active": {
        await storeManager.mutate(userId, (s) => {
          const chatState = getOrCreateChatState(s, msg.chatId);
          if (msg.avatarId === "inherit") {
            delete chatState.activeAltAvatarByPersona[msg.personaId];
          } else {
            chatState.activeAltAvatarByPersona[msg.personaId] = msg.avatarId;
          }
        });
        await pushSnapshotToUser(userId, {
          explicitChatId: msg.chatId,
          notice: "Updated chat persona avatar.",
        });
        return;
      }

      // -------------------- 3. PERSONA EXPRESSIONS --------------------
      case "ps:expr:rename": {
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const expr = data.expressions.find((e) => e.id === msg.expressionId);
          if (!expr) throw new Error("Expression not found.");
          const error = renameExpression(s, msg.personaId, expr, msg.label);
          if (error) throw new Error(error);
        });
        await pushSnapshotToUser(userId);
        return;
      }

      case "ps:expr:delete": {
        let removedImageId: string | null = null;
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const idx = data.expressions.findIndex((e) => e.id === msg.expressionId);
          if (idx === -1) return;
          const removed = data.expressions[idx];
          removedImageId = removed.imageId;
          data.expressions.splice(idx, 1);
          if (data.expressionConfig.fallbackLabel === removed.label) {
            data.expressionConfig.fallbackLabel = null;
          }
          for (const chatState of Object.values(s.chats)) {
            if (chatState.activeExpressionByPersona[msg.personaId] === removed.label) {
              delete chatState.activeExpressionByPersona[msg.personaId];
            }
            if (chatState.queuedNextExpressionByPersona[msg.personaId] === removed.label) {
              delete chatState.queuedNextExpressionByPersona[msg.personaId];
            }
          }
        });
        if (msg.deleteImageAsset && removedImageId && spindle.permissions.has("images")) {
          await spindle.images.delete(removedImageId, userId).catch(() => {});
        }
        await pushSnapshotToUser(userId, { notice: "Deleted expression sprite." });
        return;
      }

      case "ps:expr:update_config": {
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          data.expressionConfig = {
            ...data.expressionConfig,
            ...msg.patch,
            portraitPosition: {
              ...data.expressionConfig.portraitPosition,
              ...(msg.patch.portraitPosition ?? {}),
            },
          };
        });
        await pushSnapshotToUser(userId);
        return;
      }

      case "ps:expr:queue_next": {
        await storeManager.mutate(userId, (s) => {
          const chatState = getOrCreateChatState(s, msg.chatId);
          if (msg.label) {
            chatState.queuedNextExpressionByPersona[msg.personaId] = msg.label;
          } else {
            delete chatState.queuedNextExpressionByPersona[msg.personaId];
          }
        });
        await pushSnapshotToUser(userId, {
          explicitChatId: msg.chatId,
          notice: msg.label
            ? `Next user message will use expression "${msg.label}".`
            : "Cleared queued expression.",
        });
        return;
      }

      case "ps:expr:set_active": {
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const chatState = getOrCreateChatState(s, msg.chatId);
          if (msg.label) {
            const found = data.expressions.find(
              (e) => e.label.toLowerCase() === msg.label!.toLowerCase(),
            );
            chatState.activeExpressionByPersona[msg.personaId] = found?.label ?? msg.label;
            if (msg.messageId && found) {
              const prev = chatState.messageVisuals[msg.messageId] ?? { personaId: msg.personaId };
              chatState.messageVisuals[msg.messageId] = {
                ...prev,
                personaId: msg.personaId,
                expressionLabel: found.label,
                expressionImageId: found.imageId,
              };
            }
          } else {
            delete chatState.activeExpressionByPersona[msg.personaId];
          }
        });
        await pushSnapshotToUser(userId, { explicitChatId: msg.chatId });
        return;
      }

      case "ps:expr:detect_now": {
        const store = await storeManager.read(userId);
        const persona = spindle.permissions.has("personas")
          ? await spindle.personas.get(msg.personaId, userId)
          : null;
        const detection = await detectPersonaExpressionViaSidecar(spindle, {
          userId,
          chatId: msg.chatId,
          personaId: msg.personaId,
          personaName: persona?.name ?? msg.personaId,
          store,
        });
        if (!detection.label) {
          throw new Error(detection.reason || "Sidecar could not determine an expression.");
        }
        await storeManager.mutate(userId, (s) => {
          const chatState = getOrCreateChatState(s, msg.chatId);
          chatState.activeExpressionByPersona[msg.personaId] = detection.label;
          if (msg.messageId) {
            const prev = chatState.messageVisuals[msg.messageId] ?? { personaId: msg.personaId };
            chatState.messageVisuals[msg.messageId] = {
              ...prev,
              personaId: msg.personaId,
              expressionLabel: detection.label,
              expressionImageId: detection.imageId,
            };
          }
        });
        await pushSnapshotToUser(userId, {
          explicitChatId: msg.chatId,
          notice: `Sidecar detected expression: ${detection.label}`,
        });
        return;
      }

      case "ps:expr:list_models": {
        if (!spindle.permissions.has("generation")) {
          throw new Error('Grant the "generation" permission to list connection models.');
        }
        const getModels = spindle.connections.getModels;
        const rawModels = getModels ? await getModels(msg.connectionId, userId) : [];
        const models = rawModels.map((m) => ({
          id: m.id,
          label: m.label || m.id,
        }));
        sendToUser(
          userId,
          { type: "ps:models", connectionId: msg.connectionId, models },
          frontendSessionId,
        );
        return;
      }

      // -------------------- 4. ADD-ON FOLDERS --------------------
      case "ps:folders:create": {
        const name = msg.name.trim();
        if (!name) throw new Error("Folder name cannot be empty.");
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          data.addonFolders.push({
            id: `fld_${crypto.randomUUID().slice(0, 10)}`,
            name,
            color: (msg.color ?? "").trim() || "#7c6ef6",
            collapsed: false,
            sortOrder: data.addonFolders.length,
          });
        });
        await pushSnapshotToUser(userId, { notice: `Created folder "${name}".` });
        return;
      }

      case "ps:folders:update": {
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const folder = data.addonFolders.find((f) => f.id === msg.folderId);
          if (!folder) throw new Error("Folder not found.");
          if (typeof msg.patch.name === "string" && msg.patch.name.trim()) {
            folder.name = msg.patch.name.trim();
          }
          if (typeof msg.patch.color === "string" && msg.patch.color.trim()) {
            folder.color = msg.patch.color.trim();
          }
          if (typeof msg.patch.collapsed === "boolean") {
            folder.collapsed = msg.patch.collapsed;
          }
          if (typeof msg.patch.sortOrder === "number") {
            folder.sortOrder = msg.patch.sortOrder;
          }
        });
        await pushSnapshotToUser(userId);
        return;
      }

      case "ps:folders:delete": {
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          data.addonFolders = data.addonFolders.filter((f) => f.id !== msg.folderId);
          for (const [key, assignedFolderId] of Object.entries(data.addonFolderAssignments)) {
            if (assignedFolderId === msg.folderId) {
              delete data.addonFolderAssignments[key];
            }
          }
        });
        await pushSnapshotToUser(userId, { notice: "Deleted folder (add-ons moved to Uncategorized)." });
        return;
      }

      case "ps:folders:assign": {
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const key = makeAddonAssignmentKey(msg.addonKind, msg.addonId);
          if (msg.folderId) {
            data.addonFolderAssignments[key] = msg.folderId;
          } else {
            delete data.addonFolderAssignments[key];
          }
        });
        await pushSnapshotToUser(userId);
        return;
      }

      case "ps:folders:bulk_toggle": {
        if (!spindle.permissions.has("personas")) {
          throw new Error('Grant the "personas" permission to toggle persona add-ons.');
        }
        const persona = await spindle.personas.get(msg.personaId, userId);
        if (!persona) throw new Error("Persona not found.");
        const store = await storeManager.read(userId);
        const data = store.personas[msg.personaId];
        const assignments = data?.addonFolderAssignments ?? {};

        const matchesFolder = (kind: "local" | "global", id: string): boolean => {
          const assigned = assignments[makeAddonAssignmentKey(kind, id)] ?? null;
          return assigned === msg.folderId;
        };

        const nextMeta: Record<string, unknown> = { ...(persona.metadata ?? {}) };
        let touched = 0;

        if (Array.isArray(nextMeta.addons)) {
          nextMeta.addons = nextMeta.addons.map((raw) => {
            if (!raw || typeof raw !== "object") return raw;
            const rec = raw as Record<string, unknown>;
            if (typeof rec.id === "string" && matchesFolder("local", rec.id)) {
              touched += 1;
              return { ...rec, enabled: msg.enabled };
            }
            return rec;
          });
        }

        if (Array.isArray(nextMeta.attached_global_addons)) {
          nextMeta.attached_global_addons = nextMeta.attached_global_addons.map((raw) => {
            if (!raw || typeof raw !== "object") return raw;
            const rec = raw as Record<string, unknown>;
            if (typeof rec.id === "string" && matchesFolder("global", rec.id)) {
              touched += 1;
              return { ...rec, enabled: msg.enabled };
            }
            return rec;
          });
        }

        await spindle.personas.update(msg.personaId, { metadata: nextMeta }, userId);
        await pushSnapshotToUser(userId, {
          notice: `${msg.enabled ? "Enabled" : "Disabled"} ${touched} add-on${touched === 1 ? "" : "s"} in folder.`,
        });
        return;
      }

      case "ps:folders:auto_group": {
        await autoGroupBucketAddons(userId, msg.personaId);
        return;
      }

      // -------------------- 5. PERSONA-ATTACHED REGEXES --------------------
      case "ps:regex:upsert": {
        const name = msg.rule.name.trim();
        const findRegex = msg.rule.findRegex;
        if (!name) throw new Error("Regex rule name is required.");
        if (!findRegex.trim()) throw new Error("Find regex pattern is required.");

        // Validate regex syntax cleanly before saving
        try {
          // eslint-disable-next-line no-new
          new RegExp(findRegex, msg.rule.flags ?? "g");
        } catch (err) {
          throw new Error(
            `Invalid regex pattern: ${err instanceof Error ? err.message : String(err)}`,
          );
        }

        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const now = Date.now();
          const existing = msg.rule.id
            ? data.regexRules.find((r) => r.id === msg.rule.id)
            : undefined;
          if (msg.rule.id && !existing) throw new Error("This regex rule no longer exists.");
          if (existing) {
            existing.name = name;
            existing.folder = msg.rule.folder?.trim() ?? existing.folder;
            existing.findRegex = findRegex;
            existing.replaceString = msg.rule.replaceString ?? existing.replaceString;
            existing.flags = msg.rule.flags ?? existing.flags;
            existing.placement = msg.rule.placement ?? existing.placement;
            existing.target = msg.rule.target ?? existing.target;
            existing.minDepth = msg.rule.minDepth !== undefined ? msg.rule.minDepth : existing.minDepth;
            existing.maxDepth = msg.rule.maxDepth !== undefined ? msg.rule.maxDepth : existing.maxDepth;
            existing.trimStrings = msg.rule.trimStrings ?? existing.trimStrings;
            existing.runOnEdit = msg.rule.runOnEdit ?? existing.runOnEdit;
            existing.substituteMacros = msg.rule.substituteMacros ?? existing.substituteMacros;
            existing.disabled = msg.rule.disabled ?? existing.disabled;
            existing.sortOrder = msg.rule.sortOrder ?? existing.sortOrder;
            existing.description = msg.rule.description ?? existing.description;
            existing.updatedAt = now;
          } else {
            const rule: PersonaRegexRule = {
              id: `prx_${crypto.randomUUID().slice(0, 10)}`,
              name,
              folder: msg.rule.folder?.trim() ?? "",
              findRegex,
              replaceString: msg.rule.replaceString ?? "",
              flags: msg.rule.flags ?? "g",
              placement:
                msg.rule.placement && msg.rule.placement.length > 0
                  ? [...msg.rule.placement]
                  : ["user_input", "ai_output"],
              target: msg.rule.target ?? "display",
              minDepth: msg.rule.minDepth ?? null,
              maxDepth: msg.rule.maxDepth ?? null,
              trimStrings: msg.rule.trimStrings ? [...msg.rule.trimStrings] : [],
              runOnEdit: Boolean(msg.rule.runOnEdit),
              substituteMacros: msg.rule.substituteMacros ?? "none",
              disabled: Boolean(msg.rule.disabled),
              sortOrder: msg.rule.sortOrder ?? data.regexRules.length,
              description: msg.rule.description ?? "",
              sourceScriptId: null,
              createdAt: now,
              updatedAt: now,
            };
            data.regexRules.push(rule);
          }
        });
        await pushSnapshotToUser(userId, {
          explicitChatId: msg.activeChatId,
          syncRegex: true,
          regexSavedFor: msg.personaId,
          notice: `Saved persona regex "${name}".`,
        });
        return;
      }

      case "ps:regex:delete": {
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          data.regexRules = data.regexRules.filter((r) => r.id !== msg.ruleId);
        });
        await pushSnapshotToUser(userId, {
          explicitChatId: msg.activeChatId,
          syncRegex: true,
          notice: "Deleted persona regex rule.",
        });
        return;
      }

      case "ps:regex:toggle": {
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const rule = data.regexRules.find((r) => r.id === msg.ruleId);
          if (rule) {
            rule.disabled = msg.disabled;
            rule.updatedAt = Date.now();
          }
        });
        await pushSnapshotToUser(userId, {
          explicitChatId: msg.activeChatId,
          syncRegex: true,
        });
        return;
      }

      case "ps:regex:import_library": {
        if (!spindle.permissions.has("regex_scripts")) {
          throw new Error('Grant the "regex_scripts" permission to import regex scripts.');
        }
        let importedName = "";
        await storeManager.mutate(userId, async (s) => {
          const created = await createRuleFromLibraryScript(
            spindle,
            userId,
            msg.personaId,
            msg.sourceScriptId,
            s,
          );
          importedName = created.name;
        });
        await pushSnapshotToUser(userId, {
          explicitChatId: msg.activeChatId,
          syncRegex: true,
          notice: `Imported copy of "${importedName}" into persona regexes.`,
        });
        return;
      }

      case "ps:regex:sync_now": {
        const snap = await pushSnapshotToUser(userId, {
          explicitChatId: msg.activeChatId,
          syncRegex: true,
          notice: "Synchronized persona regexes with active chat.",
        });
        void snap;
        return;
      }

      // -------------------- 6. CUSTOM CSS & HTML SIGNATURE --------------------
      case "ps:style:update": {
        let cssWarnings: string[] = [];
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const nextCss =
            typeof msg.patch.css === "string"
              ? (() => {
                  const res = sanitizeUserCss(msg.patch.css);
                  cssWarnings = res.warnings;
                  return res.css;
                })()
              : data.messageStyle.css;
          const nextStyleMode =
            msg.patch.styleMode === "box_studio" || msg.patch.styleMode === "custom_css"
              ? msg.patch.styleMode
              : data.messageStyle.styleMode;
          const nextBoxBuilder =
            msg.patch.boxBuilder && typeof msg.patch.boxBuilder === "object"
              ? sanitizeBoxBuilderConfig(
                  { ...data.messageStyle.boxBuilder, ...msg.patch.boxBuilder },
                  data.messageStyle.boxBuilder,
                )
              : data.messageStyle.boxBuilder;
          data.messageStyle = {
            ...data.messageStyle,
            ...msg.patch,
            styleMode: nextStyleMode,
            css: nextCss,
            boxBuilder: nextBoxBuilder,
          };
        });
        await pushSnapshotToUser(userId, {
          styleSaveId: msg.styleSaveId,
          notice:
            cssWarnings.length > 0
              ? `Saved custom style (${cssWarnings[0]})`
              : "Saved user-message custom style & signature.",
        });
        return;
      }

      case "ps:style:set_killswitch": {
        await storeManager.mutate(userId, (s) => {
          s.globalStyleKillSwitch = Boolean(msg.enabled);
        });
        await pushSnapshotToUser(userId, {
          notice: msg.enabled
            ? "Emergency kill-switch ENABLED: all custom persona CSS/signatures paused."
            : "Emergency kill-switch disabled: enabled persona styles resumed.",
        });
        return;
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    sendToUser(
      userId,
      {
        type: "ps:error", action: msg.type, message,
        ...(msg.type === "ps:style:update" && msg.styleSaveId ? { styleSaveId: msg.styleSaveId } : {}),
      },
      frontendSessionId,
    );
  }
}

// ---------------------------------------------------------------------------
// Extension Entry Point (0-perm safe cold start!)
// ---------------------------------------------------------------------------

registerPushMacros();
syncPermissionGatedRegistrations();
bindHostEvents();

spindle.onFrontendMessage(async (raw, userId, frontendSessionId) => {
  if (!isFrontendMessage(raw)) return;
  storeManager.trackUser(userId);
  await handleFrontendMessage(raw, userId, frontendSessionId);
});

spindle.log.info("Persona Studio backend ready.");
