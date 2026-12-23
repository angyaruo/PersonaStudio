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
var UPLOAD_PART_CHARS = 768 * 1024;
var JSON_TRANSFER_PART_CHARS = 512 * 1024;
var MAX_JSON_TRANSFER_PARTS = 256;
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
    useAsAvatar: false,
    sidecarConnectionId: null,
    sidecarModel: null,
    fallbackLabel: null,
    portraitVisible: true,
    portraitPosition: { x: 24, y: 120 },
    portraitSize: { width: 200, height: 324 }
  };
}
function createDefaultBoxBuilderConfig() {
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
    avatarRing: "none"
  };
}
function createDefaultMessageStyleConfig() {
  return {
    enabled: false,
    styleMode: "custom_css",
    css: "",
    forceImportant: true,
    signatureHtml: "",
    signaturePosition: "message_footer",
    boxBuilder: createDefaultBoxBuilderConfig()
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
          },
          portraitSize: {
            width: Number(e.expressionConfig?.portraitSize?.width) || empty.expressionConfig.portraitSize.width,
            height: Number(e.expressionConfig?.portraitSize?.height) || empty.expressionConfig.portraitSize.height
          }
        },
        addonFolders: Array.isArray(e.addonFolders) ? e.addonFolders : [],
        addonFolderAssignments: e.addonFolderAssignments && typeof e.addonFolderAssignments === "object" ? { ...e.addonFolderAssignments } : {},
        regexRules: Array.isArray(e.regexRules) ? e.regexRules : [],
        messageStyle: {
          ...empty.messageStyle,
          ...e.messageStyle && typeof e.messageStyle === "object" ? e.messageStyle : {},
          styleMode: e.messageStyle?.styleMode === "box_studio" ? "box_studio" : empty.messageStyle.styleMode,
          boxBuilder: {
            ...empty.messageStyle.boxBuilder,
            ...e.messageStyle?.boxBuilder && typeof e.messageStyle.boxBuilder === "object" ? e.messageStyle.boxBuilder : {}
          }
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
function renameExpression(store, personaId, expr, name) {
  const data = store.personas[personaId];
  const label = normalizeExpressionLabel(name);
  if (!label)
    return "Include a letter or number in the expression name.";
  if (data.expressions.some((other) => other.id !== expr.id && other.label.toLowerCase() === label)) {
    return `The expression \u201C${label}\u201D already exists.`;
  }
  const previous = expr.label;
  expr.label = label;
  expr.displayName = name.trim();
  if (previous === label)
    return null;
  if (data.expressionConfig.fallbackLabel === previous)
    data.expressionConfig.fallbackLabel = label;
  for (const chat of Object.values(store.chats)) {
    if (chat.activeExpressionByPersona[personaId] === previous)
      chat.activeExpressionByPersona[personaId] = label;
    if (chat.queuedNextExpressionByPersona[personaId] === previous)
      chat.queuedNextExpressionByPersona[personaId] = label;
    for (const stamp of Object.values(chat.messageVisuals)) {
      if (stamp.personaId === personaId && stamp.expressionLabel === previous && stamp.expressionImageId === expr.imageId) {
        stamp.expressionLabel = label;
      }
    }
  }
  return null;
}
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
    flags: rule.flags ?? "g",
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
    folder: rule.folder?.trim() || buildManagedRegexFolderName(personaName),
    metadata: {
      [MANAGED_FLAG_KEY]: true,
      [MANAGED_PERSONA_KEY]: personaId,
      [MANAGED_RULE_KEY]: rule.id
    }
  };
}
function needsScriptUpdate(existing, desired) {
  return existing.name !== desired.name || existing.find_regex !== desired.find_regex || existing.replace_string !== (desired.replace_string ?? "") || existing.flags !== (desired.flags ?? "g") || [existing.target].flat().join(",") !== [desired.target ?? "display"].flat().join(",") || existing.min_depth !== (desired.min_depth ?? null) || existing.max_depth !== (desired.max_depth ?? null) || existing.run_on_edit !== Boolean(desired.run_on_edit) || existing.substitute_macros !== (desired.substitute_macros ?? "none") || existing.disabled !== Boolean(desired.disabled) || existing.sort_order !== (desired.sort_order ?? 0) || existing.description !== (desired.description ?? "") || existing.folder !== (desired.folder ?? "") || JSON.stringify(existing.placement) !== JSON.stringify(desired.placement ?? []) || JSON.stringify(existing.trim_strings) !== JSON.stringify(desired.trim_strings ?? []);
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
    flags: source.flags ?? "g",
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

// src/backend/image-transfer.ts
var pending = new Map;
function receiveImagePart(userId, session, msg) {
  const key = JSON.stringify([userId, session]);
  const id = JSON.stringify([msg.transferId, msg.personaId, msg.destination, msg.filename]);
  const previous = pending.get(key);
  if (msg.index !== 0 && (!previous || previous.id !== id || previous.pieces.length !== msg.index)) {
    throw new Error("Incomplete image transfer. Please try this image again.");
  }
  if (previous) {
    clearTimeout(previous.timer);
    pending.delete(key);
  }
  if (!msg.data || msg.data.length > UPLOAD_PART_CHARS || msg.index >= 128) {
    throw new Error("Invalid or oversized image transfer.");
  }
  const pieces = msg.index ? previous.pieces : [];
  pieces.push(msg.data);
  if (msg.last)
    return pieces.join("");
  pending.set(key, { id, pieces, timer: setTimeout(() => pending.delete(key), 60000) });
  return null;
}

// src/shared/box-studio.ts
var BOX_DECO_ICONS = [
  { id: "none", label: "None", svgInner: "" },
  {
    id: "candy",
    label: "Candy",
    svgInner: '<path fill="currentColor" d="M8.5 7.5a5 5 0 0 1 7.1 0l.9.9a5 5 0 0 1 0 7.1l-.9.9a5 5 0 0 1-7.1 0l-.9-.9a5 5 0 0 1 0-7.1l.9-.9zm-2.4 7.7L2.5 16l2 2-1 3 3-1 2 2 .8-3.6-3.2-3.2zM14.7 5.6L15.5 2l2 2 3-1-1 3 2 2-3.6.8-3.2-3.2z"/><path fill="none" stroke="#ffffff" stroke-opacity="0.55" stroke-width="1.5" stroke-linecap="round" d="M9.8 10.2c1.4-.4 3.2.5 3.9 1.9m-4.2 2.1c1.2-.2 2.5.4 3.1 1.5"/>'
  },
  {
    id: "skull",
    label: "Skull",
    svgInner: '<path fill="currentColor" d="M12 2.5C7 2.5 3.5 6 3.5 10.7c0 2.6 1.2 4.9 3.1 6.3V20a1.5 1.5 0 0 0 1.5 1.5h7.8a1.5 1.5 0 0 0 1.5-1.5v-3c1.9-1.4 3.1-3.7 3.1-6.3C20.5 6 17 2.5 12 2.5z"/><circle cx="9" cy="11.5" r="2.1" fill="#12121b"/><circle cx="15" cy="11.5" r="2.1" fill="#12121b"/><path fill="#12121b" d="M12 13.7l-1.3 2h2.6L12 13.7z"/><path stroke="#12121b" stroke-width="1.4" stroke-linecap="round" d="M9.5 18.5v2.5M12 18.5v2.5M14.5 18.5v2.5"/>'
  },
  {
    id: "cherries",
    label: "Cherries",
    svgInner: '<path fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" d="M12 4.2c-2.6 2.8-4.5 6-5.2 9.3M12 4.2c2.2 2.8 4 6.2 5 9.6"/><path fill="currentColor" opacity="0.88" d="M12 4.2c2.2-1.8 5.2-1.6 6.4.4-1.8 1.6-4.4 1.4-6.4-.4z"/><circle cx="7" cy="16.5" r="4.1" fill="currentColor"/><circle cx="16.5" cy="17.1" r="4" fill="currentColor"/><circle cx="5.6" cy="15.2" r="1" fill="#ffffff" opacity="0.5"/><circle cx="15.1" cy="15.8" r="1" fill="#ffffff" opacity="0.5"/>'
  },
  {
    id: "heart",
    label: "Heart",
    svgInner: '<path fill="currentColor" d="M12 20.6l-1.4-1.3C5.4 14.6 2.2 11.7 2.2 8.1A4.9 4.9 0 0 1 7.2 3.2c1.8 0 3.5.9 4.8 2.3a6.5 6.5 0 0 1 4.8-2.3 4.9 4.9 0 0 1 5 4.9c0 3.6-3.2 6.5-8.4 11.2L12 20.6z"/>'
  },
  {
    id: "sparkle",
    label: "Sparkle",
    svgInner: '<path fill="currentColor" d="M11.5 2l1.9 5.6L19 9.5l-5.6 1.9L11.5 17l-1.9-5.6L4 9.5l5.6-1.9L11.5 2zm6.8 12l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6zM5.5 15.5l.6 1.9 1.9.6-1.9.6-.6 1.9-.6-1.9-1.9-.6 1.9-.6.6-1.9z"/>'
  },
  {
    id: "crown",
    label: "Crown",
    svgInner: '<path fill="currentColor" d="M3 18.2h18l1.2-9.2-5.2 3.9-5-6.9-5 6.9-5.2-3.9L3 18.2zm0 2.3h18V22H3v-1.5z"/><circle cx="12" cy="4.4" r="1.3" fill="currentColor"/><circle cx="2.5" cy="7.4" r="1.1" fill="currentColor"/><circle cx="21.5" cy="7.4" r="1.1" fill="currentColor"/>'
  },
  {
    id: "moon",
    label: "Moon",
    svgInner: '<path fill="currentColor" d="M15.8 3.2a8.8 8.8 0 1 0 5.4 14.5 7.4 7.4 0 0 1-5.4-14.5z"/><path fill="currentColor" d="M17.5 4.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2z"/>'
  },
  {
    id: "butterfly",
    label: "Butterfly",
    svgInner: '<path fill="currentColor" d="M12 9.5C9.5 4 3 3.5 3 8.2c0 2.6 2.4 4.3 4.8 4.8-2 .8-3.6 2.4-3.2 4.5.5 2.4 3.6 3 6.4 0 .4-.4.7-1 1-1.6.3.6.6 1.2 1 1.6 2.8 3 5.9 2.4 6.4 0 .4-2.1-1.2-3.7-3.2-4.5 2.4-.5 4.8-2.2 4.8-4.8 0-4.7-6.5-4.2-9 1.3zm0 0v8"/>'
  },
  {
    id: "paw",
    label: "Paw",
    svgInner: '<circle cx="6.2" cy="8.8" r="2.1" fill="currentColor"/><circle cx="10.2" cy="6.2" r="2.1" fill="currentColor"/><circle cx="14.5" cy="6.4" r="2.1" fill="currentColor"/><circle cx="18" cy="9.2" r="2" fill="currentColor"/><path fill="currentColor" d="M12 11.2c-3.1 0-5.6 2.5-5.6 5 0 2 1.7 3.3 3.6 3.1 1.1-.1 1.4-.4 2-.4s.9.3 2 .4c1.9.2 3.6-1.1 3.6-3.1 0-2.5-2.5-5-5.6-5z"/>'
  },
  {
    id: "bow",
    label: "Bow",
    svgInner: '<path fill="currentColor" d="M12 10.6c-1.8-2.6-5.2-4.8-7.4-3.4-2.1 1.3-1.8 5.2.3 6.4 1.9 1.1 4.9-.5 6.4-2l-3.4 7.5 2.4-1.3 1.7 1.8V10.6zm0 0c1.8-2.6 5.2-4.8 7.4-3.4 2.1 1.3 1.8 5.2-.3 6.4-1.9 1.1-4.9-.5-6.4-2l3.4 7.5-2.4-1.3-1.7 1.8V10.6z"/><circle cx="12" cy="11.2" r="2" fill="currentColor"/>'
  },
  {
    id: "flower",
    label: "Flower",
    svgInner: '<circle cx="12" cy="6.2" r="3.3" fill="currentColor"/><circle cx="17.5" cy="10.2" r="3.3" fill="currentColor"/><circle cx="15.4" cy="16.6" r="3.3" fill="currentColor"/><circle cx="8.6" cy="16.6" r="3.3" fill="currentColor"/><circle cx="6.5" cy="10.2" r="3.3" fill="currentColor"/><circle cx="12" cy="12" r="2.5" fill="#fef08a"/>'
  },
  {
    id: "bat",
    label: "Bat",
    svgInner: '<path fill="currentColor" d="M12 8.8c-.9-1.4-1.4-2.8-1.4-2.8l-1.4 2.1C6.5 6.6 3.5 7.2 2 9.5c2 .6 3 2.1 2.8 4.2 1.8-.8 3.6-.5 4.8.8.8-.8 1.6-.6 2.4.7.8-1.3 1.6-1.5 2.4-.7 1.2-1.3 3-1.6 4.8-.8-.2-2.1.8-3.6 2.8-4.2-1.5-2.3-4.5-2.9-7.2-1.4L13.4 6s-.5 1.4-1.4 2.8z"/>'
  },
  {
    id: "star",
    label: "Star",
    svgInner: '<path fill="currentColor" d="M12 2.5l2.8 5.9 6.5.9-4.7 4.5 1.1 6.4L12 17.1l-5.7 3.1 1.1-6.4-4.7-4.5 6.5-.9L12 2.5z"/>'
  },
  {
    id: "music",
    label: "Music",
    svgInner: '<path fill="currentColor" d="M9 17.5a2.8 2.8 0 1 1-1.5-2.5V6.5l10.5-2V15a2.8 2.8 0 1 1-1.5-2.5V7.1l-7.5 1.4v9z"/>'
  }
];
var VALID_FRAME_STYLES = [
  "none",
  "solid",
  "double_ornate",
  "dashed_stitch",
  "neon_glow",
  "retro_bevel",
  "ribbon_accent",
  "lace_scallop"
];
var VALID_SHADOWS = [
  "none",
  "soft",
  "dramatic",
  "neon"
];
var VALID_DECO_ICONS = BOX_DECO_ICONS.map((i) => i.id);
var VALID_DECO_PLACEMENTS = [
  "top_right",
  "top_left",
  "bottom_right",
  "bottom_left",
  "top_corners",
  "all_corners",
  "watermark"
];
var VALID_AVATAR_POSITIONS = [
  "default",
  "right",
  "left",
  "top_center",
  "hidden"
];
var VALID_AVATAR_SHAPES = [
  "default",
  "circle",
  "rounded",
  "square",
  "arch"
];
var VALID_AVATAR_RINGS = [
  "none",
  "frame_match",
  "double_ring"
];
var VALID_DIALOGUE_STYLES = [
  "normal",
  "bold",
  "glow",
  "pill_tint"
];
var VALID_PADDING_SIZES = ["compact", "normal", "cozy"];
var BOX_STUDIO_PRESETS = [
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
      avatarRing: "double_ring"
    }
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
      avatarRing: "frame_match"
    }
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
      avatarRing: "frame_match"
    }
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
      avatarRing: "double_ring"
    }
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
      avatarRing: "frame_match"
    }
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
      avatarRing: "frame_match"
    }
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
      avatarRing: "double_ring"
    }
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
      avatarRing: "double_ring"
    }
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
      avatarRing: "frame_match"
    }
  },
  {
    id: "minimal_clean",
    name: "Clean Accent",
    tagline: "Sleek ribbon bar with zero clutter",
    swatchColors: ["#1b192b", "#8b7cf8"],
    config: createDefaultBoxBuilderConfig()
  }
];
function clampInt(raw, min, max, fallback) {
  const num = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : Number.NaN;
  if (!Number.isFinite(num))
    return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}
