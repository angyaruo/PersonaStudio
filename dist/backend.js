// @bun
// src/shared/expression-matcher.ts
function normalizeExpressionLabel(raw) {
  return raw.trim().toLowerCase().replace(/[\s-]+/g, "_").replace(/[^a-z0-9_]/g, "").replace(/_+/g, "_").replace(/^_+|_+$/g, "");
}
function inferLabelFromFilename(filename) {
  const base = filename.replace(/^.*[/\\]/, "").replace(/\.[^.]+$/, "").replace(/^\d+[\s._-]+/, "").replace(/\s*\(\d+\)\s*$/, "");
  const normalized = normalizeExpressionLabel(base);
  return normalized || "expression";
}
function buildPersonaExpressionPrompt(labels, personaName) {
  const uniqueLabels = labels.map((l) => l.trim()).filter(Boolean);
  const labelList = uniqueLabels.join(", ");
  return [
    `You classify the emotional expression for the user's persona "${personaName || "User"}" based on their latest message in the conversation.`,
    `Choose EXACTLY ONE label from this list: [${labelList}].`,
    "Reply with ONLY the single chosen label and nothing else \u2014 no explanations, no punctuation, no markdown."
  ].join(`
`);
}
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function resolveExpressionLabel(rawResponse, availableLabels) {
  if (!rawResponse || availableLabels.length === 0)
    return null;
  const cleaned = rawResponse.replace(/<think>[\s\S]*?<\/think>/gi, " ").replace(/```[a-zA-Z0-9_-]*\s*([\s\S]*?)```/g, "$1").trim();
  if (!cleaned)
    return null;
  const firstLine = cleaned.split(/\r?\n/).map((line) => line.trim()).find((line) => line.length > 0) ?? cleaned;
  const strippedLine = firstLine.replace(/^(?:expression|label|emotion|mood)\s*[:=-]\s*/i, "").replace(/^["'`[\](]+|["'`[\]).!,;:]+$/g, "").trim();
  for (const label of availableLabels) {
    if (label.toLowerCase() === strippedLine.toLowerCase()) {
      return label;
    }
  }
  const normCandidate = normalizeExpressionLabel(strippedLine);
  if (normCandidate) {
    for (const label of availableLabels) {
      if (normalizeExpressionLabel(label) === normCandidate) {
        return label;
      }
    }
  }
  const sorted = [...availableLabels].sort((a, b) => b.length - a.length);
  const loweredFull = cleaned.toLowerCase();
  for (const label of sorted) {
    const pattern = new RegExp(`(^|[^a-z0-9_])${escapeRegExp(label.toLowerCase())}($|[^a-z0-9_])`, "i");
    if (pattern.test(loweredFull)) {
      return label;
    }
  }
  const normFull = normalizeExpressionLabel(cleaned);
  for (const label of sorted) {
    const normLabel = normalizeExpressionLabel(label);
    if (!normLabel)
      continue;
    const pattern = new RegExp(`(^|_)${escapeRegExp(normLabel)}($|_)`);
    if (pattern.test(normFull)) {
      return label;
    }
  }
  return null;
}

// src/shared/types.ts
var COUNCIL_EXPRESSION_TOOL_NAME = "persona_studio_set_expression";
var USER_STORE_FILE = "persona_studio_store.json";
var GLOBAL_ADDONS_BUCKET_ID = "__global__";
function isFrontendMessage(raw) {
  return typeof raw === "object" && raw !== null && typeof raw.type === "string" && raw.type.startsWith("ps:");
}
function makeAddonAssignmentKey(kind, addonId) {
  return `${kind}:${addonId}`;
}
function createDefaultExpressionConfig() {
  return {
    mode: "manual",
    displayMode: "both",
    sidecarConnectionId: null,
    sidecarModel: null,
    fallbackLabel: null,
    portraitVisible: true,
    portraitPosition: { x: 24, y: 120 }
  };
}
function createDefaultMessageStyleConfig() {
  return {
    enabled: false,
    css: "",
    forceImportant: true,
    signatureHtml: "",
    signaturePosition: "message_footer"
  };
}
function createEmptyPersonaData() {
  return {
    gallery: [],
    altAvatars: [],
    defaultAltAvatarId: null,
    expressions: [],
    expressionConfig: createDefaultExpressionConfig(),
    addonFolders: [],
    addonFolderAssignments: {},
    regexRules: [],
    messageStyle: createDefaultMessageStyleConfig()
  };
}
function createEmptyChatState() {
  return {
    activeAltAvatarByPersona: {},
    queuedNextExpressionByPersona: {},
    activeExpressionByPersona: {},
    messageVisuals: {}
  };
}
function createDefaultUserStore() {
  return {
    version: 1,
    globalStyleKillSwitch: false,
    personas: {},
    chats: {}
  };
}
function normalizeUserStore(raw) {
  const base = createDefaultUserStore();
  if (!raw || typeof raw !== "object")
    return base;
  const obj = raw;
  base.globalStyleKillSwitch = Boolean(obj.globalStyleKillSwitch);
  if (obj.personas && typeof obj.personas === "object") {
    for (const [personaId, entry] of Object.entries(obj.personas)) {
      if (!entry || typeof entry !== "object")
        continue;
      const e = entry;
      const empty = createEmptyPersonaData();
      base.personas[personaId] = {
        gallery: Array.isArray(e.gallery) ? e.gallery : [],
        altAvatars: Array.isArray(e.altAvatars) ? e.altAvatars : [],
        defaultAltAvatarId: typeof e.defaultAltAvatarId === "string" ? e.defaultAltAvatarId : null,
        expressions: Array.isArray(e.expressions) ? e.expressions : [],
        expressionConfig: {
          ...empty.expressionConfig,
          ...e.expressionConfig && typeof e.expressionConfig === "object" ? e.expressionConfig : {},
          portraitPosition: {
            x: Number(e.expressionConfig?.portraitPosition?.x ?? empty.expressionConfig.portraitPosition.x),
            y: Number(e.expressionConfig?.portraitPosition?.y ?? empty.expressionConfig.portraitPosition.y)
          }
        },
        addonFolders: Array.isArray(e.addonFolders) ? e.addonFolders : [],
        addonFolderAssignments: e.addonFolderAssignments && typeof e.addonFolderAssignments === "object" ? { ...e.addonFolderAssignments } : {},
        regexRules: Array.isArray(e.regexRules) ? e.regexRules : [],
        messageStyle: {
          ...empty.messageStyle,
          ...e.messageStyle && typeof e.messageStyle === "object" ? e.messageStyle : {}
        }
      };
    }
  }
  if (obj.chats && typeof obj.chats === "object") {
    for (const [chatId, entry] of Object.entries(obj.chats)) {
      if (!entry || typeof entry !== "object")
        continue;
      const c = entry;
      base.chats[chatId] = {
        activeAltAvatarByPersona: c.activeAltAvatarByPersona && typeof c.activeAltAvatarByPersona === "object" ? { ...c.activeAltAvatarByPersona } : {},
        queuedNextExpressionByPersona: c.queuedNextExpressionByPersona && typeof c.queuedNextExpressionByPersona === "object" ? { ...c.queuedNextExpressionByPersona } : {},
        activeExpressionByPersona: c.activeExpressionByPersona && typeof c.activeExpressionByPersona === "object" ? { ...c.activeExpressionByPersona } : {},
        messageVisuals: c.messageVisuals && typeof c.messageVisuals === "object" ? { ...c.messageVisuals } : {}
      };
    }
  }
  return base;
}
function getOrCreatePersonaData(store, personaId) {
  if (!store.personas[personaId]) {
    store.personas[personaId] = createEmptyPersonaData();
  }
  return store.personas[personaId];
}
function getOrCreateChatState(store, chatId) {
  if (!store.chats[chatId]) {
    store.chats[chatId] = createEmptyChatState();
  }
  return store.chats[chatId];
}
function resolveEffectiveAltAvatar(store, personaId, chatId) {
  const data = store.personas[personaId];
  if (!data)
    return null;
  const chatState = chatId ? store.chats[chatId] : undefined;
  let targetId = data.defaultAltAvatarId;
  if (chatState && Object.prototype.hasOwnProperty.call(chatState.activeAltAvatarByPersona, personaId)) {
    targetId = chatState.activeAltAvatarByPersona[personaId];
  }
  if (!targetId)
    return null;
  return data.altAvatars.find((a) => a.id === targetId) ?? null;
}
function resolveEffectiveExpression(store, personaId, chatId) {
  const data = store.personas[personaId];
  if (!data || data.expressions.length === 0)
    return null;
  const chatState = chatId ? store.chats[chatId] : undefined;
  const activeLabel = chatState?.activeExpressionByPersona[personaId] ?? data.expressionConfig.fallbackLabel;
  if (!activeLabel)
    return null;
  const lower = activeLabel.toLowerCase();
  return data.expressions.find((e) => e.label.toLowerCase() === lower) ?? null;
}

// src/backend/expressions-engine.ts
function extractQuietGenerationText(raw) {
  if (typeof raw === "string")
    return raw;
  if (!raw || typeof raw !== "object")
    return "";
  const obj = raw;
  if (typeof obj.content === "string")
    return obj.content;
  if (typeof obj.text === "string")
    return obj.text;
  if (obj.message && typeof obj.message.content === "string") {
    return String(obj.message.content);
  }
  if (Array.isArray(obj.choices) && obj.choices.length > 0) {
    const first = obj.choices[0];
    if (typeof first?.text === "string")
      return first.text;
    const msg = first?.message;
    if (typeof msg?.content === "string")
      return msg.content;
  }
  return "";
}
async function detectPersonaExpressionViaSidecar(spindle2, params) {
  const personaData = params.store.personas[params.personaId];
  if (!personaData || personaData.expressions.length === 0) {
    return {
      label: null,
      imageId: null,
      rawResponse: "",
      usedFallback: false,
      reason: "No persona expressions configured."
    };
  }
  if (!spindle2.permissions.has("generation")) {
    return {
      label: null,
      imageId: null,
      rawResponse: "",
      usedFallback: false,
      reason: "Missing generation permission for Sidecar detection."
    };
  }
  const labels = personaData.expressions.map((e) => e.label);
  const cfg = personaData.expressionConfig;
  let connectionId = cfg.sidecarConnectionId ?? undefined;
  if (!connectionId) {
    const connections = await spindle2.connections.list(params.userId);
    if (connections.length > 0) {
      connectionId = connections[0].id;
    }
  }
  const contextMessages = [];
  if (spindle2.permissions.has("chat_mutation")) {
    try {
      const chatMessages = await spindle2.chat.getMessages(params.chatId);
      const tail = chatMessages.slice(-5);
      for (const m of tail) {
        const rec = m;
        const role = rec.role === "user" || rec.is_user === true ? "user" : "assistant";
        if (typeof rec.content === "string" && rec.content.trim()) {
          contextMessages.push({ role, content: rec.content });
        }
      }
    } catch {}
  }
  if (params.latestUserText && params.latestUserText.trim()) {
    const lastMsg = contextMessages[contextMessages.length - 1];
    if (!lastMsg || lastMsg.role !== "user" || lastMsg.content !== params.latestUserText) {
      contextMessages.push({ role: "user", content: params.latestUserText });
    }
  }
  if (contextMessages.length === 0) {
    return {
      label: null,
      imageId: null,
      rawResponse: "",
      usedFallback: false,
      reason: "No message content available to classify."
    };
  }
  const systemPrompt = buildPersonaExpressionPrompt(labels, params.personaName);
  const rawResult = await spindle2.generate.quiet({
    type: "quiet",
    connection_id: connectionId,
    messages: [{ role: "system", content: systemPrompt }, ...contextMessages],
    parameters: {
      max_tokens: 32,
      temperature: 0.1,
      ...cfg.sidecarModel ? { model: cfg.sidecarModel } : {}
    },
    reasoning: { source: "off" },
    userId: params.userId
  });
  const rawText = extractQuietGenerationText(rawResult);
  const matched = resolveExpressionLabel(rawText, labels);
  if (matched) {
    const found = personaData.expressions.find((e) => e.label.toLowerCase() === matched.toLowerCase());
    return {
      label: found?.label ?? matched,
      imageId: found?.imageId ?? null,
      rawResponse: rawText,
      usedFallback: false
    };
  }
  if (cfg.fallbackLabel) {
    const fb = personaData.expressions.find((e) => e.label.toLowerCase() === cfg.fallbackLabel.toLowerCase());
    if (fb) {
      return {
        label: fb.label,
        imageId: fb.imageId,
        rawResponse: rawText,
        usedFallback: true
      };
    }
  }
  return {
    label: null,
    imageId: null,
    rawResponse: rawText,
    usedFallback: false,
    reason: `Could not match sidecar response "${rawText.slice(0, 60)}" to any configured expression.`
  };
}
function registerCouncilExpressionTool(spindle2) {
  if (!spindle2.permissions.has("tools"))
    return false;
  spindle2.registerTool({
    name: COUNCIL_EXPRESSION_TOOL_NAME,
    display_name: "Set Persona Expression",
    description: "Select the emotional expression sprite for the user's active persona based on the user's latest message and tone.",
    parameters: {
      type: "object",
      properties: {
        label: {
          type: "string",
          description: "The expression label matching one of the persona's configured expressions (e.g. happy, blush, neutral)."
        },
        reason: {
          type: "string",
          description: "Optional brief note explaining why this persona expression fits."
        }
      },
      required: ["label"]
    },
    council_eligible: true,
    inline_available: false
  });
  return true;
}
function unregisterCouncilExpressionTool(spindle2) {
  try {
    spindle2.unregisterTool(COUNCIL_EXPRESSION_TOOL_NAME);
  } catch {}
}
function applyCouncilExpressionInvocation(payload, params) {
  const rawLabel = typeof payload.args?.label === "string" ? payload.args.label : "";
  if (!params.personaId) {
    return {
      applied: false,
      label: null,
      imageId: null,
      toolResponseJson: JSON.stringify({
        ok: false,
        error: "No active persona is selected."
      })
    };
  }
  const personaData = getOrCreatePersonaData(params.store, params.personaId);
  if (personaData.expressions.length === 0) {
    return {
      applied: false,
      label: null,
      imageId: null,
      toolResponseJson: JSON.stringify({
        ok: false,
        error: "The active persona has no configured expressions."
      })
    };
  }
  const labels = personaData.expressions.map((e) => e.label);
  const matchedLabel = resolveExpressionLabel(rawLabel, labels) ?? personaData.expressionConfig.fallbackLabel;
  if (!matchedLabel) {
    return {
      applied: false,
      label: null,
      imageId: null,
      toolResponseJson: JSON.stringify({
        ok: false,
        error: `Unknown expression "${rawLabel}". Available: ${labels.join(", ")}`
      })
    };
  }
  const expr = personaData.expressions.find((e) => e.label.toLowerCase() === matchedLabel.toLowerCase());
  if (!expr) {
    return {
      applied: false,
      label: null,
      imageId: null,
      toolResponseJson: JSON.stringify({
        ok: false,
        error: `Expression "${matchedLabel}" not found.`
      })
    };
  }
  if (params.chatId) {
    const chatState = getOrCreateChatState(params.store, params.chatId);
    chatState.activeExpressionByPersona[params.personaId] = expr.label;
    if (params.latestUserMessageId) {
      const existingStamp = chatState.messageVisuals[params.latestUserMessageId] ?? {
        personaId: params.personaId
      };
      chatState.messageVisuals[params.latestUserMessageId] = {
        ...existingStamp,
        personaId: params.personaId,
        expressionLabel: expr.label,
        expressionImageId: expr.imageId
      };
    }
  }
  return {
    applied: true,
    label: expr.label,
    imageId: expr.imageId,
    toolResponseJson: JSON.stringify({
      ok: true,
      personaId: params.personaId,
      expression: expr.label,
      reason: typeof payload.args?.reason === "string" ? payload.args.reason : undefined
    })
  };
}

// src/backend/regex-sync.ts
var MANAGED_FLAG_KEY = "persona_studio_managed";
var MANAGED_PERSONA_KEY = "persona_studio_persona_id";
var MANAGED_RULE_KEY = "persona_studio_rule_id";
function isManagedPersonaStudioScript(script) {
  return Boolean(script.metadata && script.metadata[MANAGED_FLAG_KEY] === true && typeof script.metadata[MANAGED_PERSONA_KEY] === "string" && typeof script.metadata[MANAGED_RULE_KEY] === "string");
}
function buildManagedRegexFolderName(personaName) {
  const trimmed = (personaName ?? "").trim();
  return trimmed ? `Persona: ${trimmed}` : "Persona Studio";
}
function buildCreateDtoFromRule(rule, chatId, personaId, personaName) {
  return {
    name: rule.name,
    find_regex: rule.findRegex,
    replace_string: rule.replaceString,
    flags: rule.flags || "g",
    placement: rule.placement.length > 0 ? [...rule.placement] : ["user_input", "ai_output"],
    scope: "chat",
    scope_id: chatId,
    target: rule.target || "display",
    min_depth: rule.minDepth,
    max_depth: rule.maxDepth,
    trim_strings: [...rule.trimStrings],
    run_on_edit: Boolean(rule.runOnEdit),
    substitute_macros: rule.substituteMacros || "none",
    disabled: false,
    sort_order: rule.sortOrder,
    description: rule.description || `Managed by Persona Studio (${personaName || personaId})`,
    folder: buildManagedRegexFolderName(personaName),
    metadata: {
      [MANAGED_FLAG_KEY]: true,
      [MANAGED_PERSONA_KEY]: personaId,
      [MANAGED_RULE_KEY]: rule.id
    }
  };
}
function needsScriptUpdate(existing, desired) {
  return existing.name !== desired.name || existing.find_regex !== desired.find_regex || existing.replace_string !== (desired.replace_string ?? "") || existing.flags !== (desired.flags ?? "g") || existing.target !== (desired.target ?? "display") || existing.min_depth !== (desired.min_depth ?? null) || existing.max_depth !== (desired.max_depth ?? null) || existing.run_on_edit !== Boolean(desired.run_on_edit) || existing.substitute_macros !== (desired.substitute_macros ?? "none") || existing.disabled !== Boolean(desired.disabled) || existing.sort_order !== (desired.sort_order ?? 0) || existing.description !== (desired.description ?? "") || existing.folder !== (desired.folder ?? "") || JSON.stringify(existing.placement) !== JSON.stringify(desired.placement ?? []) || JSON.stringify(existing.trim_strings) !== JSON.stringify(desired.trim_strings ?? []);
}
async function syncPersonaRegexesForChat(spindle2, params) {
  if (!params.chatId || !spindle2.permissions.has("regex_scripts")) {
    return { syncedCount: 0, created: 0, updated: 0, deleted: 0, skipped: true };
  }
  const listRes = await spindle2.regex_scripts.list({
    scope: "chat",
    scopeId: params.chatId,
    limit: 500,
    userId: params.userId
  });
  const managedExisting = listRes.data.filter((s) => s.can_mutate && isManagedPersonaStudioScript(s));
  const desiredRules = params.activePersonaId ? (params.store.personas[params.activePersonaId]?.regexRules ?? []).filter((r) => !r.disabled && r.findRegex.trim().length > 0) : [];
  const desiredByRuleKey = new Map;
  if (params.activePersonaId) {
    for (const rule of desiredRules) {
      desiredByRuleKey.set(`${params.activePersonaId}::${rule.id}`, rule);
    }
  }
  const matchedKeys = new Set;
  let created = 0;
  let updated = 0;
  let deleted = 0;
  for (const existing of managedExisting) {
    const pId = String(existing.metadata[MANAGED_PERSONA_KEY] ?? "");
    const rId = String(existing.metadata[MANAGED_RULE_KEY] ?? "");
    const compositeKey = `${pId}::${rId}`;
    const desiredRule = desiredByRuleKey.get(compositeKey);
    if (!desiredRule || !params.activePersonaId || matchedKeys.has(compositeKey)) {
      await spindle2.regex_scripts.delete(existing.id, params.userId);
      deleted += 1;
      continue;
    }
    matchedKeys.add(compositeKey);
    const dto = buildCreateDtoFromRule(desiredRule, params.chatId, params.activePersonaId, params.activePersonaName);
    if (needsScriptUpdate(existing, dto)) {
      const updatePatch = {
        name: dto.name,
        find_regex: dto.find_regex,
        replace_string: dto.replace_string,
        flags: dto.flags,
        placement: dto.placement,
        target: dto.target,
        min_depth: dto.min_depth,
        max_depth: dto.max_depth,
        trim_strings: dto.trim_strings,
        run_on_edit: dto.run_on_edit,
        substitute_macros: dto.substitute_macros,
        disabled: dto.disabled,
        sort_order: dto.sort_order,
        description: dto.description,
        folder: dto.folder,
        metadata: dto.metadata
      };
      await spindle2.regex_scripts.update(existing.id, updatePatch, params.userId);
      updated += 1;
    }
  }
  if (params.activePersonaId) {
    for (const rule of desiredRules) {
      const compositeKey = `${params.activePersonaId}::${rule.id}`;
      if (matchedKeys.has(compositeKey))
        continue;
      const dto = buildCreateDtoFromRule(rule, params.chatId, params.activePersonaId, params.activePersonaName);
      await spindle2.regex_scripts.create(dto, params.userId);
      created += 1;
    }
  }
  return {
    syncedCount: desiredRules.length,
    created,
    updated,
    deleted,
    skipped: false
  };
}
async function listLibraryRegexes(spindle2, userId) {
  if (!spindle2.permissions.has("regex_scripts"))
    return [];
  const res = await spindle2.regex_scripts.list({ limit: 250, userId });
  return res.data.map((s) => ({
    id: s.id,
    name: s.name,
    findRegex: s.find_regex,
    replaceString: s.replace_string,
    flags: s.flags,
    scope: s.scope,
    target: s.target,
    placement: [...s.placement],
    folder: s.folder,
    description: s.description,
    canMutate: s.can_mutate,
    managedByPersonaStudio: isManagedPersonaStudioScript(s)
  }));
}
async function createRuleFromLibraryScript(spindle2, userId, personaId, sourceScriptId, store) {
  const source = await spindle2.regex_scripts.get(sourceScriptId, userId);
  if (!source) {
    throw new Error(`Regex script "${sourceScriptId}" not found.`);
  }
  const now = Date.now();
  const data = getOrCreatePersonaData(store, personaId);
  const rule = {
    id: `prx_${crypto.randomUUID().slice(0, 10)}`,
    name: source.name,
    findRegex: source.find_regex,
    replaceString: source.replace_string,
    flags: source.flags || "g",
    placement: source.placement.length > 0 ? [...source.placement] : ["user_input", "ai_output"],
    target: source.target || "display",
    minDepth: source.min_depth,
    maxDepth: source.max_depth,
    trimStrings: [...source.trim_strings],
    runOnEdit: Boolean(source.run_on_edit),
    substituteMacros: source.substitute_macros || "none",
    disabled: false,
    sortOrder: data.regexRules.length,
    description: source.description || `Imported copy from "${source.name}"`,
    sourceScriptId: source.id,
    createdAt: now,
    updatedAt: now
  };
  data.regexRules.push(rule);
  return rule;
}

// src/backend/store.ts
class PerUserStoreManager {
  spindle;
  queues = new Map;
  activeChatByUser = new Map;
  activePersonaByUser = new Map;
  knownUsers = new Set;
  constructor(spindle2) {
    this.spindle = spindle2;
  }
  trackUser(userId) {
    if (userId)
      this.knownUsers.add(userId);
  }
  listTrackedUsers() {
    return [...this.knownUsers];
  }
  getActiveChatId(userId) {
    return this.activeChatByUser.get(userId) ?? null;
  }
  setActiveChatId(userId, chatId) {
    this.trackUser(userId);
    this.activeChatByUser.set(userId, chatId);
  }
  getActivePersonaId(userId) {
    return this.activePersonaByUser.get(userId) ?? null;
  }
  setActivePersonaId(userId, personaId) {
    this.trackUser(userId);
    this.activePersonaByUser.set(userId, personaId);
  }
  enqueue(userId, fn) {
    const prev = this.queues.get(userId) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    const settled = next.then(() => {
      return;
    }, () => {
      return;
    });
    this.queues.set(userId, settled);
    return next;
  }
  async read(userId) {
    this.trackUser(userId);
    const raw = await this.spindle.userStorage.getJson(USER_STORE_FILE, {
      fallback: createDefaultUserStore(),
      userId
    });
    return normalizeUserStore(raw);
  }
  async mutate(userId, mutator) {
    this.trackUser(userId);
    return this.enqueue(userId, async () => {
      const store = await this.read(userId);
      const result = await mutator(store);
      await this.spindle.userStorage.setJson(USER_STORE_FILE, store, {
        indent: 2,
        userId
      });
      return { store, result };
    });
  }
}

// src/shared/css-scoper.ts
var MAX_CUSTOM_CSS_LENGTH = 32768;
function stripProhibitedControlChars(input) {
  let out = "";
  for (let i = 0;i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code <= 8 || code === 11 || code === 12 || code >= 14 && code <= 31) {
      continue;
    }
    out += input[i];
  }
  return out;
}
function isAllowedCssUrl(rawUrl) {
  const unquoted = rawUrl.trim().replace(/^['"]|['"]$/g, "").trim();
  const normalized = unquoted.replace(/[\s\r\n]+/g, "").toLowerCase();
  if (!normalized)
    return false;
  if (normalized.startsWith("javascript:") || normalized.startsWith("vbscript:") || normalized.startsWith("data:text/html")) {
    return false;
  }
  if (normalized.startsWith("https://") || normalized.startsWith("http://") || normalized.startsWith("data:image/") || normalized.startsWith("/api/v1/images/") || normalized.startsWith("/api/v1/personas/")) {
    return true;
  }
  return false;
}
function sanitizeUserCss(rawCss) {
  const warnings = [];
  if (typeof rawCss !== "string" || !rawCss.trim()) {
    return { css: "", warnings };
  }
  let css = stripProhibitedControlChars(rawCss);
  if (css.length > MAX_CUSTOM_CSS_LENGTH) {
    css = css.slice(0, MAX_CUSTOM_CSS_LENGTH);
    warnings.push(`Custom CSS truncated to ${MAX_CUSTOM_CSS_LENGTH} characters.`);
  }
  if (/<\/?style/i.test(css)) {
    css = css.replace(/<\/?style[^>]*>/gi, "");
    warnings.push("Removed disallowed <style> tag inside CSS.");
  }
  css = css.replace(/<!--|-->/g, "");
  if (/@import\b/i.test(css)) {
    css = css.replace(/@import\b[^;{}]*(?:;|$)/gi, "");
    warnings.push("Removed disallowed @import rule.");
  }
  if (/expression\s*\(/i.test(css)) {
    css = css.replace(/expression\s*\([^)]*\)/gi, "none");
    warnings.push("Removed disallowed CSS expression().");
  }
  if (/(?:^|[;{\s])(?:behavior|-moz-binding)\s*:/i.test(css)) {
    css = css.replace(/(?:behavior|-moz-binding)\s*:[^;{}]*(?:;|$)/gi, "");
    warnings.push("Removed disallowed behavior/-moz-binding declaration.");
  }
  css = css.replace(/url\(\s*([^)]*?)\s*\)/gi, (match, inner) => {
    if (isAllowedCssUrl(inner)) {
      return match;
    }
    warnings.push(`Blocked disallowed CSS url(${inner.slice(0, 48)}).`);
    return "none";
  });
  if (/javascript:|vbscript:|data:text\/html/i.test(css)) {
    css = css.replace(/javascript:|vbscript:|data:text\/html/gi, "");
    warnings.push("Stripped unsafe URI scheme token.");
  }
  return { css: css.trim(), warnings };
}

// src/backend.ts
var storeManager = new PerUserStoreManager(spindle);
var lastSyncedCountByUser = new Map;
var pendingVisualByUserChat = new Map;
var councilToolRegistered = false;
var messageProcessorRegistered = false;
function registerPushMacros() {
  spindle.registerMacro({
    name: "persona_expression",
    category: "persona",
    description: "Currently active expression label for the user's persona in the active chat.",
    handler: "persona_expression"
  });
  spindle.registerMacro({
    name: "persona_avatar_label",
    category: "persona",
    description: "Currently active alternate avatar label for the user's persona in the active chat.",
    handler: "persona_avatar_label"
  });
  spindle.updateMacroValue("persona_expression", "");
  spindle.updateMacroValue("persona_avatar_label", "");
}
function pushMacroValues(store, personaId, chatId) {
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
function extractLocalAddons(persona) {
  const raw = persona.metadata?.addons;
  if (!Array.isArray(raw))
    return [];
  const items = [];
  for (const item of raw) {
    if (!item || typeof item !== "object")
      continue;
    const rec = item;
    if (typeof rec.id !== "string" || !rec.id)
      continue;
    items.push({
      id: rec.id,
      label: typeof rec.label === "string" && rec.label.trim() ? rec.label : rec.id,
      enabled: rec.enabled !== false,
      sortOrder: typeof rec.sort_order === "number" ? rec.sort_order : items.length,
      avatarImageId: typeof rec.avatar_image_id === "string" ? rec.avatar_image_id : null
    });
  }
  return items.sort((a, b) => a.sortOrder - b.sortOrder);
}
function extractAttachedGlobalAddons(persona) {
  const raw = persona.metadata?.attached_global_addons;
  if (!Array.isArray(raw))
    return [];
  const items = [];
  for (const item of raw) {
    if (!item || typeof item !== "object")
      continue;
    const rec = item;
    if (typeof rec.id !== "string" || !rec.id)
      continue;
    items.push({
      id: rec.id,
      enabled: rec.enabled !== false
    });
  }
  return items;
}
function mapPersonaSummary(p) {
  return {
    id: p.id,
    name: p.name,
    title: p.title || "",
    imageId: p.image_id ?? null,
    isDefault: Boolean(p.is_default),
    localAddons: extractLocalAddons(p),
    attachedGlobalAddons: extractAttachedGlobalAddons(p)
  };
}
function mapGlobalAddonSummary(a) {
  return {
    id: a.id,
    label: a.label || a.id,
    sortOrder: typeof a.sort_order === "number" ? a.sort_order : 0
  };
}
function mapConnectionSummary(c) {
  return {
    id: c.id,
    name: c.name,
    provider: c.provider,
    model: c.model
  };
}
async function resolveActivePersona(userId, cachedPersonas) {
  if (!spindle.permissions.has("personas"))
    return null;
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
  } catch {}
  storeManager.setActivePersonaId(userId, null);
  return null;
}
async function resolveActiveChatId(userId, explicitChatId) {
  if (explicitChatId !== undefined) {
    storeManager.setActiveChatId(userId, explicitChatId);
    return explicitChatId;
  }
  const tracked = storeManager.getActiveChatId(userId);
  if (tracked)
    return tracked;
  if (spindle.permissions.has("chats")) {
    try {
      const activeChat = await spindle.chats.getActive(userId);
      if (activeChat?.id) {
        storeManager.setActiveChatId(userId, activeChat.id);
        return activeChat.id;
      }
    } catch {}
  }
  return null;
}
async function syncRegexesForUser(userId, store, chatId, activePersona) {
  const res = await syncPersonaRegexesForChat(spindle, {
    userId,
    chatId,
    activePersonaId: activePersona?.id ?? storeManager.getActivePersonaId(userId),
    activePersonaName: activePersona?.name ?? null,
    store
  });
  if (!res.skipped) {
    lastSyncedCountByUser.set(userId, res.syncedCount);
    return res.syncedCount;
  }
  return lastSyncedCountByUser.get(userId) ?? 0;
}
async function buildSnapshot(userId, opts) {
  const store = await storeManager.read(userId);
  const grantedPermissions = await spindle.permissions.getGranted();
  const activeChatId = await resolveActiveChatId(userId, opts?.explicitChatId);
  let rawPersonas = [];
  let personas = [];
  let globalAddons = [];
  let activePersona = null;
  if (spindle.permissions.has("personas")) {
    try {
      const pRes = await spindle.personas.list({ limit: 200, userId });
      rawPersonas = pRes.data;
      personas = rawPersonas.map(mapPersonaSummary);
      activePersona = await resolveActivePersona(userId, rawPersonas);
    } catch {}
    try {
      const gRes = await spindle.global_addons.list({ limit: 200, userId });
      globalAddons = gRes.data.map(mapGlobalAddonSummary);
    } catch {}
  }
  let connections = [];
  if (spindle.permissions.has("generation")) {
    try {
      const cList = await spindle.connections.list(userId);
      connections = cList.map(mapConnectionSummary);
    } catch {}
  }
  const activePersonaId = activePersona?.id ?? storeManager.getActivePersonaId(userId);
  let syncedRegexCount = lastSyncedCountByUser.get(userId) ?? 0;
  if (opts?.syncRegex) {
    syncedRegexCount = await syncRegexesForUser(userId, store, activeChatId, activePersona);
  }
  const libraryRegexes = await listLibraryRegexes(spindle, userId);
  if (!opts?.syncRegex && activeChatId) {
    syncedRegexCount = libraryRegexes.filter((r) => r.managedByPersonaStudio && r.scope === "chat").length;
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
    syncedRegexCount
  };
}
function sendToUser(userId, payload, frontendSessionId) {
  if (!userId)
    return;
  if (frontendSessionId) {
    spindle.sendToFrontend(payload, userId, { frontendSessionId });
  } else {
    spindle.sendToFrontend(payload, userId);
  }
}
async function pushSnapshotToUser(userId, opts) {
  const snapshot = await buildSnapshot(userId, {
    explicitChatId: opts?.explicitChatId,
    syncRegex: opts?.syncRegex
  });
  sendToUser(userId, {
    type: "ps:snapshot",
    snapshot,
    ...opts?.notice ? { notice: opts.notice } : {}
  }, opts?.frontendSessionId);
  return snapshot;
}
function syncPermissionGatedRegistrations() {
  const hasTools = spindle.permissions.has("tools");
  if (hasTools && !councilToolRegistered) {
    councilToolRegistered = registerCouncilExpressionTool(spindle);
  } else if (!hasTools && councilToolRegistered) {
    unregisterCouncilExpressionTool(spindle);
    councilToolRegistered = false;
  }
  const hasChatMutation = spindle.permissions.has("chat_mutation");
  if (hasChatMutation && !messageProcessorRegistered) {
    spindle.registerMessageContentProcessor(handleMessageContentProcess, 50);
    messageProcessorRegistered = true;
  }
}
async function handleMessageContentProcess(ctx) {
  if (!spindle.permissions.has("chat_mutation"))
    return;
  if (ctx.origin !== "create" || !ctx.isUser)
    return;
  const userId = ctx.userId;
  if (!userId)
    return;
  storeManager.setActiveChatId(userId, ctx.chatId);
  const activePersona = await resolveActivePersona(userId);
  const personaId = activePersona?.id ?? storeManager.getActivePersonaId(userId);
  if (!personaId)
    return;
  const { store, result } = await storeManager.mutate(userId, (s) => {
    const pData = s.personas[personaId];
    const chatState = getOrCreateChatState(s, ctx.chatId);
    const queuedLabel = chatState.queuedNextExpressionByPersona[personaId] ?? null;
    let expressionLabel = null;
    let expressionImageId = null;
    let wasManuallyQueued = false;
    if (queuedLabel && pData) {
      const matched = pData.expressions.find((e) => e.label.toLowerCase() === queuedLabel.toLowerCase());
      if (matched) {
        expressionLabel = matched.label;
        expressionImageId = matched.imageId;
        chatState.activeExpressionByPersona[personaId] = matched.label;
        wasManuallyQueued = true;
      }
      delete chatState.queuedNextExpressionByPersona[personaId];
    } else if (pData && pData.expressionConfig.mode === "manual") {
      const current = resolveEffectiveExpression(s, personaId, ctx.chatId);
      if (current) {
        expressionLabel = current.label;
        expressionImageId = current.imageId;
      }
    }
    const activeAlt = resolveEffectiveAltAvatar(s, personaId, ctx.chatId);
    const stamp = {
      personaId,
      expressionLabel,
      expressionImageId,
      altAvatarId: activeAlt?.id ?? null,
      altAvatarImageId: activeAlt?.imageId ?? null
    };
    return { stamp, wasManuallyQueued };
  });
  pendingVisualByUserChat.set(`${userId}::${ctx.chatId}`, {
    stamp: result.stamp,
    wasManuallyQueued: result.wasManuallyQueued,
    createdAt: Date.now()
  });
  pushMacroValues(store, personaId, ctx.chatId);
  return {
    extra: {
      persona_studio: result.stamp
    }
  };
}
function bindHostEvents() {
  spindle.permissions.onDenied((detail) => {
    spindle.log.warn(`Permission denied for "${detail.permission}" during "${detail.operation}". Degrading gracefully.`);
  });
  spindle.permissions.onChanged(() => {
    syncPermissionGatedRegistrations();
    for (const userId of storeManager.listTrackedUsers()) {
      pushSnapshotToUser(userId, { syncRegex: true }).catch(() => {});
    }
  });
  spindle.on("CHAT_SWITCHED", (payload, userId) => {
    if (!userId)
      return;
    const p = payload ?? {};
    const chatId = p.chatId ?? p.id ?? null;
    storeManager.setActiveChatId(userId, chatId);
    pushSnapshotToUser(userId, { explicitChatId: chatId, syncRegex: true }).catch(() => {});
  });
  spindle.on("PERSONA_CHANGED", (payload, userId) => {
    if (!userId)
      return;
    const p = payload ?? {};
    const personaId = p.id ?? p.personaId ?? p.persona?.id ?? null;
    storeManager.setActivePersonaId(userId, personaId);
    pushSnapshotToUser(userId, { syncRegex: true }).catch(() => {});
  });
  spindle.on("SETTINGS_UPDATED", (payload, userId) => {
    if (!userId)
      return;
    const p = payload ?? {};
    if (p.key === "activePersonaId") {
      if (typeof p.value === "string" || p.value === null) {
        storeManager.setActivePersonaId(userId, p.value);
      }
      pushSnapshotToUser(userId, { syncRegex: true }).catch(() => {});
    }
  });
  spindle.on("MESSAGE_SENT", (payload, userId) => {
    if (!userId)
      return;
    handleMessageSentEvent(payload, userId).catch((err) => {
      spindle.log.warn(`MESSAGE_SENT handler error: ${err instanceof Error ? err.message : String(err)}`);
    });
  });
  spindle.on("TOOL_INVOCATION", async (payload, userId) => {
    if (payload.toolName !== COUNCIL_EXPRESSION_TOOL_NAME)
      return "";
    const resolvedUserId = userId ?? storeManager.listTrackedUsers()[0];
    if (!resolvedUserId) {
      return JSON.stringify({ ok: false, error: "Unable to resolve user context." });
    }
    return handleCouncilToolInvocation(payload, resolvedUserId);
  });
  spindle.on("FRONTEND_SESSION_CLOSED", () => {});
}
async function handleMessageSentEvent(payload, userId) {
  const p = payload ?? {};
  const chatId = p.chatId ?? storeManager.getActiveChatId(userId);
  const message = p.message;
  if (!chatId || !message?.id)
    return;
  const isUserMsg = message.is_user === true || message.role === "user";
  if (!isUserMsg)
    return;
  storeManager.setActiveChatId(userId, chatId);
  const activePersona = await resolveActivePersona(userId);
  const personaId = activePersona?.id ?? storeManager.getActivePersonaId(userId);
  if (!personaId)
    return;
  const pendingKey = `${userId}::${chatId}`;
  const pending = pendingVisualByUserChat.get(pendingKey);
  pendingVisualByUserChat.delete(pendingKey);
  const extraStamp = message.extra?.persona_studio;
  let wasManuallyQueued = pending?.wasManuallyQueued ?? false;
  const { store } = await storeManager.mutate(userId, (s) => {
    const chatState = getOrCreateChatState(s, chatId);
    const pData = s.personas[personaId];
    let stamp;
    if (extraStamp && extraStamp.personaId) {
      stamp = { ...extraStamp };
    } else if (pending) {
      stamp = { ...pending.stamp };
    } else {
      const queuedLabel = chatState.queuedNextExpressionByPersona[personaId] ?? null;
      let exprLabel = null;
      let exprImageId = null;
      if (queuedLabel && pData) {
        const found = pData.expressions.find((e) => e.label.toLowerCase() === queuedLabel.toLowerCase());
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
        altAvatarImageId: activeAlt?.imageId ?? null
      };
    }
    chatState.messageVisuals[message.id] = stamp;
  });
  const personaData = store.personas[personaId];
  if (!wasManuallyQueued && personaData && personaData.expressionConfig.mode === "sidecar" && personaData.expressions.length > 0 && spindle.permissions.has("generation")) {
    const detection = await detectPersonaExpressionViaSidecar(spindle, {
      userId,
      chatId,
      personaId,
      personaName: activePersona?.name ?? personaId,
      store,
      latestUserText: typeof message.content === "string" ? message.content : undefined
    });
    if (detection.label) {
      await storeManager.mutate(userId, (s) => {
        const chatState = getOrCreateChatState(s, chatId);
        chatState.activeExpressionByPersona[personaId] = detection.label;
        const prev = chatState.messageVisuals[message.id] ?? { personaId };
        chatState.messageVisuals[message.id] = {
          ...prev,
          personaId,
          expressionLabel: detection.label,
          expressionImageId: detection.imageId
        };
      });
    }
  }
  await pushSnapshotToUser(userId, { explicitChatId: chatId });
}
async function handleCouncilToolInvocation(payload, userId) {
  const activeChatId = await resolveActiveChatId(userId);
  const activePersona = await resolveActivePersona(userId);
  const personaId = activePersona?.id ?? storeManager.getActivePersonaId(userId);
  let latestUserMessageId = null;
  if (activeChatId && spindle.permissions.has("chat_mutation")) {
    try {
      const msgs = await spindle.chat.getMessages(activeChatId);
      for (let i = msgs.length - 1;i >= 0; i -= 1) {
        const m = msgs[i];
        if (m.id && (m.is_user === true || m.role === "user")) {
          latestUserMessageId = m.id;
          break;
        }
      }
    } catch {}
  }
  const { store, result } = await storeManager.mutate(userId, (s) => applyCouncilExpressionInvocation(payload, {
    chatId: activeChatId,
    personaId,
    store: s,
    latestUserMessageId
  }));
  if (result.applied) {
    pushMacroValues(store, personaId, activeChatId);
    await pushSnapshotToUser(userId, { explicitChatId: activeChatId });
  }
  return result.toolResponseJson;
}
function makeUniqueLabel(desired, existingLabels) {
  const base = normalizeExpressionLabel(desired) || "expression";
  const taken = new Set(existingLabels.map((l) => l.toLowerCase()));
  if (!taken.has(base))
    return base;
  let suffix = 2;
  while (taken.has(`${base}_${suffix}`)) {
    suffix += 1;
  }
  return `${base}_${suffix}`;
}
async function handleFrontendMessage(msg, userId, frontendSessionId) {
  try {
    switch (msg.type) {
      case "ps:init":
      case "ps:refresh": {
        await pushSnapshotToUser(userId, {
          frontendSessionId,
          explicitChatId: msg.activeChatId,
          syncRegex: msg.type === "ps:init"
        });
        return;
      }
      case "ps:gallery:upload": {
        if (!spindle.permissions.has("images")) {
          throw new Error('Grant the "images" permission to upload gallery images.');
        }
        const uploaded = [];
        for (const item of msg.items) {
          const img = await spindle.images.uploadFromDataUrl(item.dataUrl, {
            originalFilename: item.filename || "gallery.png",
            userId
          });
          uploaded.push({
            imageId: img.id,
            title: (item.title ?? "").trim() || item.filename.replace(/\.[^.]+$/, "") || "Untitled",
            caption: (item.caption ?? "").trim(),
            tags: Array.isArray(item.tags) ? item.tags.map((t) => t.trim()).filter(Boolean) : []
          });
        }
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const now = Date.now();
          for (const u of uploaded) {
            data.gallery.unshift({
              id: `gal_${crypto.randomUUID().slice(0, 10)}`,
              imageId: u.imageId,
              title: u.title,
              caption: u.caption,
              tags: u.tags,
              favorite: false,
              createdAt: now
            });
          }
        });
        await pushSnapshotToUser(userId, {
          notice: `Added ${uploaded.length} image${uploaded.length === 1 ? "" : "s"} to persona gallery.`
        });
        return;
      }
      case "ps:gallery:update_item": {
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const item = data.gallery.find((g) => g.id === msg.itemId);
          if (!item)
            throw new Error("Gallery item not found.");
          if (typeof msg.patch.title === "string")
            item.title = msg.patch.title.trim() || item.title;
          if (typeof msg.patch.caption === "string")
            item.caption = msg.patch.caption.trim();
          if (Array.isArray(msg.patch.tags)) {
            item.tags = msg.patch.tags.map((t) => t.trim()).filter(Boolean);
          }
          if (typeof msg.patch.favorite === "boolean")
            item.favorite = msg.patch.favorite;
        });
        await pushSnapshotToUser(userId);
        return;
      }
      case "ps:gallery:delete_item": {
        let removedImageId = null;
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const idx = data.gallery.findIndex((g) => g.id === msg.itemId);
          if (idx === -1)
            return;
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
          if (!item)
            throw new Error("Gallery item not found.");
          let avatar = data.altAvatars.find((a) => a.imageId === item.imageId);
          if (!avatar) {
            avatar = {
              id: `alt_${crypto.randomUUID().slice(0, 10)}`,
              imageId: item.imageId,
              label: (msg.label ?? "").trim() || item.title || "Alternate Avatar",
              createdAt: Date.now()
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
          if (!item)
            throw new Error("Gallery item not found.");
          const normalized = normalizeExpressionLabel(msg.label || item.title);
          if (!normalized)
            throw new Error("Expression label cannot be empty.");
          const existing = data.expressions.find((e) => e.label.toLowerCase() === normalized.toLowerCase());
          if (existing) {
            existing.imageId = item.imageId;
          } else {
            data.expressions.push({
              id: `exp_${crypto.randomUUID().slice(0, 10)}`,
              label: normalized,
              imageId: item.imageId,
              createdAt: Date.now()
            });
          }
        });
        await pushSnapshotToUser(userId, { notice: `Mapped gallery image to expression "${msg.label}".` });
        return;
      }
      case "ps:avatar:upload": {
        if (!spindle.permissions.has("images")) {
          throw new Error('Grant the "images" permission to upload alternate avatars.');
        }
        const img = await spindle.images.uploadFromDataUrl(msg.dataUrl, {
          originalFilename: msg.filename || "avatar.png",
          userId
        });
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const avatar = {
            id: `alt_${crypto.randomUUID().slice(0, 10)}`,
            imageId: img.id,
            label: (msg.label ?? "").trim() || msg.filename.replace(/\.[^.]+$/, "") || "Alt Avatar",
            createdAt: Date.now()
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
          if (!avatar)
            throw new Error("Alternate avatar not found.");
          avatar.label = msg.label.trim() || avatar.label;
        });
        await pushSnapshotToUser(userId);
        return;
      }
      case "ps:avatar:delete": {
        let removedImageId = null;
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const idx = data.altAvatars.findIndex((a) => a.id === msg.avatarId);
          if (idx === -1)
            return;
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
          notice: msg.avatarId ? "Updated default persona avatar." : "Reset persona default to base avatar."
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
          notice: "Updated chat persona avatar."
        });
        return;
      }
      case "ps:expr:upload_batch": {
        if (!spindle.permissions.has("images")) {
          throw new Error('Grant the "images" permission to upload expression sprites.');
        }
        const uploaded = [];
        for (const item of msg.items) {
          const img = await spindle.images.uploadFromDataUrl(item.dataUrl, {
            originalFilename: item.filename || "expression.png",
            userId
          });
          const inferred = (item.label ?? "").trim() || inferLabelFromFilename(item.filename);
          uploaded.push({ imageId: img.id, rawLabel: inferred });
        }
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const now = Date.now();
          for (const u of uploaded) {
            const label = makeUniqueLabel(u.rawLabel, data.expressions.map((e) => e.label));
            data.expressions.push({
              id: `exp_${crypto.randomUUID().slice(0, 10)}`,
              label,
              imageId: u.imageId,
              createdAt: now
            });
          }
        });
        await pushSnapshotToUser(userId, {
          notice: `Uploaded ${uploaded.length} expression sprite${uploaded.length === 1 ? "" : "s"}.`
        });
        return;
      }
      case "ps:expr:rename": {
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const expr = data.expressions.find((e) => e.id === msg.expressionId);
          if (!expr)
            throw new Error("Expression not found.");
          const normalized = normalizeExpressionLabel(msg.label);
          if (!normalized)
            throw new Error("Expression label cannot be empty.");
          const prevLabel = expr.label;
          expr.label = normalized;
          if (data.expressionConfig.fallbackLabel === prevLabel) {
            data.expressionConfig.fallbackLabel = normalized;
          }
          for (const chatState of Object.values(s.chats)) {
            if (chatState.activeExpressionByPersona[msg.personaId] === prevLabel) {
              chatState.activeExpressionByPersona[msg.personaId] = normalized;
            }
            if (chatState.queuedNextExpressionByPersona[msg.personaId] === prevLabel) {
              chatState.queuedNextExpressionByPersona[msg.personaId] = normalized;
            }
          }
        });
        await pushSnapshotToUser(userId);
        return;
      }
      case "ps:expr:delete": {
        let removedImageId = null;
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const idx = data.expressions.findIndex((e) => e.id === msg.expressionId);
          if (idx === -1)
            return;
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
              ...msg.patch.portraitPosition ?? {}
            }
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
          notice: msg.label ? `Next user message will use expression "${msg.label}".` : "Cleared queued expression."
        });
        return;
      }
      case "ps:expr:set_active": {
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const chatState = getOrCreateChatState(s, msg.chatId);
          if (msg.label) {
            const found = data.expressions.find((e) => e.label.toLowerCase() === msg.label.toLowerCase());
            chatState.activeExpressionByPersona[msg.personaId] = found?.label ?? msg.label;
            if (msg.messageId && found) {
              const prev = chatState.messageVisuals[msg.messageId] ?? { personaId: msg.personaId };
              chatState.messageVisuals[msg.messageId] = {
                ...prev,
                personaId: msg.personaId,
                expressionLabel: found.label,
                expressionImageId: found.imageId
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
        const persona = spindle.permissions.has("personas") ? await spindle.personas.get(msg.personaId, userId) : null;
        const detection = await detectPersonaExpressionViaSidecar(spindle, {
          userId,
          chatId: msg.chatId,
          personaId: msg.personaId,
          personaName: persona?.name ?? msg.personaId,
          store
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
              expressionImageId: detection.imageId
            };
          }
        });
        await pushSnapshotToUser(userId, {
          explicitChatId: msg.chatId,
          notice: `Sidecar detected expression: ${detection.label}`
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
          label: m.label || m.id
        }));
        sendToUser(userId, { type: "ps:models", connectionId: msg.connectionId, models }, frontendSessionId);
        return;
      }
      case "ps:folders:create": {
        const name = msg.name.trim();
        if (!name)
          throw new Error("Folder name cannot be empty.");
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          data.addonFolders.push({
            id: `fld_${crypto.randomUUID().slice(0, 10)}`,
            name,
            color: (msg.color ?? "").trim() || "#7c6ef6",
            collapsed: false,
            sortOrder: data.addonFolders.length
          });
        });
        await pushSnapshotToUser(userId, { notice: `Created folder "${name}".` });
        return;
      }
      case "ps:folders:update": {
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const folder = data.addonFolders.find((f) => f.id === msg.folderId);
          if (!folder)
            throw new Error("Folder not found.");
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
        if (!persona)
          throw new Error("Persona not found.");
        const store = await storeManager.read(userId);
        const data = store.personas[msg.personaId];
        const assignments = data?.addonFolderAssignments ?? {};
        const matchesFolder = (kind, id) => {
          const assigned = assignments[makeAddonAssignmentKey(kind, id)] ?? null;
          return assigned === msg.folderId;
        };
        const nextMeta = { ...persona.metadata ?? {} };
        let touched = 0;
        if (Array.isArray(nextMeta.addons)) {
          nextMeta.addons = nextMeta.addons.map((raw) => {
            if (!raw || typeof raw !== "object")
              return raw;
            const rec = raw;
            if (typeof rec.id === "string" && matchesFolder("local", rec.id)) {
              touched += 1;
              return { ...rec, enabled: msg.enabled };
            }
            return rec;
          });
        }
        if (Array.isArray(nextMeta.attached_global_addons)) {
          nextMeta.attached_global_addons = nextMeta.attached_global_addons.map((raw) => {
            if (!raw || typeof raw !== "object")
              return raw;
            const rec = raw;
            if (typeof rec.id === "string" && matchesFolder("global", rec.id)) {
              touched += 1;
              return { ...rec, enabled: msg.enabled };
            }
            return rec;
          });
        }
        await spindle.personas.update(msg.personaId, { metadata: nextMeta }, userId);
        await pushSnapshotToUser(userId, {
          notice: `${msg.enabled ? "Enabled" : "Disabled"} ${touched} add-on${touched === 1 ? "" : "s"} in folder.`
        });
        return;
      }
      case "ps:folders:auto_group": {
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
          "#f97316"
        ];
        const extractPrefix = (label) => {
          const trimmed = label.trim();
          const bracketMatch = trimmed.match(/^\[([^\]]{1,28})\]\s*\S/);
          if (bracketMatch)
            return bracketMatch[1].trim();
          const colonMatch = trimmed.match(/^([^:/|\-]{1,28}?)\s*(?::|\/|\|)\s+\S/);
          if (colonMatch)
            return colonMatch[1].trim();
          return null;
        };
        const itemsToGroup = [];
        if (msg.personaId === GLOBAL_ADDONS_BUCKET_ID) {
          const gRes = await spindle.global_addons.list({ limit: 200, userId });
          for (const g of gRes.data) {
            itemsToGroup.push({ kind: "global", id: g.id, label: g.label || "" });
          }
        } else {
          const persona = await spindle.personas.get(msg.personaId, userId);
          if (!persona)
            throw new Error("Persona not found.");
          for (const a of extractLocalAddons(persona)) {
            itemsToGroup.push({ kind: "local", id: a.id, label: a.label });
          }
          const gRes = await spindle.global_addons.list({ limit: 200, userId });
          const gMap = new Map(gRes.data.map((g) => [g.id, g.label]));
          for (const att of extractAttachedGlobalAddons(persona)) {
            const lbl = gMap.get(att.id);
            if (lbl)
              itemsToGroup.push({ kind: "global", id: att.id, label: lbl });
          }
        }
        let createdFolders = 0;
        let assignedCount = 0;
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const byLowerName = new Map(data.addonFolders.map((f) => [f.name.trim().toLowerCase(), f]));
          for (const item of itemsToGroup) {
            const prefix = extractPrefix(item.label);
            if (!prefix)
              continue;
            const key = prefix.toLowerCase();
            let folder = byLowerName.get(key);
            if (!folder) {
              folder = {
                id: `fld_${crypto.randomUUID().slice(0, 10)}`,
                name: prefix,
                color: FOLDER_PALETTE[data.addonFolders.length % FOLDER_PALETTE.length],
                collapsed: false,
                sortOrder: data.addonFolders.length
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
        await pushSnapshotToUser(userId, {
          notice: assignedCount > 0 ? `Auto-grouped ${assignedCount} add-on${assignedCount === 1 ? "" : "s"} into ${createdFolders > 0 ? `${createdFolders} new ` : ""}folder(s).` : 'No "Prefix : Name" patterns found to auto-group.'
        });
        return;
      }
      case "ps:regex:upsert": {
        const name = msg.rule.name.trim();
        const findRegex = msg.rule.findRegex;
        if (!name)
          throw new Error("Regex rule name is required.");
        if (!findRegex.trim())
          throw new Error("Find regex pattern is required.");
        try {
          new RegExp(findRegex, msg.rule.flags || "g");
        } catch (err) {
          throw new Error(`Invalid regex pattern: ${err instanceof Error ? err.message : String(err)}`);
        }
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const now = Date.now();
          const existing = msg.rule.id ? data.regexRules.find((r) => r.id === msg.rule.id) : undefined;
          if (existing) {
            existing.name = name;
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
            const rule = {
              id: `prx_${crypto.randomUUID().slice(0, 10)}`,
              name,
              findRegex,
              replaceString: msg.rule.replaceString ?? "",
              flags: msg.rule.flags ?? "g",
              placement: msg.rule.placement && msg.rule.placement.length > 0 ? [...msg.rule.placement] : ["user_input", "ai_output"],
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
              updatedAt: now
            };
            data.regexRules.push(rule);
          }
        });
        await pushSnapshotToUser(userId, {
          explicitChatId: msg.activeChatId,
          syncRegex: true,
          notice: `Saved persona regex "${name}".`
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
          notice: "Deleted persona regex rule."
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
          syncRegex: true
        });
        return;
      }
      case "ps:regex:import_library": {
        if (!spindle.permissions.has("regex_scripts")) {
          throw new Error('Grant the "regex_scripts" permission to import regex scripts.');
        }
        let importedName = "";
        await storeManager.mutate(userId, async (s) => {
          const created = await createRuleFromLibraryScript(spindle, userId, msg.personaId, msg.sourceScriptId, s);
          importedName = created.name;
        });
        await pushSnapshotToUser(userId, {
          explicitChatId: msg.activeChatId,
          syncRegex: true,
          notice: `Imported copy of "${importedName}" into persona regexes.`
        });
        return;
      }
      case "ps:regex:sync_now": {
        const snap = await pushSnapshotToUser(userId, {
          explicitChatId: msg.activeChatId,
          syncRegex: true,
          notice: "Synchronized persona regexes with active chat."
        });
        return;
      }
      case "ps:style:update": {
        let cssWarnings = [];
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const nextCss = typeof msg.patch.css === "string" ? (() => {
            const res = sanitizeUserCss(msg.patch.css);
            cssWarnings = res.warnings;
            return res.css;
          })() : data.messageStyle.css;
          data.messageStyle = {
            ...data.messageStyle,
            ...msg.patch,
            css: nextCss
          };
        });
        await pushSnapshotToUser(userId, {
          notice: cssWarnings.length > 0 ? `Saved custom style (${cssWarnings[0]})` : "Saved user-message custom style & signature."
        });
        return;
      }
      case "ps:style:set_killswitch": {
        await storeManager.mutate(userId, (s) => {
          s.globalStyleKillSwitch = Boolean(msg.enabled);
        });
        await pushSnapshotToUser(userId, {
          notice: msg.enabled ? "Emergency kill-switch ENABLED: all custom persona CSS/signatures paused." : "Emergency kill-switch disabled: enabled persona styles resumed."
        });
        return;
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    sendToUser(userId, { type: "ps:error", action: msg.type, message }, frontendSessionId);
  }
}
registerPushMacros();
syncPermissionGatedRegistrations();
bindHostEvents();
spindle.onFrontendMessage(async (raw, userId, frontendSessionId) => {
  if (!isFrontendMessage(raw))
    return;
  storeManager.trackUser(userId);
  await handleFrontendMessage(raw, userId, frontendSessionId);
});
spindle.log.info("Persona Studio backend ready.");