function sanitizeHexColor(raw, fallback) {
  if (typeof raw !== "string")
    return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const [, a, b, c] = trimmed.match(/^#(.)(.)(.)$/);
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
function sanitizeBoxBuilderConfig(raw, fallback) {
  const base = fallback ? { ...fallback } : createDefaultBoxBuilderConfig();
  if (!raw || typeof raw !== "object")
    return base;
  const rec = raw;
  const presetId = typeof rec.presetId === "string" && rec.presetId.trim() ? rec.presetId.trim().slice(0, 48) : base.presetId;
  const bodyBgMode = rec.bodyBgMode === "solid" || rec.bodyBgMode === "gradient" ? rec.bodyBgMode : base.bodyBgMode;
  const frameStyle = VALID_FRAME_STYLES.includes(rec.frameStyle) ? rec.frameStyle : base.frameStyle;
  const shadowIntensity = VALID_SHADOWS.includes(rec.shadowIntensity) ? rec.shadowIntensity : base.shadowIntensity;
  const decoIcon = VALID_DECO_ICONS.includes(rec.decoIcon) ? rec.decoIcon : base.decoIcon;
  const decoPlacement = VALID_DECO_PLACEMENTS.includes(rec.decoPlacement) ? rec.decoPlacement : base.decoPlacement;
  const avatarPosition = VALID_AVATAR_POSITIONS.includes(rec.avatarPosition) ? rec.avatarPosition : base.avatarPosition;
  const avatarShape = VALID_AVATAR_SHAPES.includes(rec.avatarShape) ? rec.avatarShape : base.avatarShape;
  const avatarRing = VALID_AVATAR_RINGS.includes(rec.avatarRing) ? rec.avatarRing : base.avatarRing;
  const dialogueStyle = VALID_DIALOGUE_STYLES.includes(rec.dialogueStyle) ? rec.dialogueStyle : base.dialogueStyle;
  const paddingSize = VALID_PADDING_SIZES.includes(rec.paddingSize) ? rec.paddingSize : base.paddingSize;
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
    avatarRing
  };
}
function getBoxPresetById(presetId) {
  const found = BOX_STUDIO_PRESETS.find((p) => p.id === presetId);
  return found ? sanitizeBoxBuilderConfig(found.config) : null;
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

// src/shared/persona-portability.ts
var PERSONA_PORTABLE_FORMAT = "persona_studio_persona";
var PERSONA_PORTABLE_VERSION = 1;
var LUMIVERSE_PERSONAS_EXPORT_TYPE = "lumiverse_personas";
var LUMIVERSE_PERSONAS_EXPORT_VERSION = 1;
var BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
var IMAGE_DATA_URL_RE = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/;
function uint8ArrayToBase64(bytes) {
  const parts = [];
  const len = bytes.length;
  for (let i = 0;i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    const triple = b0 << 16 | b1 << 8 | b2;
    parts.push(BASE64_ALPHABET[triple >> 18 & 63], BASE64_ALPHABET[triple >> 12 & 63], i + 1 < len ? BASE64_ALPHABET[triple >> 6 & 63] : "=", i + 2 < len ? BASE64_ALPHABET[triple & 63] : "=");
  }
  return parts.join("");
}
function base64ToUint8Array(base64) {
  const cleaned = base64.replace(/\s+/g, "").replace(/=+$/, "");
  const outLen = Math.floor(cleaned.length * 3 / 4);
  const out = new Uint8Array(outLen);
  let outIdx = 0;
  let buffer = 0;
  let bits = 0;
  for (let i = 0;i < cleaned.length; i += 1) {
    const val = BASE64_ALPHABET.indexOf(cleaned[i]);
    if (val < 0)
      continue;
    buffer = buffer << 6 | val;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      if (outIdx < outLen) {
        out[outIdx++] = buffer >> bits & 255;
      }
    }
  }
  return outIdx === outLen ? out : out.subarray(0, outIdx);
}
function bytesToImageDataUrl(bytes, mimeType) {
  const safeMime = mimeType && /^image\/[a-zA-Z0-9.+-]+$/.test(mimeType) ? mimeType : detectImageMime(bytes);
  return `data:${safeMime};base64,${uint8ArrayToBase64(bytes)}`;
}
function parseImageDataUrl(dataUrl) {
  if (typeof dataUrl !== "string")
    return null;
  const match = dataUrl.match(IMAGE_DATA_URL_RE);
  if (!match)
    return null;
  return {
    mimeType: match[1].toLowerCase(),
    bytes: base64ToUint8Array(match[2])
  };
}
function isSafeImageDataUrl(value) {
  return typeof value === "string" && IMAGE_DATA_URL_RE.test(value);
}
function detectImageMime(bytes) {
  if (bytes.length >= 8 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) {
    return "image/jpeg";
  }
  if (bytes.length >= 12 && bytes[0] === 82 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 70 && bytes[8] === 87 && bytes[9] === 69 && bytes[10] === 66 && bytes[11] === 80) {
    return "image/webp";
  }
  if (bytes.length >= 4 && bytes[0] === 71 && bytes[1] === 73 && bytes[2] === 70) {
    return "image/gif";
  }
  return "image/png";
}
function extFromMime(mimeType) {
  if (mimeType.includes("jpeg") || mimeType.includes("jpg"))
    return "jpg";
  if (mimeType.includes("webp"))
    return "webp";
  if (mimeType.includes("gif"))
    return "gif";
  if (mimeType.includes("avif"))
    return "avif";
  return "png";
}
function slugifyFilename(name) {
  const cleaned = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return cleaned || "persona";
}
function buildExportFilename(personaName, format) {
  const slug = slugifyFilename(personaName);
  return format === "card_v2" ? `${slug}.persona-card.json` : `${slug}.lumiverse-persona.json`;
}
function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function asString(value, fallback = "") {
  return typeof value === "string" ? value : fallback;
}
function deepCloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}
function stripReservedPersonaMetadataKeys(metadata) {
  const out = {};
  for (const [k, v] of Object.entries(metadata)) {
    if (k === "addons" || k === "attached_global_addons" || k === "avatar_crop_image_id" || k === "original_image_id" || k === "persona_studio") {
      continue;
    }
    out[k] = deepCloneJson(v);
  }
  return out;
}
function formatPronounsSummary(fields) {
  const parts = [
    asString(fields.subjective_pronoun).trim(),
    asString(fields.objective_pronoun).trim(),
    asString(fields.possessive_pronoun).trim(),
    asString(fields.possessive_pronoun_standalone).trim(),
    asString(fields.reflexive_pronoun).trim()
  ].filter(Boolean);
  return parts.join("/");
}
function buildCharacterDescriptionFromPersona(persona, localAddons, attachedGlobalAddons, includeAddons = "all") {
  const sections = [];
  const metaLines = [];
  if (persona.title.trim())
    metaLines.push(`Title: ${persona.title.trim()}`);
  const pronouns = formatPronounsSummary(persona);
  if (pronouns)
    metaLines.push(`Pronouns: ${pronouns}`);
  if (metaLines.length > 0)
    sections.push(metaLines.join(`
`));
  if (persona.description.trim()) {
    sections.push(persona.description.trim());
  }
  if (includeAddons !== "none") {
    const combined = [];
    for (const a of localAddons) {
      combined.push({
        label: a.label || a.id,
        content: a.content ?? "",
        enabled: a.enabled !== false,
        sortOrder: typeof a.sort_order === "number" ? a.sort_order : combined.length,
        outlet: a.outlet_name ?? null,
        isGlobal: false
      });
    }
    for (const g of attachedGlobalAddons) {
      combined.push({
        label: g.label || g.originalId,
        content: g.content ?? "",
        enabled: g.enabled !== false,
        sortOrder: typeof g.sort_order === "number" ? g.sort_order : 1000 + combined.length,
        outlet: null,
        isGlobal: true
      });
    }
    combined.sort((a, b) => a.sortOrder - b.sortOrder);
    const addonBlocks = [];
    for (const addon of combined) {
      if (includeAddons === "enabled" && !addon.enabled)
        continue;
      if (!addon.content.trim() && !addon.label.trim())
        continue;
      const tags = [];
      if (addon.isGlobal)
        tags.push("global");
      if (addon.outlet)
        tags.push(`outlet: ${addon.outlet}`);
      if (!addon.enabled)
        tags.push("disabled");
      const suffix = tags.length > 0 ? ` (${tags.join(", ")})` : "";
      const heading = `### ${addon.label.trim() || "Add-On"}${suffix}`;
      addonBlocks.push(addon.content.trim() ? `${heading}
${addon.content.trim()}` : heading);
    }
    if (addonBlocks.length > 0) {
      sections.push(`## Add-Ons

${addonBlocks.join(`

`)}`);
    }
  }
  return sections.join(`

`).trim();
}
function buildCardCreatorNotes(bundle) {
  const parts = ["Exported from Persona Studio."];
  const counts = [];
  if (bundle.localAddons.length > 0)
    counts.push(`${bundle.localAddons.length} local add-on${bundle.localAddons.length === 1 ? "" : "s"}`);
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
function buildCharacterCardFromBundle(bundle, options) {
  const includeAddons = options?.includeAddonsInDescription ?? "all";
  const description = buildCharacterDescriptionFromPersona(bundle.persona, bundle.localAddons, bundle.attachedGlobalAddons, includeAddons);
  const tags = ["persona", "persona-studio"];
  if (bundle.persona.folder.trim())
    tags.push(bundle.persona.folder.trim());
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
        persona_studio: bundle
      }
    }
  };
}
function buildLumiversePersonaExportFromBundle(bundle) {
  const localAddonsMeta = bundle.localAddons.map((a) => ({
    id: a.id,
    label: a.label,
    content: a.content,
    enabled: a.enabled,
    sort_order: a.sort_order,
    ...a.outlet_name !== undefined ? { outlet_name: a.outlet_name } : {}
  }));
  const globalAddonsMeta = bundle.attachedGlobalAddons.map((g) => ({
    id: g.originalId,
    enabled: g.enabled
  }));
  const metadata = {
    ...stripReservedPersonaMetadataKeys(bundle.persona.metadataExtras),
    addons: localAddonsMeta,
    attached_global_addons: globalAddonsMeta,
    persona_studio: bundle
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
        metadata
      }
    ]
  };
}
function getNonEmptyExtraCardFields(card) {
  const candidates = [
    { key: "personality", label: "Personality", value: card.personality },
    { key: "scenario", label: "Scenario", value: card.scenario },
    { key: "mes_example", label: "Example Dialogue", value: card.mes_example },
    { key: "first_mes", label: "First Message", value: card.first_mes },
    { key: "system_prompt", label: "System Prompt", value: card.system_prompt },
    { key: "post_history_instructions", label: "Post-History Instructions", value: card.post_history_instructions }
  ];
  return candidates.filter((c) => c.value.trim().length > 0);
}
function buildPersonaFromCharacterCard(card, mode = "description") {
  const extras = getNonEmptyExtraCardFields(card);
  const localAddons = [];
  const descParts = [];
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
        sort_order: idx
      });
    });
  } else {
    for (const field of extras) {
      descParts.push(`### ${field.label}
${field.value.trim()}`);
    }
  }
  return {
    name: card.name.trim() || "Imported Persona",
    description: descParts.join(`

`).trim(),
    localAddons
  };
}
function normalizeCardFields(raw) {
  const alt = Array.isArray(raw.alternate_greetings) ? raw.alternate_greetings.filter((s) => typeof s === "string") : [];
  const tags = Array.isArray(raw.tags) ? raw.tags.filter((s) => typeof s === "string" && s.trim().length > 0) : [];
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
    creator: asString(raw.creator)
  };
}
function normalizePortableBundle(raw) {
  if (!isRecord(raw))
    return null;
  if (raw.format !== PERSONA_PORTABLE_FORMAT)
    return null;
  const p = isRecord(raw.persona) ? raw.persona : null;
  if (!p || typeof p.name !== "string" || !p.name.trim())
    return null;
  const images = {};
  if (isRecord(raw.images)) {
    for (const [key, val] of Object.entries(raw.images)) {
      if (!isRecord(val))
        continue;
      if (!isSafeImageDataUrl(val.dataUrl))
        continue;
      const mimeType = asString(val.mimeType, "image/png");
      images[key] = {
        dataUrl: val.dataUrl,
        filename: asString(val.filename, `${key}.${extFromMime(mimeType)}`),
        mimeType
      };
    }
  }
  const localAddons = [];
  if (Array.isArray(raw.localAddons)) {
    for (const item of raw.localAddons) {
      if (!isRecord(item) || typeof item.id !== "string" || !item.id)
        continue;
      localAddons.push({
        id: item.id,
        label: asString(item.label, item.id).trim() || item.id,
        content: asString(item.content),
        enabled: item.enabled !== false,
        sort_order: typeof item.sort_order === "number" ? item.sort_order : localAddons.length,
        ...item.outlet_name === null || typeof item.outlet_name === "string" ? { outlet_name: item.outlet_name } : {},
        avatarImageKey: typeof item.avatarImageKey === "string" ? item.avatarImageKey : null,
        avatarCropImageKey: typeof item.avatarCropImageKey === "string" ? item.avatarCropImageKey : null
      });
    }
  }
  const attachedGlobalAddons = [];
  if (Array.isArray(raw.attachedGlobalAddons)) {
    for (const item of raw.attachedGlobalAddons) {
      if (!isRecord(item))
        continue;
      const originalId = asString(item.originalId || item.id);
      if (!originalId)
        continue;
      attachedGlobalAddons.push({
        originalId,
        label: asString(item.label, originalId).trim() || originalId,
        content: asString(item.content),
        enabled: item.enabled !== false,
        sort_order: typeof item.sort_order === "number" ? item.sort_order : attachedGlobalAddons.length,
        metadata: isRecord(item.metadata) ? deepCloneJson(item.metadata) : {},
        avatarImageKey: typeof item.avatarImageKey === "string" ? item.avatarImageKey : null,
        avatarCropImageKey: typeof item.avatarCropImageKey === "string" ? item.avatarCropImageKey : null
      });
    }
  }
  let studioData;
  if (isRecord(raw.studioData)) {
    const empty = createEmptyPersonaData();
    const sd = raw.studioData;
    const rawStyle = isRecord(sd.messageStyle) ? sd.messageStyle : {};
    const rawBox = isRecord(rawStyle.boxBuilder) ? rawStyle.boxBuilder : undefined;
    const rawExprCfg = isRecord(sd.expressionConfig) ? sd.expressionConfig : {};
    const baseCfg = createDefaultExpressionConfig();
    const styleMode = rawStyle.styleMode === "box_studio" ? "box_studio" : "custom_css";
    const sigPos = rawStyle.signaturePosition === "message_body_after" || rawStyle.signaturePosition === "message_body_before" ? rawStyle.signaturePosition : "message_footer";
    studioData = {
      gallery: Array.isArray(sd.gallery) ? sd.gallery.filter((g) => isRecord(g) && typeof g.imageKey === "string") : [],
      altAvatars: Array.isArray(sd.altAvatars) ? sd.altAvatars.filter((a) => isRecord(a) && typeof a.imageKey === "string") : [],
      defaultAltAvatarId: typeof sd.defaultAltAvatarId === "string" ? sd.defaultAltAvatarId : null,
      expressions: Array.isArray(sd.expressions) ? sd.expressions.filter((e) => isRecord(e) && typeof e.imageKey === "string") : [],
      expressionConfig: {
        ...baseCfg,
        ...rawExprCfg,
        mode: rawExprCfg.mode === "sidecar" || rawExprCfg.mode === "council" ? rawExprCfg.mode : "manual",
        displayMode: rawExprCfg.displayMode === "avatar_only" || rawExprCfg.displayMode === "portrait_only" ? rawExprCfg.displayMode : "both",
        portraitPosition: {
          x: Number(rawExprCfg.portraitPosition?.x ?? baseCfg.portraitPosition.x),
          y: Number(rawExprCfg.portraitPosition?.y ?? baseCfg.portraitPosition.y)
        },
        portraitSize: {
          width: Number(rawExprCfg.portraitSize?.width) || baseCfg.portraitSize.width,
          height: Number(rawExprCfg.portraitSize?.height) || baseCfg.portraitSize.height
        }
      },
      addonFolders: Array.isArray(sd.addonFolders) ? sd.addonFolders.filter((f) => isRecord(f) && typeof f.id === "string" && typeof f.name === "string") : [],
      addonFolderAssignments: isRecord(sd.addonFolderAssignments) ? Object.fromEntries(Object.entries(sd.addonFolderAssignments).filter((entry) => typeof entry[1] === "string")) : {},
      regexRules: Array.isArray(sd.regexRules) ? sd.regexRules.filter((r) => isRecord(r) && typeof r.name === "string" && typeof r.findRegex === "string") : [],
      messageStyle: {
        enabled: Boolean(rawStyle.enabled),
        styleMode,
        css: sanitizeUserCss(asString(rawStyle.css)).css,
        forceImportant: rawStyle.forceImportant !== false,
        signatureHtml: asString(rawStyle.signatureHtml),
        signaturePosition: sigPos,
        boxBuilder: sanitizeBoxBuilderConfig(rawBox ?? empty.messageStyle.boxBuilder)
      }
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
      metadataExtras: isRecord(p.metadataExtras) ? stripReservedPersonaMetadataKeys(p.metadataExtras) : {}
    },
    localAddons,
    attachedGlobalAddons,
    baseAvatarImageKey: typeof raw.baseAvatarImageKey === "string" ? raw.baseAvatarImageKey : null,
    ...studioData ? { studioData } : {},
    images
  };
}
function summarizeBundleEntry(bundle) {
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
    bundle
  };
}
function parseImportedPersonaFile(rawTextOrObj) {
  let payload = rawTextOrObj;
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
  const directBundle = normalizePortableBundle(payload);
  if (directBundle) {
    return {
      kind: "persona_studio",
      formatLabel: "Persona Studio JSON",
      entries: [summarizeBundleEntry(directBundle)]
    };
  }
  if (payload.type === LUMIVERSE_PERSONAS_EXPORT_TYPE && Array.isArray(payload.personas)) {
    if (payload.version !== LUMIVERSE_PERSONAS_EXPORT_VERSION) {
      throw new Error(`Unsupported Lumiverse persona export version: ${String(payload.version)}`);
    }
    const entries = [];
    for (const rawItem of payload.personas) {
      if (!isRecord(rawItem) || typeof rawItem.name !== "string" || !rawItem.name.trim())
        continue;
      const meta = isRecord(rawItem.metadata) ? rawItem.metadata : {};
      const embedded = normalizePortableBundle(meta.persona_studio);
      if (embedded) {
        const mergedBundle = {
          ...embedded,
          persona: {
            ...embedded.persona,
            name: rawItem.name.trim(),
            title: asString(rawItem.title, embedded.persona.title),
            description: asString(rawItem.description, embedded.persona.description),
            folder: asString(rawItem.folder, embedded.persona.folder)
          }
        };
        entries.push(summarizeBundleEntry(mergedBundle));
      } else {
        const localAddons = Array.isArray(meta.addons) ? meta.addons.filter(isRecord) : [];
        const globalAddons = Array.isArray(meta.attached_global_addons) ? meta.attached_global_addons.filter(isRecord) : [];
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
            metadata: deepCloneJson(meta)
          }
        });
      }
    }
    if (entries.length === 0) {
      throw new Error("This Lumiverse persona export contains no valid personas.");
    }
    return {
      kind: "lumiverse_personas",
      formatLabel: "Lumiverse Persona Export",
      entries
    };
  }
  if ((payload.spec === "chara_card_v2" || payload.spec === "chara_card_v3") && isRecord(payload.data)) {
    const ext = isRecord(payload.data.extensions) ? payload.data.extensions : {};
    const embedded = normalizePortableBundle(ext.persona_studio);
    if (embedded) {
      return {
        kind: "persona_studio_card",
        formatLabel: "Persona Studio Card (CCv2)",
        entries: [summarizeBundleEntry(embedded)]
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
          card
        }
      ]
    };
  }
  if (typeof payload.name === "string" && payload.name.trim().length > 0 && (typeof payload.description === "string" || typeof payload.personality === "string" || typeof payload.scenario === "string" || typeof payload.first_mes === "string" || typeof payload.mes_example === "string")) {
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
          card
        }
      ]
    };
  }
  throw new Error("Unrecognized file format. Expected a Persona Studio JSON, Lumiverse Persona export, or Character Card JSON (v1/v2/v3).");
}
function remapImportedStudioData(source, uploadedImageIds, localAddonIdMap, globalAddonTargetMap) {
  const out = createEmptyPersonaData();
  let skippedImages = 0;
  let skippedRegexes = 0;
  const altIdMap = new Map;
  const folderIdMap = new Map;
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
      tags: Array.isArray(item.tags) ? item.tags.filter((t) => typeof t === "string" && t.trim().length > 0) : [],
      favorite: Boolean(item.favorite),
      createdAt: typeof item.createdAt === "number" ? item.createdAt : Date.now()
    });
  }
  for (const alt of source.altAvatars) {
    const imageId = uploadedImageIds.get(alt.imageKey);
    if (!imageId) {
      skippedImages += 1;
      continue;
    }
    const newId = `alt_${crypto.randomUUID().slice(0, 10)}`;
    if (alt.id)
      altIdMap.set(alt.id, newId);
    out.altAvatars.push({
      id: newId,
      imageId,
      label: asString(alt.label, "Alt Avatar"),
      createdAt: typeof alt.createdAt === "number" ? alt.createdAt : Date.now()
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
      ...typeof expr.displayName === "string" && expr.displayName.trim() ? { displayName: expr.displayName.trim() } : {},
      imageId,
      createdAt: typeof expr.createdAt === "number" ? expr.createdAt : Date.now()
    });
  }
  out.expressionConfig = {
    ...createDefaultExpressionConfig(),
    ...source.expressionConfig,
    portraitPosition: { ...source.expressionConfig.portraitPosition },
    portraitSize: { ...source.expressionConfig.portraitSize }
  };
  if (out.expressionConfig.fallbackLabel && !out.expressions.some((e) => e.label.toLowerCase() === out.expressionConfig.fallbackLabel.toLowerCase())) {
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
      sortOrder: typeof folder.sortOrder === "number" ? folder.sortOrder : out.addonFolders.length
    });
  }
  for (const [oldAssignKey, oldFolderId] of Object.entries(source.addonFolderAssignments)) {
    const newFolderId = folderIdMap.get(oldFolderId);
    if (!newFolderId)
      continue;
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
      updatedAt: now
    });
  }
  out.messageStyle = {
    ...source.messageStyle,
    css: sanitizeUserCss(source.messageStyle.css).css,
    boxBuilder: sanitizeBoxBuilderConfig(source.messageStyle.boxBuilder)
  };
  return { studioData: out, skippedImages, skippedRegexes };
}

// src/backend/persona-portability.ts
var pendingJsonImports = new Map;
function receiveJsonImportPart(userId, session, msg) {
  const key = JSON.stringify([userId, session]);
  const previous = pendingJsonImports.get(key);
  if (msg.index !== 0 && (!previous || previous.transferId !== msg.transferId || previous.pieces.length !== msg.index)) {
    throw new Error("Incomplete persona file transfer. Please try importing again.");
  }
  if (previous) {
    clearTimeout(previous.timer);
    pendingJsonImports.delete(key);
  }
  if (typeof msg.data !== "string" || msg.data.length > JSON_TRANSFER_PART_CHARS || msg.index >= MAX_JSON_TRANSFER_PARTS) {
    throw new Error("Invalid or oversized persona file transfer.");
  }
  const pieces = msg.index > 0 ? previous.pieces : [];
  pieces.push(msg.data);
  if (msg.last)
    return pieces.join("");
  pendingJsonImports.set(key, {
    transferId: msg.transferId,
    pieces,
    timer: setTimeout(() => pendingJsonImports.delete(key), 60000)
  });
  return null;
}
function extractPortablePersonaFields(persona) {
  const rec = persona;
  const rawMeta = persona.metadata && typeof persona.metadata === "object" ? persona.metadata : {};
  const extras = {};
  for (const [k, v] of Object.entries(rawMeta)) {
    if (k === "addons" || k === "attached_global_addons" || k === "avatar_crop_image_id" || k === "original_image_id" || k === "persona_studio") {
      continue;
    }
    extras[k] = JSON.parse(JSON.stringify(v));
  }
  return {
    name: persona.name || "Unnamed Persona",
    title: persona.title || "",
    description: persona.description || "",
    subjective_pronoun: typeof rec.subjective_pronoun === "string" ? rec.subjective_pronoun : "",
    objective_pronoun: typeof rec.objective_pronoun === "string" ? rec.objective_pronoun : "",
    possessive_pronoun: typeof rec.possessive_pronoun === "string" ? rec.possessive_pronoun : "",
    reflexive_pronoun: typeof rec.reflexive_pronoun === "string" ? rec.reflexive_pronoun : "",
    possessive_pronoun_standalone: typeof rec.possessive_pronoun_standalone === "string" ? rec.possessive_pronoun_standalone : "",
    folder: persona.folder || "",
    is_narrator: rec.is_narrator === true,
    metadataExtras: extras
  };
}
async function readImageIntoMap(spindle2, userId, imageId, images, imageIdToKey, fallbackName) {
  if (!imageId || typeof imageId !== "string")
    return { key: null, skipped: false };
  const cached = imageIdToKey.get(imageId);
  if (cached)
    return { key: cached, skipped: false };
  if (!spindle2.permissions.has("images"))
    return { key: null, skipped: true };
  try {
    const [bytes, meta] = await Promise.all([
      spindle2.images.readBinary(imageId, userId),
      spindle2.images.get(imageId, userId).catch(() => null)
    ]);
    if (!bytes || bytes.length === 0)
      return { key: null, skipped: true };
    const mimeType = meta?.mime_type || undefined;
    const dataUrl = bytesToImageDataUrl(bytes, mimeType);
    const resolvedMime = dataUrl.slice(5, dataUrl.indexOf(";")) || "image/png";
    const key = `img_${imageIdToKey.size + 1}`;
    images[key] = {
      dataUrl,
      filename: meta?.original_filename || fallbackName,
      mimeType: resolvedMime
    };
    imageIdToKey.set(imageId, key);
    return { key, skipped: false };
  } catch {
    return { key: null, skipped: true };
  }
}
async function buildPortablePersonaBundle(spindle2, userId, store, personaId, options) {
  if (!spindle2.permissions.has("personas")) {
    throw new Error('Grant the "personas" permission to export personas.');
  }
  const persona = await spindle2.personas.get(personaId, userId);
  if (!persona)
    throw new Error("Persona not found.");
  const fields = extractPortablePersonaFields(persona);
  const images = {};
  const imageIdToKey = new Map;
  let skippedImages = 0;
  const trackImage = async (imageId, fallbackName) => {
    if (!options.includeImages || typeof imageId !== "string" || !imageId)
      return null;
    const res = await readImageIntoMap(spindle2, userId, imageId, images, imageIdToKey, fallbackName);
    if (res.skipped)
      skippedImages += 1;
    return res.key;
  };
  const rawMeta = persona.metadata && typeof persona.metadata === "object" ? persona.metadata : {};
  const baseImageId = typeof persona.image_id === "string" && persona.image_id ? persona.image_id : typeof rawMeta.avatar_crop_image_id === "string" ? rawMeta.avatar_crop_image_id : null;
  const baseAvatarImageKey = await trackImage(baseImageId, `${persona.name || "persona"}-avatar.png`);
  const localAddons = [];
  if (Array.isArray(rawMeta.addons)) {
    for (const rawItem of rawMeta.addons) {
      if (!rawItem || typeof rawItem !== "object")
        continue;
      const rec = rawItem;
      if (typeof rec.id !== "string" || !rec.id)
        continue;
      const avatarImageKey = await trackImage(rec.avatar_image_id, `addon-${rec.id}.png`);
      const avatarCropImageKey = await trackImage(rec.avatar_crop_image_id, `addon-${rec.id}-crop.png`);
      localAddons.push({
        id: rec.id,
        label: typeof rec.label === "string" && rec.label.trim() ? rec.label : rec.id,
        content: typeof rec.content === "string" ? rec.content : "",
        enabled: rec.enabled !== false,
        sort_order: typeof rec.sort_order === "number" ? rec.sort_order : localAddons.length,
        ...rec.outlet_name === null || typeof rec.outlet_name === "string" ? { outlet_name: rec.outlet_name } : {},
        ...avatarImageKey ? { avatarImageKey } : {},
        ...avatarCropImageKey ? { avatarCropImageKey } : {}
      });
    }
  }
  const attachedGlobalAddons = [];
  if (Array.isArray(rawMeta.attached_global_addons)) {
    let globalMap = new Map;
    try {
      const gList = await spindle2.global_addons.list({ limit: 500, userId });
      globalMap = new Map(gList.data.map((g) => [g.id, g]));
    } catch {}
    for (const rawRef of rawMeta.attached_global_addons) {
      if (!rawRef || typeof rawRef !== "object")
        continue;
      const rec = rawRef;
      if (typeof rec.id !== "string" || !rec.id)
        continue;
      let gAddon = globalMap.get(rec.id) ?? null;
      if (!gAddon) {
        gAddon = await spindle2.global_addons.get(rec.id, userId).catch(() => null);
      }
      const avatarImageKey = await trackImage(rec.avatar_image_id, `global-addon-${rec.id}.png`);
      const avatarCropImageKey = await trackImage(rec.avatar_crop_image_id, `global-addon-${rec.id}-crop.png`);
      attachedGlobalAddons.push({
        originalId: rec.id,
        label: gAddon?.label || rec.id,
        content: gAddon?.content ?? "",
        enabled: rec.enabled !== false,
        sort_order: typeof gAddon?.sort_order === "number" ? gAddon.sort_order : attachedGlobalAddons.length,
        metadata: gAddon?.metadata && typeof gAddon.metadata === "object" ? JSON.parse(JSON.stringify(gAddon.metadata)) : {},
        ...avatarImageKey ? { avatarImageKey } : {},
        ...avatarCropImageKey ? { avatarCropImageKey } : {}
      });
    }
  }
  let studioData;
  if (options.includeStudioData) {
    const pData = store.personas[personaId] ?? createEmptyPersonaData();
    const gallery = [];
    if (options.includeImages && options.includeGalleryImages) {
      for (const item of pData.gallery) {
        const key = await trackImage(item.imageId, `${item.title || "gallery"}.png`);
        if (!key)
          continue;
        gallery.push({
          id: item.id,
          imageKey: key,
          title: item.title,
          caption: item.caption,
          tags: [...item.tags],
          favorite: item.favorite,
          createdAt: item.createdAt
        });
      }
    }
    const altAvatars = [];
    if (options.includeImages) {
      for (const alt of pData.altAvatars) {
        const key = await trackImage(alt.imageId, `${alt.label || "alt-avatar"}.png`);
        if (!key)
          continue;
        altAvatars.push({
          id: alt.id,
          imageKey: key,
          label: alt.label,
          createdAt: alt.createdAt
        });
      }
    }
    const expressions = [];
    if (options.includeImages) {
      for (const expr of pData.expressions) {
        const key = await trackImage(expr.imageId, `${expr.label || "expression"}.png`);
        if (!key)
          continue;
        expressions.push({
          id: expr.id,
          imageKey: key,
          label: expr.label,
          ...expr.displayName ? { displayName: expr.displayName } : {},
          createdAt: expr.createdAt
        });
      }
    }
    studioData = {
      gallery,
      altAvatars,
      defaultAltAvatarId: pData.defaultAltAvatarId && altAvatars.some((a) => a.id === pData.defaultAltAvatarId) ? pData.defaultAltAvatarId : null,
      expressions,
      expressionConfig: JSON.parse(JSON.stringify(pData.expressionConfig)),
      addonFolders: JSON.parse(JSON.stringify(pData.addonFolders)),
      addonFolderAssignments: { ...pData.addonFolderAssignments },
      regexRules: JSON.parse(JSON.stringify(pData.regexRules)),
      messageStyle: JSON.parse(JSON.stringify(pData.messageStyle))
    };
  }
  return {
    bundle: {
      format: PERSONA_PORTABLE_FORMAT,
      version: PERSONA_PORTABLE_VERSION,
      exportedAt: Date.now(),
      persona: fields,
      localAddons,
      attachedGlobalAddons,
      baseAvatarImageKey,
      ...studioData ? { studioData } : {},
      images
    },
    skippedImages
  };
}
async function buildPersonaExportPayload(spindle2, userId, store, personaId, options) {
  const { bundle, skippedImages } = await buildPortablePersonaBundle(spindle2, userId, store, personaId, {
    includeImages: options.includeImages,
    includeGalleryImages: options.includeGalleryImages,
    includeStudioData: options.includeStudioData
  });
  const payload = options.format === "lumiverse_persona" ? buildLumiversePersonaExportFromBundle(bundle) : buildCharacterCardFromBundle(bundle, {
    includeAddonsInDescription: options.includeAddonsInDescription
  });
  const json = JSON.stringify(payload, null, 2);
  const filename = buildExportFilename(bundle.persona.name, options.format);
  const bits = [];
  if (bundle.localAddons.length > 0)
    bits.push(`${bundle.localAddons.length} local add-on(s)`);
  if (bundle.attachedGlobalAddons.length > 0)
    bits.push(`${bundle.attachedGlobalAddons.length} global add-on(s)`);
  if (bundle.studioData?.addonFolders.length)
    bits.push(`${bundle.studioData.addonFolders.length} folder(s)`);
  if (bundle.studioData?.regexRules.length)
    bits.push(`${bundle.studioData.regexRules.length} regex(es)`);
  const imgCount = Object.keys(bundle.images).length;
  if (imgCount > 0)
    bits.push(`${imgCount} image(s)`);
  if (skippedImages > 0)
    bits.push(`${skippedImages} image(s) skipped`);
  const summary = `Exported "${bundle.persona.name}"` + (bits.length > 0 ? ` (${bits.join(", ")})` : "") + ".";
  return {
    filename,
    mimeType: "application/json",
    json,
    summary
  };
}
async function exportPersonaToCharacterLibrary(spindle2, userId, store, personaId, options) {
  if (!spindle2.permissions.has("personas")) {
    throw new Error('Grant the "personas" permission to read personas.');
  }
  if (!spindle2.permissions.has("characters")) {
    throw new Error('Grant the "characters" permission to save a persona as a character card.');
  }
  const { bundle } = await buildPortablePersonaBundle(spindle2, userId, store, personaId, {
    includeImages: options.includeAvatar,
    includeGalleryImages: false,
    includeStudioData: true
  });
  const description = buildCharacterDescriptionFromPersona(bundle.persona, bundle.localAddons, bundle.attachedGlobalAddons, options.includeAddonsInDescription);
  const tags = ["persona", "persona-studio"];
  if (bundle.persona.folder.trim())
    tags.push(bundle.persona.folder.trim());
  const lightBundle = {
    ...bundle,
    baseAvatarImageKey: null,
    images: {},
    studioData: bundle.studioData ? { ...bundle.studioData, gallery: [], altAvatars: [], defaultAltAvatarId: null, expressions: [] } : undefined
  };
  const created = await spindle2.characters.create({
    name: bundle.persona.name,
    description,
    tags,
    creator: "Persona Studio",
    creator_notes: `Converted from persona "${bundle.persona.name}" by Persona Studio.`,
    extensions: {
      persona_studio: lightBundle
    }
  }, userId);
  let avatarCopied = false;
  if (options.includeAvatar && bundle.baseAvatarImageKey) {
    const asset = bundle.images[bundle.baseAvatarImageKey];
    const parsed = asset ? parseImageDataUrl(asset.dataUrl) : null;
    if (parsed && parsed.bytes.length > 0) {
      try {
        await spindle2.characters.setAvatar(created.id, {
          data: parsed.bytes,
          filename: asset.filename || `${bundle.persona.name}.png`,
          mime_type: parsed.mimeType
        }, userId);
        avatarCopied = true;
      } catch {}
    }
  }
  return {
    character: created,
    summary: `Saved "${created.name}" to your Character Library` + (avatarCopied ? " with avatar." : ".")
  };
}
function characterDtoToParsedCard(c) {
  return {
    name: c.name || "Imported Persona",
    description: c.description || "",
    personality: c.personality || "",
    scenario: c.scenario || "",
    first_mes: c.first_mes || "",
    mes_example: c.mes_example || "",
    creator_notes: c.creator_notes || "",
    system_prompt: c.system_prompt || "",
    post_history_instructions: c.post_history_instructions || "",
    alternate_greetings: Array.isArray(c.alternate_greetings) ? c.alternate_greetings : [],
    tags: Array.isArray(c.tags) ? c.tags : [],
    creator: c.creator || ""
  };
}
async function listCharactersForImport(spindle2, userId) {
  if (!spindle2.permissions.has("characters")) {
    throw new Error('Grant the "characters" permission to browse character cards.');
  }
  const res = await spindle2.characters.list({ limit: 200, userId });
  return res.data.map((c) => {
    const card = characterDtoToParsedCard(c);
    const preview = (c.description || c.personality || "").replace(/\s+/g, " ").trim().slice(0, 120);
    return {
      id: c.id,
      name: c.name || "Unnamed Character",
      tags: Array.isArray(c.tags) ? c.tags : [],
      hasAvatar: Boolean(c.image_id),
      descriptionPreview: preview,
      extraFields: getNonEmptyExtraCardFields(card).map((f) => f.label)
    };
  });
}
async function uploadEmbeddedImages(spindle2, userId, images, enabled) {
  const uploaded = new Map;
  const entries = Object.entries(images);
  if (entries.length === 0)
    return { uploaded, skipped: 0 };
  if (!enabled || !spindle2.permissions.has("images")) {
    return { uploaded, skipped: entries.length };
  }
  let skipped = 0;
  for (const [key, asset] of entries) {
    try {
      const img = await spindle2.images.uploadFromDataUrl(asset.dataUrl, {
        originalFilename: asset.filename || `${key}.png`,
        userId
      });
      uploaded.set(key, img.id);
    } catch {
      skipped += 1;
    }
  }
  return { uploaded, skipped };
}
async function importPortableBundle(spindle2, storeManager, userId, bundle, options) {
  const { uploaded, skipped: uploadSkipped } = await uploadEmbeddedImages(spindle2, userId, bundle.images, options.importImages);
  const localAddonIdMap = new Map;
  const nextLocalAddons = [];
  bundle.localAddons.forEach((addon, idx) => {
    const newId = `addon_${crypto.randomUUID().slice(0, 10)}`;
    localAddonIdMap.set(addon.id, newId);
    const avatarId = addon.avatarImageKey ? uploaded.get(addon.avatarImageKey) : undefined;
    const cropId = addon.avatarCropImageKey ? uploaded.get(addon.avatarCropImageKey) : undefined;
    nextLocalAddons.push({
      id: newId,
      label: addon.label,
      content: addon.content,
      enabled: addon.enabled,
      sort_order: typeof addon.sort_order === "number" ? addon.sort_order : idx,
      ...addon.outlet_name !== undefined ? { outlet_name: addon.outlet_name } : {},
      ...avatarId ? { avatar_image_id: avatarId } : {},
      ...cropId ? { avatar_crop_image_id: cropId } : {}
    });
  });
  let existingGlobals = [];
  try {
    const gRes = await spindle2.global_addons.list({ limit: 500, userId });
    existingGlobals = gRes.data;
  } catch {
    existingGlobals = [];
  }
  const globalTargetMap = new Map;
  const nextAttachedGlobals = [];
  let linkedGlobalCount = 0;
  let convertedGlobalCount = 0;
  for (const g of bundle.attachedGlobalAddons) {
    const matched = existingGlobals.find((ex) => ex.id === g.originalId) ?? existingGlobals.find((ex) => ex.label.trim().toLowerCase() === g.label.trim().toLowerCase() && (ex.content ?? "") === (g.content ?? ""));
    const avatarId = g.avatarImageKey ? uploaded.get(g.avatarImageKey) : undefined;
    const cropId = g.avatarCropImageKey ? uploaded.get(g.avatarCropImageKey) : undefined;
    if (matched) {
      nextAttachedGlobals.push({
        id: matched.id,
        enabled: g.enabled,
        ...avatarId ? { avatar_image_id: avatarId } : {},
        ...cropId ? { avatar_crop_image_id: cropId } : {}
      });
      globalTargetMap.set(g.originalId, { kind: "global", id: matched.id });
      linkedGlobalCount += 1;
    } else {
      const fallbackLocalId = `addon_${crypto.randomUUID().slice(0, 10)}`;
      nextLocalAddons.push({
        id: fallbackLocalId,
        label: g.label,
        content: g.content,
        enabled: g.enabled,
        sort_order: nextLocalAddons.length,
        ...avatarId ? { avatar_image_id: avatarId } : {},
        ...cropId ? { avatar_crop_image_id: cropId } : {}
      });
      globalTargetMap.set(g.originalId, { kind: "local", id: fallbackLocalId });
      convertedGlobalCount += 1;
    }
  }
  const metadata = {
    ...bundle.persona.metadataExtras,
    addons: nextLocalAddons,
    ...nextAttachedGlobals.length > 0 ? { attached_global_addons: nextAttachedGlobals } : {}
  };
  const createInput = {
    name: bundle.persona.name,
    title: bundle.persona.title,
    description: bundle.persona.description,
    folder: bundle.persona.folder,
    is_default: false,
    metadata
  };
  const extInput = createInput;
  if (bundle.persona.subjective_pronoun)
    extInput.subjective_pronoun = bundle.persona.subjective_pronoun;
  if (bundle.persona.objective_pronoun)
    extInput.objective_pronoun = bundle.persona.objective_pronoun;
  if (bundle.persona.possessive_pronoun)
    extInput.possessive_pronoun = bundle.persona.possessive_pronoun;
  if (bundle.persona.reflexive_pronoun)
    extInput.reflexive_pronoun = bundle.persona.reflexive_pronoun;
  if (bundle.persona.possessive_pronoun_standalone) {
    extInput.possessive_pronoun_standalone = bundle.persona.possessive_pronoun_standalone;
  }
  if (bundle.persona.is_narrator)
    extInput.is_narrator = true;
  const created = await spindle2.personas.create(createInput, userId);
  let skippedRegexes = 0;
  let baseAvatarAsAlt = false;
  let skippedStudioImages = 0;
  await storeManager.mutate(userId, (store) => {
    const baseData = options.importStudioData && bundle.studioData ? (() => {
      const remapped = remapImportedStudioData(bundle.studioData, uploaded, localAddonIdMap, globalTargetMap);
      skippedRegexes = remapped.skippedRegexes;
      skippedStudioImages = remapped.skippedImages;
      return remapped.studioData;
    })() : createEmptyPersonaData();
    const baseUploadedId = bundle.baseAvatarImageKey ? uploaded.get(bundle.baseAvatarImageKey) : undefined;
    if (baseUploadedId) {
      const alreadyAlt = baseData.altAvatars.find((a) => a.imageId === baseUploadedId);
      if (alreadyAlt) {
        if (!baseData.defaultAltAvatarId)
          baseData.defaultAltAvatarId = alreadyAlt.id;
      } else {
        const altId = `alt_${crypto.randomUUID().slice(0, 10)}`;
        baseData.altAvatars.unshift({
          id: altId,
          imageId: baseUploadedId,
          label: "Imported Avatar",
          createdAt: Date.now()
        });
        if (!baseData.defaultAltAvatarId) {
          baseData.defaultAltAvatarId = altId;
        }
      }
      baseAvatarAsAlt = true;
    }
    store.personas[created.id] = baseData;
  });
  if (options.switchToImported) {
    await spindle2.personas.switchActive(created.id, userId).catch(() => {});
  }
  const notes = [];
  if (nextLocalAddons.length > 0)
    notes.push(`${nextLocalAddons.length} add-on(s)`);
  if (linkedGlobalCount > 0)
    notes.push(`${linkedGlobalCount} global add-on(s) linked`);
  if (convertedGlobalCount > 0)
    notes.push(`${convertedGlobalCount} global add-on(s) imported as local`);
  if (options.importStudioData && bundle.studioData) {
    if (bundle.studioData.addonFolders.length > 0)
      notes.push(`${bundle.studioData.addonFolders.length} folder(s)`);
    const savedRegexes = bundle.studioData.regexRules.length - skippedRegexes;
    if (savedRegexes > 0)
      notes.push(`${savedRegexes} regex(es)`);
    if (bundle.studioData.messageStyle.enabled)
      notes.push("message style");
  }
  if (uploaded.size > 0)
    notes.push(`${uploaded.size} image(s)`);
  if (baseAvatarAsAlt)
    notes.push("avatar set as default alt");
  if (uploadSkipped > 0 || skippedStudioImages > 0) {
    notes.push(`${Math.max(uploadSkipped, skippedStudioImages)} image(s) skipped`);
  }
  if (skippedRegexes > 0)
    notes.push(`${skippedRegexes} invalid regex(es) skipped`);
  return {
    persona: created,
    summary: `Imported "${created.name}"` + (notes.length > 0 ? ` (${notes.join(", ")})` : "") + "."
  };
}
async function importRawLumiversePersona(spindle2, userId, item, switchToImported) {
  const rawMeta = item.metadata && typeof item.metadata === "object" ? item.metadata : {};
  const sanitizedMeta = {};
  for (const [k, v] of Object.entries(rawMeta)) {
    if (k === "avatar_crop_image_id" || k === "original_image_id" || k === "persona_studio")
      continue;
    sanitizedMeta[k] = JSON.parse(JSON.stringify(v));
  }
  const createInput = {
    name: item.name,
    title: item.title ?? "",
    description: item.description ?? "",
    folder: item.folder ?? "",
    is_default: false,
    metadata: sanitizedMeta
  };
  const extInput = createInput;
  if (item.subjective_pronoun)
    extInput.subjective_pronoun = item.subjective_pronoun;
  if (item.objective_pronoun)
    extInput.objective_pronoun = item.objective_pronoun;
  if (item.possessive_pronoun)
    extInput.possessive_pronoun = item.possessive_pronoun;
  if (item.reflexive_pronoun)
    extInput.reflexive_pronoun = item.reflexive_pronoun;
  if (item.possessive_pronoun_standalone) {
    extInput.possessive_pronoun_standalone = item.possessive_pronoun_standalone;
  }
  if (item.is_narrator)
    extInput.is_narrator = true;
  const created = await spindle2.personas.create(createInput, userId);
  if (switchToImported) {
    await spindle2.personas.switchActive(created.id, userId).catch(() => {});
  }
  const addonCount = Array.isArray(sanitizedMeta.addons) ? sanitizedMeta.addons.length : 0;
  return {
    persona: created,
    summary: `Imported "${created.name}"` + (addonCount > 0 ? ` (${addonCount} local add-on(s))` : "") + "."
  };
}
async function importFromParsedCard(spindle2, storeManager, userId, card, options) {
  const converted = buildPersonaFromCharacterCard(card, options.cardFieldMode);
  const metadata = {};
  if (converted.localAddons.length > 0) {
    metadata.addons = converted.localAddons;
  }
  const created = await spindle2.personas.create({
    name: converted.name,
    title: "",
    description: converted.description,
    is_default: false,
    metadata
  }, userId);
  let copiedAvatar = false;
  if (options.avatarImageId && spindle2.permissions.has("images")) {
    try {
      const [bytes, meta] = await Promise.all([
        spindle2.images.readBinary(options.avatarImageId, userId),
        spindle2.images.get(options.avatarImageId, userId).catch(() => null)
      ]);
      if (bytes && bytes.length > 0) {
        const dataUrl = bytesToImageDataUrl(bytes, meta?.mime_type || undefined);
        const uploaded = await spindle2.images.uploadFromDataUrl(dataUrl, {
          originalFilename: meta?.original_filename || `${converted.name}-avatar.png`,
          userId
        });
        await storeManager.mutate(userId, (s) => {
          const data = createEmptyPersonaData();
          const altId = `alt_${crypto.randomUUID().slice(0, 10)}`;
          data.altAvatars.push({
            id: altId,
            imageId: uploaded.id,
            label: "Character Avatar",
            createdAt: Date.now()
          });
          data.defaultAltAvatarId = altId;
          s.personas[created.id] = data;
        });
        copiedAvatar = true;
      }
    } catch {}
  }
  if (options.switchToImported) {
    await spindle2.personas.switchActive(created.id, userId).catch(() => {});
  }
  const bits = [];
  if (converted.localAddons.length > 0) {
    bits.push(`${converted.localAddons.length} card field(s) saved as add-ons`);
  } else if (getNonEmptyExtraCardFields(card).length > 0) {
    bits.push("card fields merged into Description");
  }
  if (copiedAvatar)
    bits.push("avatar set as default alt");
  return {
    persona: created,
    summary: `Converted card "${created.name}" to persona` + (bits.length > 0 ? ` (${bits.join(", ")})` : "") + "."
  };
}
async function importPersonaJsonText(spindle2, storeManager, userId, jsonText, options) {
  if (!spindle2.permissions.has("personas")) {
    throw new Error('Grant the "personas" permission to import personas.');
  }
  const parsed = parseImportedPersonaFile(jsonText);
  const createdIds = [];
  const summaries = [];
  for (let i = 0;i < parsed.entries.length; i += 1) {
    const entry = parsed.entries[i];
    const shouldSwitch = options.switchToImported && i === parsed.entries.length - 1;
    if (entry.kind === "bundle" && entry.bundle) {
      const res = await importPortableBundle(spindle2, storeManager, userId, entry.bundle, {
        importImages: options.importImages,
        importStudioData: options.importStudioData,
        switchToImported: shouldSwitch
      });
      createdIds.push(res.persona.id);
      summaries.push(res.summary);
    } else if (entry.kind === "lumiverse_raw" && entry.lumiverseRaw) {
      const res = await importRawLumiversePersona(spindle2, userId, entry.lumiverseRaw, shouldSwitch);
      createdIds.push(res.persona.id);
      summaries.push(res.summary);
    } else if (entry.kind === "character_card" && entry.card) {
      const res = await importFromParsedCard(spindle2, storeManager, userId, entry.card, {
        cardFieldMode: options.cardFieldMode,
        switchToImported: shouldSwitch
      });
      createdIds.push(res.persona.id);
      summaries.push(res.summary);
    }
  }
  return {
    createdPersonaIds: createdIds,
    summary: summaries.length === 1 ? summaries[0] : `Imported ${createdIds.length} personas from ${parsed.formatLabel}.`
  };
}
async function importPersonaFromCharacterLibrary(spindle2, storeManager, userId, characterId, options) {
  if (!spindle2.permissions.has("personas")) {
    throw new Error('Grant the "personas" permission to create personas.');
  }
  if (!spindle2.permissions.has("characters")) {
    throw new Error('Grant the "characters" permission to read character cards.');
  }
  const character = await spindle2.characters.get(characterId, userId);
  if (!character)
    throw new Error("Character card not found.");
  const ext = character.extensions && typeof character.extensions === "object" ? character.extensions : {};
  if (ext.persona_studio) {
    try {
      const parsed = parseImportedPersonaFile(JSON.stringify({ spec: "chara_card_v2", spec_version: "2.0", data: { ...character, extensions: ext } }));
      if (parsed.entries[0]?.kind === "bundle" && parsed.entries[0].bundle) {
        const res2 = await importPortableBundle(spindle2, storeManager, userId, parsed.entries[0].bundle, {
          importImages: false,
          importStudioData: true,
          switchToImported: options.switchToImported
        });
        if (options.importAvatar && character.image_id && spindle2.permissions.has("images")) {
          try {
            const [bytes, meta] = await Promise.all([
              spindle2.images.readBinary(character.image_id, userId),
              spindle2.images.get(character.image_id, userId).catch(() => null)
            ]);
            if (bytes && bytes.length > 0) {
              const dataUrl = bytesToImageDataUrl(bytes, meta?.mime_type || undefined);
              const uploaded = await spindle2.images.uploadFromDataUrl(dataUrl, {
                originalFilename: meta?.original_filename || `${res2.persona.name}-avatar.png`,
                userId
              });
              await storeManager.mutate(userId, (s) => {
                const data = s.personas[res2.persona.id] ?? createEmptyPersonaData();
                const altId = `alt_${crypto.randomUUID().slice(0, 10)}`;
                data.altAvatars.unshift({
                  id: altId,
                  imageId: uploaded.id,
                  label: "Character Avatar",
                  createdAt: Date.now()
                });
                data.defaultAltAvatarId = altId;
                s.personas[res2.persona.id] = data;
              });
            }
          } catch {}
        }
        return { createdPersonaId: res2.persona.id, summary: res2.summary };
      }
    } catch {}
  }
  const card = characterDtoToParsedCard(character);
  const res = await importFromParsedCard(spindle2, storeManager, userId, card, {
    cardFieldMode: options.cardFieldMode,
    switchToImported: options.switchToImported,
    avatarImageId: options.importAvatar ? character.image_id : null
  });
  return { createdPersonaId: res.persona.id, summary: res.summary };
}

// src/backend/lumiagent-phoneline.ts
var LUMIAGENT_PROBE_ENDPOINT = "lumiagent.phoneline_probe";
var PHONELINE_ENDPOINT = "phoneline";
var OPTIONAL_PHONELINE_PERMISSIONS = [
  "personas",
  "chats",
  "regex_scripts"
];
var KNOWN_SURFACE_IDS = new Set([
  "persona_studio.styles",
  "persona_studio.regexes",
  "persona_studio.addon_folders",
  "persona_studio.expressions",
  "persona_studio.gallery",
  "persona_studio.docs"
]);
var READ_ONLY_FIELDS_BY_SURFACE = {
  "persona_studio.styles": new Set(["personaId"]),
  "persona_studio.regexes": new Set(["personaId", "ruleId", "sourceScriptId"]),
  "persona_studio.addon_folders": new Set([
    "bucketId",
    "folderId",
    "availableAddons",
    "unassignedAddonKeys"
  ]),
  "persona_studio.expressions": new Set(["personaId", "expressionId", "imageId"]),
  "persona_studio.gallery": new Set(["personaId", "itemId", "avatarId", "imageId"]),
  "persona_studio.docs": new Set(["id", "title", "content"])
};
var VALID_PLACEMENTS = [
  "user_input",
  "ai_output",
  "world_info",
  "reasoning",
  "memory"
];
var VALID_TARGETS = ["prompt", "response", "display"];
function parseRegexTargets(input) {
  const values = Array.isArray(input) ? input : [input];
  const targets = new Set;
  for (const value of values) {
    if (typeof value !== "string")
      return null;
    const target = value.trim().toLowerCase();
    if (!VALID_TARGETS.includes(target))
      return null;
    targets.add(target);
  }
  if (!targets.size)
    return null;
  return targets.size === 1 ? [...targets][0] : [...targets];
}
var VALID_MACRO_MODES = [
  "none",
  "find",
  "raw",
  "escaped",
  "after"
];
var VALID_EXPRESSION_MODES = [
  "manual",
  "sidecar",
  "council"
];
var VALID_DISPLAY_MODES = [
  "both",
  "avatar_only",
  "portrait_only"
];
var VALID_SIGNATURE_POSITIONS = [
  "message_footer",
  "message_body_after",
  "message_body_before"
];
function buildManifest(extensionVersion) {
  return {
    extension: {
      id: "persona_studio",
      name: "Persona Studio",
      version: extensionVersion
    },
    surfaces: [
      {
        id: "persona_studio.styles",
        label: "Persona User-Message Styles & Signatures",
        scope: "global",
        description: 'Per-persona Box Studio visual boxes or custom CSS overrides (scoped strictly to user messages) and HTML signatures. Item ID is "<personaId>". Fields: enabled (bool), forceImportant (bool), styleMode ("box_studio" | "custom_css"), boxPreset (preset ID), boxBuilder (object), css (string), signatureHtml (string), signaturePosition ("message_footer" | "message_body_after" | "message_body_before"). Read persona_studio.docs before editing.'
      },
      {
        id: "persona_studio.regexes",
        label: "Persona-Attached Regex Rules",
        scope: "global",
        description: 'Regex scripts scoped to a persona and synced automatically per chat. Item IDs are "<personaId>::<ruleId>". Editable fields: name, findRegex, replaceString, flags, placement, target ("prompt" | "response" | "display"), minDepth, maxDepth, trimStrings, runOnEdit, substituteMacros, disabled, sortOrder, description, action ("delete"). To create a rule, call update_external on item "<personaId>::__new__" with field="create" and a JSON object { name, findRegex, ... }.'
      },
      {
        id: "persona_studio.addon_folders",
        label: "Persona & Global Add-on Folders",
        scope: "global",
        description: 'Add-on folders for personas and "__global__". Use item "bucket::<bucketId>" (fields: assignments map "<local|global>:<id>" -> "<folderId|null>", createFolder, deleteFolderId, action="auto_group") or "folder::<bucketId>::<folderId>" (fields: name, color, collapsed, sortOrder, assignedAddonKeys, action="delete").'
      },
      {
        id: "persona_studio.expressions",
        label: "Persona Expressions & Config",
        scope: "global",
        description: 'Persona expression sprites and detection settings. Use "config::<personaId>" (mode, displayMode, useAsAvatar, sidecarConnectionId, sidecarModel, fallbackLabel, portraitVisible, queuedNextLabel, activeLabel) or "sprite::<personaId>::<expressionId>" (label, isFallback, isActiveInCurrentChat).'
      },
      {
        id: "persona_studio.gallery",
        label: "Persona Gallery & Alternate Avatars",
        scope: "global",
        description: 'Dedicated persona image galleries and chat alternate avatars. Use "item::<personaId>::<itemId>" (title, caption, tags, favorite, promoteToAltAvatar) or "avatar::<personaId>::<avatarId>" (label, isActiveForChat).'
      },
      {
        id: "persona_studio.docs",
        label: "Persona Studio guide",
        scope: "global",
        description: "Read-only reference docs covering Persona Studio surfaces, field schemas, CSS scoping, regex sync, add-on folder keys, and expression settings. Use list_external then read_external by topic ID."
      }
    ]
  };
}
function coerceBoolean(val) {
  if (typeof val === "boolean")
    return { ok: true, value: val };
  if (typeof val === "number") {
    if (val === 1)
      return { ok: true, value: true };
    if (val === 0)
      return { ok: true, value: false };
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
function coerceNullableString(val) {
  if (val === null)
    return { ok: true, value: null };
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed || trimmed.toLowerCase() === "null")
      return { ok: true, value: null };
    return { ok: true, value: trimmed };
  }
  return { ok: false, error: "Expected a string or null." };
}
function coerceNullableInt(val, allowNull) {
  if (val === null || typeof val === "string" && (val.trim() === "" || val.trim().toLowerCase() === "null")) {
    return allowNull ? { ok: true, value: null } : { ok: false, error: "Expected an integer, not null." };
  }
  if (typeof val === "number") {
    if (!Number.isFinite(val))
      return { ok: false, error: "Expected a finite integer." };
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
function coerceStringArray(val, options) {
  const trimItems = options?.trimItems ?? true;
  const dropEmpty = options?.dropEmpty ?? true;
  const normalize = (arr) => {
    const out = [];
    for (const item of arr) {
      const s = trimItems ? String(item).trim() : String(item);
      if (dropEmpty && !s)
        continue;
      out.push(s);
    }
    return out;
  };
  if (Array.isArray(val))
    return { ok: true, value: normalize(val) };
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed)
      return { ok: true, value: [] };
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed))
          return { ok: true, value: normalize(parsed) };
        return { ok: false, error: "JSON value must be an array of strings." };
      } catch (err) {
        return {
          ok: false,
          error: `Invalid JSON array: ${err instanceof Error ? err.message : String(err)}`
        };
      }
    }
    return { ok: true, value: normalize(trimmed.split(",")) };
  }
  return { ok: false, error: "Expected a string array (JSON array or comma-separated)." };
}
function parseJsonObjectInput(val) {
  if (val && typeof val === "object" && !Array.isArray(val)) {
    return { ok: true, value: val };
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return { ok: true, value: parsed };
      }
      return { ok: false, error: "Expected a JSON object." };
    } catch (err) {
      return {
        ok: false,
        error: `Invalid JSON object: ${err instanceof Error ? err.message : String(err)}`
      };
    }
  }
  return { ok: false, error: "Expected an object or JSON object string." };
}
function isDangerousHtmlSignature(html) {
  if (/<script\b/i.test(html))
    return true;
  if (/<iframe\b|<object\b|<embed\b/i.test(html))
    return true;
  if (/\son[a-z]+\s*=/i.test(html))
    return true;
  if (/javascript\s*:/i.test(html))
    return true;
  return false;
}
function parseExtPath(extPath) {
  const trimmed = extPath.trim();
  const slashIdx = trimmed.indexOf("/");
  if (slashIdx === -1) {
    return {
      surfaceId: KNOWN_SURFACE_IDS.has(trimmed) ? trimmed : null,
      hasSlash: false
    };
  }
  const head = trimmed.slice(0, slashIdx);
  const rest = trimmed.slice(slashIdx + 1);
  const parts = rest ? rest.split("/") : [];
  return {
    surfaceId: head || null,
    itemId: parts[0] || undefined,
    field: parts[1] || undefined,
    hasSlash: true
  };
}
async function loadPersonaCatalog(spindle2, userId, store) {
  const personaMap = new Map;
  if (spindle2.permissions.has("personas")) {
    try {
      const res = await spindle2.personas.list({ limit: 200, userId });
      for (const p of res.data) {
        personaMap.set(p.id, p);
      }
    } catch {}
  }
  const seen = new Set;
  const orderedPersonaIds = [];
  for (const id of personaMap.keys()) {
    seen.add(id);
    orderedPersonaIds.push(id);
  }
  for (const id of Object.keys(store.personas)) {
    if (id === GLOBAL_ADDONS_BUCKET_ID || seen.has(id))
      continue;
    seen.add(id);
    orderedPersonaIds.push(id);
  }
  const labelFor = (id) => {
    if (id === GLOBAL_ADDONS_BUCKET_ID)
      return "Global Add-on Library";
    const dto = personaMap.get(id);
    return dto?.name ? `${dto.name}` : id;
  };
  return { personaMap, orderedPersonaIds, labelFor };
}
async function listBucketAddons(spindle2, deps, userId, bucketId, personaMap) {
  const out = [];
  if (!spindle2.permissions.has("personas"))
    return out;
  let globalList = [];
  try {
    const gRes = await spindle2.global_addons.list({ limit: 200, userId });
    globalList = gRes.data.map((g) => ({ id: g.id, label: g.label || g.id }));
  } catch {}
  if (bucketId === GLOBAL_ADDONS_BUCKET_ID) {
    for (const g of globalList) {
      out.push({
        key: makeAddonAssignmentKey("global", g.id),
        kind: "global",
        id: g.id,
        label: g.label
      });
    }
    return out;
  }
  let persona = personaMap.get(bucketId) ?? null;
  if (!persona) {
    try {
      persona = await spindle2.personas.get(bucketId, userId) ?? null;
    } catch {
      persona = null;
    }
  }
  if (!persona)
    return out;
  for (const a of deps.extractLocalAddons(persona)) {
    out.push({
      key: makeAddonAssignmentKey("local", a.id),
      kind: "local",
      id: a.id,
      label: a.label
    });
  }
  const gMap = new Map(globalList.map((g) => [g.id, g.label]));
  for (const att of deps.extractAttachedGlobalAddons(persona)) {
    out.push({
      key: makeAddonAssignmentKey("global", att.id),
      kind: "global",
      id: att.id,
      label: gMap.get(att.id) ?? att.id
    });
  }
  return out;
}
function buildDocsTopics(grantedPermissions, userId, activePersona, activeChatId, orderedPersonaIds, labelFor) {
  const personaLines = orderedPersonaIds.length ? orderedPersonaIds.map((id) => `- ${labelFor(id)} (${id})`).join(`
`) : "- (none yet)";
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
        "- persona_studio.docs: Read-only documentation topics"
      ].join(`
`)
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
        "Dangerous at-rules (@import, @charset), behavior:, expression(), and javascript: URLs are stripped automatically."
      ].join(`
`)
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
        "Native non-Persona-Studio regex scripts are excluded and never altered."
      ].join(`
`)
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
        '- Folder item ("folder::<bucketId>::<folderId>"): write name, color, collapsed, sortOrder, assignedAddonKeys, or action="delete".'
      ].join(`
`)
    },
    {
      id: "expressions",
      title: "persona_studio.expressions Schema",
      content: [
        "# Persona Expressions",
        "",
        '- Config item ("config::<personaId>"): mode ("manual" | "sidecar" | "council"), displayMode ("both" | "avatar_only" | "portrait_only"), useAsAvatar (live expression when avatar display is enabled), sidecarConnectionId, sidecarModel, fallbackLabel, portraitVisible, queuedNextLabel, activeLabel.',
        '- Sprite item ("sprite::<personaId>::<expressionId>"): label, isFallback, isActiveInCurrentChat, imageId (read-only).'
      ].join(`
`)
    },
    {
      id: "gallery",
      title: "persona_studio.gallery Schema",
      content: [
        "# Persona Gallery & Alternate Avatars",
        "",
        '- Gallery item ("item::<personaId>::<itemId>"): title, caption, tags (string[]), favorite (boolean), promoteToAltAvatar (boolean), imageId (read-only).',
        '- Alt avatar item ("avatar::<personaId>::<avatarId>"): label, isActiveForChat (boolean), imageId (read-only).'
      ].join(`
`)
    }
  ];
}
async function handleListItems(spindle2, deps, userId, surfaceId) {
  const store = await deps.storeManager.read(userId);
  const { orderedPersonaIds, labelFor } = await loadPersonaCatalog(spindle2, userId, store);
  switch (surfaceId) {
    case "persona_studio.styles": {
      const items = orderedPersonaIds.map((pid) => {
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
            signaturePosition: style?.signaturePosition ?? "message_footer"
          }
        };
      });
      return { items, total: items.length };
    }
    case "persona_studio.regexes": {
      const items = [];
      for (const pid of orderedPersonaIds) {
        const data = store.personas[pid];
        if (!data)
          continue;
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
              placement: r.placement
            }
          });
        }
      }
      return { items, total: items.length };
    }
    case "persona_studio.addon_folders": {
      const items = [];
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
            assignedCount
          }
        });
        for (const f of data?.addonFolders ?? []) {
          const addonCount = Object.values(data.addonFolderAssignments).filter((fid) => fid === f.id).length;
          items.push({
            id: `folder::${bid}::${f.id}`,
            label: `[${labelFor(bid)}] Folder: ${f.name}`,
            brief: {
              kind: "folder",
              bucketId: bid,
              addonCount,
              color: f.color,
              collapsed: f.collapsed
            }
          });
        }
      }
      return { items, total: items.length };
    }
    case "persona_studio.expressions": {
      const items = [];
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
            activeLabel: chatState?.activeExpressionByPersona[pid] ?? null
          }
        });
        for (const expr of data?.expressions ?? []) {
          items.push({
            id: `sprite::${pid}::${expr.id}`,
            label: `[${labelFor(pid)}] Sprite: ${expr.label}`,
            brief: {
              kind: "sprite",
              personaId: pid,
              isFallback: data?.expressionConfig.fallbackLabel === expr.label,
              imageId: expr.imageId
            }
          });
        }
      }
      return { items, total: items.length };
    }
    case "persona_studio.gallery": {
      const items = [];
      const activeChatId = await deps.resolveActiveChatId(userId);
      const chatState = activeChatId ? store.chats[activeChatId] : undefined;
      for (const pid of orderedPersonaIds) {
        const data = store.personas[pid];
        if (!data)
          continue;
        for (const g of data.gallery) {
          items.push({
            id: `item::${pid}::${g.id}`,
            label: `[${labelFor(pid)}] Gallery: ${g.title}`,
            brief: {
              kind: "gallery_item",
              personaId: pid,
              favorite: g.favorite,
              tags: g.tags,
              imageId: g.imageId
            }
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
              imageId: av.imageId
            }
          });
        }
      }
      return { items, total: items.length };
    }
    case "persona_studio.docs": {
      const activePersona = await deps.resolveActivePersona(userId);
      const activeChatId = await deps.resolveActiveChatId(userId);
      const granted = await spindle2.permissions.getGranted();
      const docs = buildDocsTopics(granted, userId, activePersona, activeChatId, orderedPersonaIds, labelFor);
      return {
        items: docs.map((d) => ({
          id: d.id,
          label: d.title,
          brief: { topicId: d.id, readOnly: true }
        })),
        total: docs.length
      };
    }
    default:
      throw new Error(`Unknown surface "${surfaceId}".`);
  }
}
async function readFullItem(spindle2, deps, userId, surfaceId, itemId) {
  const store = await deps.storeManager.read(userId);
  const { personaMap, orderedPersonaIds, labelFor } = await loadPersonaCatalog(spindle2, userId, store);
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
          signaturePosition: data.messageStyle.signaturePosition
        },
        meta: { personaName: labelFor(itemId) }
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
            action: null
          },
          meta: { template: true, personaName: labelFor(pid) }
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
          action: null
        },
        meta: { personaName: labelFor(pid) }
      };
    }
    case "persona_studio.addon_folders": {
      if (itemId.startsWith("bucket::")) {
        const bid = itemId.slice("bucket::".length);
        if (bid !== GLOBAL_ADDONS_BUCKET_ID && !orderedPersonaIds.includes(bid)) {
          throw new Error(`Bucket "${bid}" not found.`);
        }
        const data = store.personas[bid];
        const available = await listBucketAddons(spindle2, deps, userId, bid, personaMap);
        const assignments = { ...data?.addonFolderAssignments ?? {} };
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
            action: null
          },
          meta: { bucketLabel: labelFor(bid) }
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
        const assignedAddonKeys = Object.entries(data.addonFolderAssignments).filter(([, targetFid]) => targetFid === fid).map(([k]) => k).sort();
        return {
          item: {
            bucketId: bid,
            folderId: folder.id,
            name: folder.name,
            color: folder.color,
            collapsed: folder.collapsed,
            sortOrder: folder.sortOrder,
            assignedAddonKeys,
            action: null
          },
          meta: { bucketLabel: labelFor(bid) }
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
            activeLabel: chatState?.activeExpressionByPersona[pid] ?? null
          },
          meta: {
            personaName: labelFor(pid),
            activeChatId,
            availableLabels: data.expressions.map((e) => e.label)
          }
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
            isFallback: data.expressionConfig.fallbackLabel === expr.label,
            isActiveInCurrentChat: chatState?.activeExpressionByPersona[pid] === expr.label
          },
          meta: { personaName: labelFor(pid), activeChatId }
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
            promoteToAltAvatar: data.altAvatars.some((a) => a.imageId === item.imageId)
          },
          meta: { personaName: labelFor(pid) }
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
            isActiveForChat: chatState?.activeAltAvatarByPersona[pid] === avatar.id
          },
          meta: { personaName: labelFor(pid), activeChatId }
        };
      }
      throw new Error(`Invalid gallery item ID "${itemId}".`);
    }
    case "persona_studio.docs": {
      const activePersona = await deps.resolveActivePersona(userId);
      const activeChatId = await deps.resolveActiveChatId(userId);
      const granted = await spindle2.permissions.getGranted();
      const docs = buildDocsTopics(granted, userId, activePersona, activeChatId, orderedPersonaIds, labelFor);
      const found = docs.find((d) => d.id === itemId);
      if (!found) {
        throw new Error(`Doc topic "${itemId}" not found.`);
      }
      return {
        item: {
          id: found.id,
          title: found.title,
          content: found.content
        }
      };
    }
    default:
      throw new Error(`Unknown surface "${surfaceId}".`);
  }
}
async function handleReadItem(spindle2, deps, userId, surfaceId, itemId, field) {
  const res = await readFullItem(spindle2, deps, userId, surfaceId, itemId);
  if (field !== undefined) {
    if (!Object.hasOwn(res.item, field)) {
      throw new Error(`Unknown field "${field}" on ${surfaceId}/${itemId}.`);
    }
    return { value: res.item[field], ...res.meta ? { meta: res.meta } : {} };
  }
  return { value: res.item, ...res.meta ? { meta: res.meta } : {} };
}
async function handleWriteField(spindle2, deps, userId, surfaceId, itemId, field, value) {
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
  const { orderedPersonaIds } = await loadPersonaCatalog(spindle2, userId, preReadStore);
  if (surfaceId === "persona_studio.styles") {
    if (!orderedPersonaIds.includes(itemId)) {
      return { ok: false, error: `Persona "${itemId}" not found.` };
    }
    let writeErr = null;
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
          const norm = value.trim().toLowerCase();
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
          data.messageStyle.boxBuilder = sanitizeBoxBuilderConfig({ ...data.messageStyle.boxBuilder, ...parsed.value }, data.messageStyle.boxBuilder);
          break;
        }
        default:
          writeErr = `Unsupported field "${field}" on persona_studio.styles.`;
      }
    });
    if (writeErr)
      return { ok: false, error: writeErr };
    const chatId = await deps.resolveActiveChatId(userId);
    const activePersona = await deps.resolveActivePersona(userId);
    deps.pushMacroValues(store, activePersona?.id ?? itemId, chatId);
    await deps.pushSnapshotToUser(userId, { notice: `LumiAgent updated styles for persona ${itemId}.` });
    return { ok: true };
  }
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
      if (!parsedObj.ok)
        return { ok: false, error: parsedObj.error };
      const spec = parsedObj.value;
      const name = typeof spec.name === "string" ? spec.name.trim() : "";
      const findRegex = typeof spec.findRegex === "string" ? spec.findRegex : "";
      const flags = typeof spec.flags === "string" ? spec.flags : "g";
      if (!name)
        return { ok: false, error: "Regex rule name is required." };
      if (!findRegex.trim())
        return { ok: false, error: "findRegex pattern is required." };
      try {
        new RegExp(findRegex, flags);
      } catch (err) {
        return {
          ok: false,
          error: `Invalid regex pattern: ${err instanceof Error ? err.message : String(err)}`
        };
      }
      let placement = ["user_input", "ai_output"];
      if (spec.placement !== undefined) {
        const arr = coerceStringArray(spec.placement);
        if (!arr.ok)
          return { ok: false, error: arr.error };
        const invalid = arr.value.filter((p) => !VALID_PLACEMENTS.includes(p));
        if (invalid.length > 0) {
          return { ok: false, error: `Invalid placement(s): ${invalid.join(", ")}` };
        }
        if (arr.value.length > 0)
          placement = arr.value;
      }
      const target = parseRegexTargets(spec.target ?? "display");
      if (!target)
        return { ok: false, error: "Choose at least one valid regex target." };
      const now = Date.now();
      const { store: store2 } = await deps.storeManager.mutate(userId, (s) => {
        const data = getOrCreatePersonaData(s, pid);
        const newRule = {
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
          trimStrings: Array.isArray(spec.trimStrings) ? spec.trimStrings.map((t) => String(t)) : [],
          runOnEdit: Boolean(spec.runOnEdit),
          substituteMacros: typeof spec.substituteMacros === "string" && VALID_MACRO_MODES.includes(spec.substituteMacros) ? spec.substituteMacros : "none",
          disabled: Boolean(spec.disabled),
          sortOrder: typeof spec.sortOrder === "number" ? Math.trunc(spec.sortOrder) : data.regexRules.length,
          description: typeof spec.description === "string" ? spec.description : "",
          sourceScriptId: null,
          createdAt: now,
          updatedAt: now
        };
        data.regexRules.push(newRule);
      });
      const chatId2 = await deps.resolveActiveChatId(userId);
      const activePersona2 = await deps.resolveActivePersona(userId);
      deps.pushMacroValues(store2, activePersona2?.id ?? pid, chatId2);
      await deps.pushSnapshotToUser(userId, {
        explicitChatId: chatId2,
        syncRegex: true,
        notice: `LumiAgent added regex "${name}".`
      });
      return { ok: true };
    }
    let writeErr = null;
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
          const invalid = parsed.value.filter((p) => !VALID_PLACEMENTS.includes(p));
          if (invalid.length > 0) {
            writeErr = `Invalid placement(s): ${invalid.join(", ")}. Allowed: ${VALID_PLACEMENTS.join(", ")}.`;
            return;
          }
          if (parsed.value.length === 0) {
            writeErr = "placement must contain at least one entry.";
            return;
          }
          rule.placement = parsed.value;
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
          if (field === "minDepth")
            rule.minDepth = parsed.value;
          else
            rule.maxDepth = parsed.value;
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
          if (field === "runOnEdit")
            rule.runOnEdit = parsed.value;
          else
            rule.disabled = parsed.value;
          break;
        }
        case "substituteMacros": {
          if (typeof value !== "string") {
            writeErr = 'substituteMacros must be "none", "find", "raw", "escaped", or "after".';
            return;
          }
          const norm = value.trim().toLowerCase();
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
    if (writeErr)
      return { ok: false, error: writeErr };
    const chatId = await deps.resolveActiveChatId(userId);
    const activePersona = await deps.resolveActivePersona(userId);
    deps.pushMacroValues(store, activePersona?.id ?? pid, chatId);
    await deps.pushSnapshotToUser(userId, {
      explicitChatId: chatId,
      syncRegex: true,
      notice: "LumiAgent updated persona regexes."
    });
    return { ok: true };
  }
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
          if (!parsed.ok)
            return { ok: false, error: parsed.error };
          name = typeof parsed.value.name === "string" ? parsed.value.name.trim() : "";
          if (typeof parsed.value.color === "string" && parsed.value.color.trim()) {
            color = parsed.value.color.trim();
          }
        }
        if (!name)
          return { ok: false, error: "Folder name cannot be empty." };
        const { store } = await deps.storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, bid);
          const folder = {
            id: `fld_${crypto.randomUUID().slice(0, 10)}`,
            name,
            color,
            collapsed: false,
            sortOrder: data.addonFolders.length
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
          if (!found)
            return;
          for (const [k, fid] of Object.entries(data.addonFolderAssignments)) {
            if (fid === targetFid)
              delete data.addonFolderAssignments[k];
          }
        });
        if (!found)
          return { ok: false, error: `Folder "${targetFid}" not found in bucket "${bid}".` };
        await deps.pushSnapshotToUser(userId, { notice: "LumiAgent deleted add-on folder." });
        return { ok: true };
      }
      if (field === "assignments") {
        const parsed = parseJsonObjectInput(value);
        if (!parsed.ok)
          return { ok: false, error: parsed.error };
        let writeErr = null;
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
        if (writeErr)
          return { ok: false, error: writeErr };
        await deps.pushSnapshotToUser(userId, { notice: "LumiAgent updated add-on folder assignments." });
        return { ok: true };
      }
      return { ok: false, error: `Unsupported field "${field}" on bucket:: item.` };
    }
    if (itemId.startsWith("folder::")) {
      const rest = itemId.slice("folder::".length);
      const sep = rest.indexOf("::");
      if (sep === -1)
        return { ok: false, error: `Invalid folder item ID "${itemId}".` };
      const bid = rest.slice(0, sep);
      const fid = rest.slice(sep + 2);
      let writeErr = null;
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
                if (targetFid === fid)
                  delete data.addonFolderAssignments[k];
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
              if (targetFid === fid)
                delete data.addonFolderAssignments[k];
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
      if (writeErr)
        return { ok: false, error: writeErr };
      await deps.pushSnapshotToUser(userId, { notice: "LumiAgent updated add-on folder." });
      return { ok: true };
    }
    return { ok: false, error: `Invalid add-on folder item ID "${itemId}".` };
  }
  if (surfaceId === "persona_studio.expressions") {
    const activeChatId = await deps.resolveActiveChatId(userId);
    if (itemId.startsWith("config::")) {
      const pid = itemId.slice("config::".length);
      if (!orderedPersonaIds.includes(pid))
        return { ok: false, error: `Persona "${pid}" not found.` };
      let writeErr = null;
      const { store } = await deps.storeManager.mutate(userId, (s) => {
        const data = getOrCreatePersonaData(s, pid);
        const cfg = data.expressionConfig;
        switch (field) {
          case "mode": {
            if (typeof value !== "string") {
              writeErr = "mode must be a string.";
              return;
            }
            const norm = value.trim().toLowerCase();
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
            const norm = value.trim().toLowerCase();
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
              const matched = data.expressions.find((e) => e.label.toLowerCase() === parsed.value.toLowerCase());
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
            const targetMap = field === "queuedNextLabel" ? chatState.queuedNextExpressionByPersona : chatState.activeExpressionByPersona;
            if (parsed.value === null) {
              delete targetMap[pid];
            } else {
              const matched = data.expressions.find((e) => e.label.toLowerCase() === parsed.value.toLowerCase());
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
      if (writeErr)
        return { ok: false, error: writeErr };
      const activePersona = await deps.resolveActivePersona(userId);
      deps.pushMacroValues(store, activePersona?.id ?? pid, activeChatId);
      await deps.pushSnapshotToUser(userId, {
        explicitChatId: activeChatId,
        notice: "LumiAgent updated persona expression configuration."
      });
      return { ok: true };
    }
    if (itemId.startsWith("sprite::")) {
      const rest = itemId.slice("sprite::".length);
      const sep = rest.indexOf("::");
      if (sep === -1)
        return { ok: false, error: `Invalid expression sprite ID "${itemId}".` };
      const pid = rest.slice(0, sep);
      const eid = rest.slice(sep + 2);
      let writeErr = null;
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
            writeErr = renameExpression(s, pid, expr, value);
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
      if (writeErr)
        return { ok: false, error: writeErr };
      const activePersona = await deps.resolveActivePersona(userId);
      deps.pushMacroValues(store, activePersona?.id ?? pid, activeChatId);
      await deps.pushSnapshotToUser(userId, {
        explicitChatId: activeChatId,
        notice: "LumiAgent updated persona expression sprite."
      });
      return { ok: true };
    }
    return { ok: false, error: `Invalid expression item ID "${itemId}".` };
  }
  if (surfaceId === "persona_studio.gallery") {
    const activeChatId = await deps.resolveActiveChatId(userId);
    if (itemId.startsWith("item::")) {
      const rest = itemId.slice("item::".length);
      const sep = rest.indexOf("::");
      if (sep === -1)
        return { ok: false, error: `Invalid gallery item ID "${itemId}".` };
      const pid = rest.slice(0, sep);
      const gid = rest.slice(sep + 2);
      let writeErr = null;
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
                  createdAt: Date.now()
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
      if (writeErr)
        return { ok: false, error: writeErr };
      await deps.pushSnapshotToUser(userId, { notice: "LumiAgent updated persona gallery item." });
      return { ok: true };
    }
    if (itemId.startsWith("avatar::")) {
      const rest = itemId.slice("avatar::".length);
      const sep = rest.indexOf("::");
      if (sep === -1)
        return { ok: false, error: `Invalid avatar item ID "${itemId}".` };
      const pid = rest.slice(0, sep);
      const aid = rest.slice(sep + 2);
      let writeErr = null;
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
      if (writeErr)
        return { ok: false, error: writeErr };
      const activePersona = await deps.resolveActivePersona(userId);
      deps.pushMacroValues(store, activePersona?.id ?? pid, activeChatId);
      await deps.pushSnapshotToUser(userId, {
        explicitChatId: activeChatId,
        notice: "LumiAgent updated persona alternate avatar."
      });
      return { ok: true };
    }
    return { ok: false, error: `Invalid gallery item ID "${itemId}".` };
  }
  return { ok: false, error: `Unsupported surface "${surfaceId}".` };
}
function flattenForGrep(obj, prefix, out) {
  if (obj === null || obj === undefined)
    return;
  if (typeof obj === "string") {
    out.push({ fieldPath: prefix, text: obj });
    return;
  }
  if (typeof obj === "number" || typeof obj === "boolean") {
    out.push({ fieldPath: prefix, text: String(obj) });
    return;
  }
  if (Array.isArray(obj)) {
    for (let i = 0;i < obj.length; i++) {
      flattenForGrep(obj[i], `${prefix}[${i}]`, out);
    }
    return;
  }
  if (typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      const next = prefix ? `${prefix}.${k}` : k;
      flattenForGrep(v, next, out);
    }
  }
}
async function handleGrepItems(spindle2, deps, userId, surfaceId, pattern, options) {
  let re;
  try {
    re = new RegExp(pattern, options.ignoreCase ? "i" : "");
  } catch (err) {
    throw new Error(`Invalid grep regex pattern: ${err instanceof Error ? err.message : String(err)}`);
  }
  const head = Math.min(Math.max(1, Math.trunc(Number(options.head) || 50)), 200);
  const listed = await handleListItems(spindle2, deps, userId, surfaceId);
  const hits = [];
  let truncated = false;
  const fp = options.fieldPrefix?.trim() ?? "";
  for (const li of listed.items) {
    let full;
    try {
      full = await readFullItem(spindle2, deps, userId, surfaceId, li.id);
    } catch {
      continue;
    }
    const flat = [];
    flattenForGrep(full.item, "", flat);
    for (const entry of flat) {
      if (fp && entry.fieldPath !== fp && !entry.fieldPath.startsWith(`${fp}.`) && !entry.fieldPath.startsWith(`${fp}[`)) {
        continue;
      }
      const lines = entry.text.split(/\r?\n/);
      for (let i = 0;i < lines.length; i++) {
        const lineText = lines[i];
        const m = re.exec(lineText);
        if (!m)
          continue;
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
          preview: lineText.slice(0, 200)
        });
      }
    }
  }
  return { hits, truncated };
}
var registeredPolicyKey = null;
function syncLumiAgentPhonelineRegistration(spindle2, deps) {
  const hasChars = spindle2.permissions.has("characters");
  if (!hasChars) {
    if (registeredPolicyKey !== null) {
      try {
        spindle2.rpcPool.unregister(PHONELINE_ENDPOINT);
      } catch {}
      registeredPolicyKey = null;
    }
    return false;
  }
  const requiredPerms = [
    "characters",
    ...OPTIONAL_PHONELINE_PERMISSIONS.filter((p) => spindle2.permissions.has(p))
  ];
  const nextPolicyKey = requiredPerms.join(",");
  if (registeredPolicyKey !== nextPolicyKey) {
    const version = spindle2.manifest.version || "1.2.0";
    spindle2.rpcPool.handle(PHONELINE_ENDPOINT, async (ctx) => {
      if (ctx.requesterExtensionId !== "lumiagent") {
        throw new Error(`Unauthorized Phone Line caller: ${ctx.requesterExtensionId}`);
      }
      if (!spindle2.permissions.has("characters")) {
        throw new Error('Permission "characters" is required for Persona Studio Phone Line.');
      }
      const rawReq = await spindle2.rpcPool.read(`${ctx.requesterExtensionId}.phoneline_request`);
      if (!rawReq || typeof rawReq !== "object" || typeof rawReq.op !== "string") {
        throw new Error("Invalid Phone Line request envelope.");
      }
      switch (rawReq.op) {
        case "describe":
          return buildManifest(version);
        case "system_prompt": {
          const uid = typeof rawReq.userId === "string" ? rawReq.userId.trim() : "";
          if (!uid)
            return { text: null };
          const store = await deps.storeManager.read(uid);
          const { orderedPersonaIds, labelFor } = await loadPersonaCatalog(spindle2, uid, store);
          const active = await deps.resolveActivePersona(uid);
          const activeChat = await deps.resolveActiveChatId(uid);
          const personaHint = active ? `${labelFor(active.id)} (${active.id})` : orderedPersonaIds.length > 0 ? `${labelFor(orderedPersonaIds[0])} (${orderedPersonaIds[0]})` : "none";
          return {
            text: [
              `Persona Studio is connected via Phone Line (${orderedPersonaIds.length} persona(s), active persona: ${personaHint}, active chat: ${activeChat ?? "none"}).`,
              "Use list_external / read_external / edit_external / update_external on persona_studio.styles, persona_studio.regexes, persona_studio.addon_folders, persona_studio.expressions, persona_studio.gallery, and persona_studio.docs.",
              "Do not write Persona Studio state under character.extensions; read persona_studio.docs first for exact item IDs and field schemas."
            ].join(" ")
          };
        }
        case "check_read": {
          const uid = typeof rawReq.userId === "string" ? rawReq.userId.trim() : "";
          if (!uid)
            return { ok: false, message: "Missing userId in Phone Line check_read." };
          const extPath = String(rawReq.extPath ?? "").trim();
          const parsed = parseExtPath(extPath);
          if (parsed.hasSlash && parsed.surfaceId && !KNOWN_SURFACE_IDS.has(parsed.surfaceId)) {
            return { ok: false, message: `Unknown Persona Studio surface "${parsed.surfaceId}".` };
          }
          return { ok: true };
        }
        case "check_write": {
          const uid = typeof rawReq.userId === "string" ? rawReq.userId.trim() : "";
          if (!uid)
            return { ok: false, message: "Missing userId in Phone Line check_write." };
          const extPath = String(rawReq.extPath ?? "").trim();
          const parsed = parseExtPath(extPath);
          if (!parsed.hasSlash && (extPath === "persona_studio" || extPath.startsWith("persona_studio.") || extPath.startsWith("character.extensions.persona_studio")) && !KNOWN_SURFACE_IDS.has(extPath)) {
            return {
              ok: false,
              message: "Persona Studio stores data in per-persona userStorage, not under character.extensions. Use list_external, read_external, edit_external, or update_external on persona_studio.* surfaces instead."
            };
          }
          if (!parsed.surfaceId) {
            return {
              ok: false,
              message: "Persona Studio stores data in per-persona userStorage, not under character.extensions. Use list_external, read_external, edit_external, or update_external on persona_studio.* surfaces instead."
            };
          }
          if (!KNOWN_SURFACE_IDS.has(parsed.surfaceId)) {
            return { ok: false, message: `Unknown Persona Studio surface "${parsed.surfaceId}".` };
          }
          if (parsed.surfaceId === "persona_studio.docs") {
            return { ok: false, message: "Surface persona_studio.docs is read-only." };
          }
          if (parsed.surfaceId === "persona_studio.regexes" && parsed.itemId && (parsed.itemId.startsWith("lumiverse:") || parsed.itemId.startsWith("native:"))) {
            return {
              ok: false,
              message: "Native non-Persona-Studio regex scripts cannot be modified via Persona Studio."
            };
          }
          if (parsed.field && READ_ONLY_FIELDS_BY_SURFACE[parsed.surfaceId]?.has(parsed.field)) {
            return {
              ok: false,
              message: `Field "${parsed.field}" on ${parsed.surfaceId} is read-only.`
            };
          }
          return { ok: true };
        }
        case "list_items": {
          const uid = typeof rawReq.userId === "string" ? rawReq.userId.trim() : "";
          if (!uid)
            throw new Error("Missing userId in Phone Line list_items request.");
          return await handleListItems(spindle2, deps, uid, String(rawReq.surfaceId ?? ""));
        }
        case "read_item": {
          const uid = typeof rawReq.userId === "string" ? rawReq.userId.trim() : "";
          if (!uid)
            throw new Error("Missing userId in Phone Line read_item request.");
          return await handleReadItem(spindle2, deps, uid, String(rawReq.surfaceId ?? ""), String(rawReq.itemId ?? ""), rawReq.field);
        }
        case "write_field": {
          const uid = typeof rawReq.userId === "string" ? rawReq.userId.trim() : "";
          if (!uid)
            return { ok: false, error: "Missing userId." };
          return await handleWriteField(spindle2, deps, uid, String(rawReq.surfaceId ?? ""), String(rawReq.itemId ?? ""), String(rawReq.field ?? ""), rawReq.value);
        }
        case "grep_items": {
          const uid = typeof rawReq.userId === "string" ? rawReq.userId.trim() : "";
          if (!uid)
            throw new Error("Missing userId in Phone Line grep_items request.");
          return await handleGrepItems(spindle2, deps, uid, String(rawReq.surfaceId ?? ""), String(rawReq.pattern ?? ""), {
            ignoreCase: rawReq.ignoreCase,
            fieldPrefix: rawReq.fieldPrefix,
            head: rawReq.head
          });
        }
        default:
          throw new Error(`Unsupported Phone Line op: ${String(rawReq.op)}`);
      }
    }, { requires: requiredPerms });
    registeredPolicyKey = nextPolicyKey;
    spindle2.rpcPool.read(LUMIAGENT_PROBE_ENDPOINT).catch(() => {});
  }
  return true;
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
    ...opts?.styleSaveId ? { styleSaveId: opts.styleSaveId } : {},
    ...opts?.regexSavedFor ? { regexSavedFor: opts.regexSavedFor } : {},
    ...opts?.notice ? { notice: opts.notice } : {}
  }, opts?.frontendSessionId);
  return snapshot;
}
async function autoGroupBucketAddons(userId, bucketId) {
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
  if (bucketId === GLOBAL_ADDONS_BUCKET_ID) {
    const gRes = await spindle.global_addons.list({ limit: 200, userId });
    for (const g of gRes.data) {
      itemsToGroup.push({ kind: "global", id: g.id, label: g.label || "" });
    }
  } else {
    const persona = await spindle.personas.get(bucketId, userId);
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
  const { store } = await storeManager.mutate(userId, (s) => {
    const data = getOrCreatePersonaData(s, bucketId);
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
  const chatId = await resolveActiveChatId(userId);
  const activePersona = await resolveActivePersona(userId);
  pushMacroValues(store, activePersona?.id ?? null, chatId);
  await pushSnapshotToUser(userId, {
    notice: assignedCount > 0 ? `Auto-grouped ${assignedCount} add-on${assignedCount === 1 ? "" : "s"} into ${createdFolders > 0 ? `${createdFolders} new ` : ""}folder(s).` : 'No "Prefix : Name" patterns found to auto-group.'
  });
  return { createdFolders, assignedCount };
}
var phonelineDeps = {
  storeManager,
  resolveActivePersona,
  resolveActiveChatId,
  extractLocalAddons,
  extractAttachedGlobalAddons,
  pushMacroValues,
  pushSnapshotToUser,
  autoGroupBucketAddons
};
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
  syncLumiAgentPhonelineRegistration(spindle, phonelineDeps);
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
  const pending2 = pendingVisualByUserChat.get(pendingKey);
  pendingVisualByUserChat.delete(pendingKey);
  const extraStamp = message.extra?.persona_studio;
  let wasManuallyQueued = pending2?.wasManuallyQueued ?? false;
  const { store } = await storeManager.mutate(userId, (s) => {
    const chatState = getOrCreateChatState(s, chatId);
    const pData = s.personas[personaId];
    let stamp;
    if (extraStamp && extraStamp.personaId) {
      stamp = { ...extraStamp };
    } else if (pending2) {
      stamp = { ...pending2.stamp };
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
async function saveImages(userId, msg) {
  if (!spindle.permissions.has("images"))
    throw new Error('Grant the "images" permission to upload images.');
  for (const item of msg.items) {
    const gallery = msg.type === "ps:gallery:upload";
    const image = await spindle.images.uploadFromDataUrl(item.dataUrl, {
      originalFilename: item.filename || (gallery ? "gallery.png" : "expression.png"),
      userId
    });
    await storeManager.mutate(userId, (store) => {
      const data = getOrCreatePersonaData(store, msg.personaId);
      if (gallery) {
        const meta = item;
        data.gallery.unshift({
          id: `gal_${crypto.randomUUID().slice(0, 10)}`,
          imageId: image.id,
          title: meta.title?.trim() || item.filename.replace(/\.[^.]+$/, "") || "Untitled",
          caption: meta.caption?.trim() ?? "",
          tags: (meta.tags ?? []).map((t) => t.trim()).filter(Boolean),
          favorite: false,
          createdAt: Date.now()
        });
      } else {
        const label = "label" in item && item.label?.trim() || inferLabelFromFilename(item.filename);
        data.expressions.push({
          id: `exp_${crypto.randomUUID().slice(0, 10)}`,
          imageId: image.id,
          label: makeUniqueLabel(label, data.expressions.map((e) => e.label)),
          createdAt: Date.now()
        });
      }
    });
  }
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
      case "ps:export:persona": {
        const store = await storeManager.read(userId);
        const result = await buildPersonaExportPayload(spindle, userId, store, msg.personaId, msg.options);
        const exportId = `exp_${crypto.randomUUID().slice(0, 12)}`;
        const totalParts = Math.max(1, Math.ceil(result.json.length / JSON_TRANSFER_PART_CHARS));
        const byteLength = new TextEncoder().encode(result.json).byteLength;
        sendToUser(userId, {
          type: "ps:export:start",
          exportId,
          filename: result.filename,
          mimeType: result.mimeType,
          totalParts,
          byteLength,
          summary: result.summary
        }, frontendSessionId);
        for (let i = 0;i < totalParts; i += 1) {
          const start = i * JSON_TRANSFER_PART_CHARS;
          const chunk = result.json.slice(start, start + JSON_TRANSFER_PART_CHARS);
          sendToUser(userId, {
            type: "ps:export:part",
            exportId,
            index: i,
            last: i === totalParts - 1,
            data: chunk
          }, frontendSessionId);
        }
        return;
      }
      case "ps:export:to_character": {
        const store = await storeManager.read(userId);
        const result = await exportPersonaToCharacterLibrary(spindle, userId, store, msg.personaId, {
          includeAddonsInDescription: msg.includeAddonsInDescription,
          includeAvatar: msg.includeAvatar
        });
        sendToUser(userId, { type: "ps:toast", level: "success", message: result.summary }, frontendSessionId);
        await pushSnapshotToUser(userId, { notice: result.summary });
        return;
      }
      case "ps:import:part": {
        let error;
        let createdPersonaId;
        let summary;
        try {
          const fullJson = receiveJsonImportPart(userId, frontendSessionId, msg);
          if (fullJson !== null) {
            const res = await importPersonaJsonText(spindle, storeManager, userId, fullJson, {
              cardFieldMode: msg.cardFieldMode,
              importImages: msg.importImages,
              importStudioData: msg.importStudioData,
              switchToImported: msg.switchToImported
            });
            createdPersonaId = res.createdPersonaIds[res.createdPersonaIds.length - 1];
            summary = res.summary;
          }
        } catch (err) {
          error = err instanceof Error ? err.message : String(err);
        }
        sendToUser(userId, {
          type: "ps:import:ack",
          transferId: msg.transferId,
          index: msg.index,
          ...error ? { error } : {},
          ...createdPersonaId ? { createdPersonaId } : {},
          ...summary ? { summary } : {}
        }, frontendSessionId);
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
        const res = await importPersonaFromCharacterLibrary(spindle, storeManager, userId, msg.characterId, {
          cardFieldMode: msg.cardFieldMode,
          importAvatar: msg.importAvatar,
          switchToImported: msg.switchToImported
        });
        await pushSnapshotToUser(userId, { syncRegex: true, notice: res.summary });
        return;
      }
      case "ps:upload:part": {
        let error;
        try {
          if (!spindle.permissions.has("images"))
            throw new Error("Images permission required.");
          const dataUrl = receiveImagePart(userId, frontendSessionId, msg);
          if (dataUrl !== null) {
            await saveImages(userId, {
              type: msg.destination === "gallery" ? "ps:gallery:upload" : "ps:expr:upload_batch",
              personaId: msg.personaId,
              items: [{ filename: msg.filename, dataUrl }]
            });
          }
        } catch (err) {
          error = err instanceof Error ? err.message : String(err);
        }
        sendToUser(userId, {
          type: "ps:upload:ack",
          transferId: msg.transferId,
          index: msg.index,
          ...error ? { error } : {}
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
      case "ps:expr:rename": {
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const expr = data.expressions.find((e) => e.id === msg.expressionId);
          if (!expr)
            throw new Error("Expression not found.");
          const error = renameExpression(s, msg.personaId, expr, msg.label);
          if (error)
            throw new Error(error);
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
        await autoGroupBucketAddons(userId, msg.personaId);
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
          new RegExp(findRegex, msg.rule.flags ?? "g");
        } catch (err) {
          throw new Error(`Invalid regex pattern: ${err instanceof Error ? err.message : String(err)}`);
        }
        await storeManager.mutate(userId, (s) => {
          const data = getOrCreatePersonaData(s, msg.personaId);
          const now = Date.now();
          const existing = msg.rule.id ? data.regexRules.find((r) => r.id === msg.rule.id) : undefined;
          if (msg.rule.id && !existing)
            throw new Error("This regex rule no longer exists.");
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
            const rule = {
              id: `prx_${crypto.randomUUID().slice(0, 10)}`,
              name,
              folder: msg.rule.folder?.trim() ?? "",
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
          regexSavedFor: msg.personaId,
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
          const nextStyleMode = msg.patch.styleMode === "box_studio" || msg.patch.styleMode === "custom_css" ? msg.patch.styleMode : data.messageStyle.styleMode;
          const nextBoxBuilder = msg.patch.boxBuilder && typeof msg.patch.boxBuilder === "object" ? sanitizeBoxBuilderConfig({ ...data.messageStyle.boxBuilder, ...msg.patch.boxBuilder }, data.messageStyle.boxBuilder) : data.messageStyle.boxBuilder;
          data.messageStyle = {
            ...data.messageStyle,
            ...msg.patch,
            styleMode: nextStyleMode,
            css: nextCss,
            boxBuilder: nextBoxBuilder
          };
        });
        await pushSnapshotToUser(userId, {
          styleSaveId: msg.styleSaveId,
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
    sendToUser(userId, {
      type: "ps:error",
      action: msg.type,
      message,
      ...msg.type === "ps:style:update" && msg.styleSaveId ? { styleSaveId: msg.styleSaveId } : {}
    }, frontendSessionId);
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
