import type {
  LlmMessageDTO,
  SpindleAPI,
  ToolInvocationPayloadDTO,
} from "lumiverse-spindle-types";
import {
  buildPersonaExpressionPrompt,
  normalizeExpressionLabel,
  resolveExpressionLabel,
} from "../shared/expression-matcher";
import {
  COUNCIL_EXPRESSION_TOOL_NAME,
  getOrCreateChatState,
  getOrCreatePersonaData,
  type PersonaExpressionItem,
  type PersonaStudioUserStore,
} from "../shared/types";

export function renameExpression(
  store: PersonaStudioUserStore, personaId: string, expr: PersonaExpressionItem, name: string,
): string | null {
  const data = store.personas[personaId];
  const label = normalizeExpressionLabel(name);
  if (!label) return "Include a letter or number in the expression name.";
  if (data.expressions.some(other => other.id !== expr.id && other.label.toLowerCase() === label)) {
    return `The expression “${label}” already exists.`;
  }
  const previous = expr.label;
  expr.label = label;
  expr.displayName = name.trim();
  if (previous === label) return null;
  if (data.expressionConfig.fallbackLabel === previous) data.expressionConfig.fallbackLabel = label;
  for (const chat of Object.values(store.chats)) {
    if (chat.activeExpressionByPersona[personaId] === previous) chat.activeExpressionByPersona[personaId] = label;
    if (chat.queuedNextExpressionByPersona[personaId] === previous) chat.queuedNextExpressionByPersona[personaId] = label;
    for (const stamp of Object.values(chat.messageVisuals)) {
      if (stamp.personaId === personaId && stamp.expressionLabel === previous && stamp.expressionImageId === expr.imageId) {
        stamp.expressionLabel = label;
      }
    }
  }
  return null;
}

export function extractQuietGenerationText(raw: unknown): string {
  if (typeof raw === "string") return raw;
  if (!raw || typeof raw !== "object") return "";
  const obj = raw as Record<string, unknown>;
  if (typeof obj.content === "string") return obj.content;
  if (typeof obj.text === "string") return obj.text;
  if (obj.message && typeof (obj.message as { content?: unknown }).content === "string") {
    return String((obj.message as { content: string }).content);
  }
  if (Array.isArray(obj.choices) && obj.choices.length > 0) {
    const first = obj.choices[0] as Record<string, unknown>;
    if (typeof first?.text === "string") return first.text;
    const msg = first?.message as Record<string, unknown> | undefined;
    if (typeof msg?.content === "string") return msg.content;
  }
  return "";
}

export interface SidecarDetectionResult {
  label: string | null;
  imageId: string | null;
  rawResponse: string;
  usedFallback: boolean;
  reason?: string;
}

export async function detectPersonaExpressionViaSidecar(
  spindle: SpindleAPI,
  params: {
    userId: string;
    chatId: string;
    personaId: string;
    personaName: string;
    store: PersonaStudioUserStore;
    latestUserText?: string;
  },
): Promise<SidecarDetectionResult> {
  const personaData = params.store.personas[params.personaId];
  if (!personaData || personaData.expressions.length === 0) {
    return {
      label: null,
      imageId: null,
      rawResponse: "",
      usedFallback: false,
      reason: "No persona expressions configured.",
    };
  }
  if (!spindle.permissions.has("generation")) {
    return {
      label: null,
      imageId: null,
      rawResponse: "",
      usedFallback: false,
      reason: "Missing generation permission for Sidecar detection.",
    };
  }

  const labels = personaData.expressions.map((e) => e.label);
  const cfg = personaData.expressionConfig;

  let connectionId: string | undefined = cfg.sidecarConnectionId ?? undefined;
  if (!connectionId) {
    const connections = await spindle.connections.list(params.userId);
    if (connections.length > 0) {
      connectionId = connections[0].id;
    }
  }

  const contextMessages: LlmMessageDTO[] = [];
  if (spindle.permissions.has("chat_mutation")) {
    try {
      const chatMessages = await spindle.chat.getMessages(params.chatId);
      const tail = chatMessages.slice(-5);
      for (const m of tail) {
        const rec = m as unknown as { is_user?: boolean; role?: string; content?: string };
        const role: "user" | "assistant" =
          rec.role === "user" || rec.is_user === true ? "user" : "assistant";
        if (typeof rec.content === "string" && rec.content.trim()) {
          contextMessages.push({ role, content: rec.content });
        }
      }
    } catch {
      // Fall back to latestUserText below if chat messages are unavailable
    }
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
      reason: "No message content available to classify.",
    };
  }

  const systemPrompt = buildPersonaExpressionPrompt(labels, params.personaName);
  const rawResult = await spindle.generate.quiet({
    type: "quiet",
    connection_id: connectionId,
    messages: [{ role: "system", content: systemPrompt }, ...contextMessages],
    parameters: {
      max_tokens: 32,
      temperature: 0.1,
      ...(cfg.sidecarModel ? { model: cfg.sidecarModel } : {}),
    },
    reasoning: { source: "off" },
    userId: params.userId,
  });

  const rawText = extractQuietGenerationText(rawResult);
  const matched = resolveExpressionLabel(rawText, labels);
  if (matched) {
    const found = personaData.expressions.find(
      (e) => e.label.toLowerCase() === matched.toLowerCase(),
    );
    return {
      label: found?.label ?? matched,
      imageId: found?.imageId ?? null,
      rawResponse: rawText,
      usedFallback: false,
    };
  }

  if (cfg.fallbackLabel) {
    const fb = personaData.expressions.find(
      (e) => e.label.toLowerCase() === cfg.fallbackLabel!.toLowerCase(),
    );
    if (fb) {
      return {
        label: fb.label,
        imageId: fb.imageId,
        rawResponse: rawText,
        usedFallback: true,
      };
    }
  }

  return {
    label: null,
    imageId: null,
    rawResponse: rawText,
    usedFallback: false,
    reason: `Could not match sidecar response "${rawText.slice(0, 60)}" to any configured expression.`,
  };
}

export function registerCouncilExpressionTool(spindle: SpindleAPI): boolean {
  if (!spindle.permissions.has("tools")) return false;
  spindle.registerTool({
    name: COUNCIL_EXPRESSION_TOOL_NAME,
    display_name: "Set Persona Expression",
    description:
      "Select the emotional expression sprite for the user's active persona based on the user's latest message and tone.",
    parameters: {
      type: "object",
      properties: {
        label: {
          type: "string",
          description: "The expression label matching one of the persona's configured expressions (e.g. happy, blush, neutral).",
        },
        reason: {
          type: "string",
          description: "Optional brief note explaining why this persona expression fits.",
        },
      },
      required: ["label"],
    },
    council_eligible: true,
    inline_available: false,
  });
  return true;
}

export function unregisterCouncilExpressionTool(spindle: SpindleAPI): void {
  try {
    spindle.unregisterTool(COUNCIL_EXPRESSION_TOOL_NAME);
  } catch {
    // Already unregistered
  }
}

export interface CouncilApplyResult {
  toolResponseJson: string;
  applied: boolean;
  label: string | null;
  imageId: string | null;
}

/**
 * Applies a Council tool invocation for `persona_studio_set_expression` directly onto `store`.
 * Caller MUST supply trusted host `userId` (never read `payload.args.userId`).
 */
export function applyCouncilExpressionInvocation(
  payload: ToolInvocationPayloadDTO,
  params: {
    chatId: string | null;
    personaId: string | null;
    store: PersonaStudioUserStore;
    latestUserMessageId?: string | null;
  },
): CouncilApplyResult {
  const rawLabel = typeof payload.args?.label === "string" ? payload.args.label : "";
  if (!params.personaId) {
    return {
      applied: false,
      label: null,
      imageId: null,
      toolResponseJson: JSON.stringify({
        ok: false,
        error: "No active persona is selected.",
      }),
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
        error: "The active persona has no configured expressions.",
      }),
    };
  }

  const labels = personaData.expressions.map((e) => e.label);
  const matchedLabel =
    resolveExpressionLabel(rawLabel, labels) ?? personaData.expressionConfig.fallbackLabel;

  if (!matchedLabel) {
    return {
      applied: false,
      label: null,
      imageId: null,
      toolResponseJson: JSON.stringify({
        ok: false,
        error: `Unknown expression "${rawLabel}". Available: ${labels.join(", ")}`,
      }),
    };
  }

  const expr = personaData.expressions.find(
    (e) => e.label.toLowerCase() === matchedLabel.toLowerCase(),
  );
  if (!expr) {
    return {
      applied: false,
      label: null,
      imageId: null,
      toolResponseJson: JSON.stringify({
        ok: false,
        error: `Expression "${matchedLabel}" not found.`,
      }),
    };
  }

  if (params.chatId) {
    const chatState = getOrCreateChatState(params.store, params.chatId);
    chatState.activeExpressionByPersona[params.personaId] = expr.label;
    if (params.latestUserMessageId) {
      const existingStamp = chatState.messageVisuals[params.latestUserMessageId] ?? {
        personaId: params.personaId,
      };
      chatState.messageVisuals[params.latestUserMessageId] = {
        ...existingStamp,
        personaId: params.personaId,
        expressionLabel: expr.label,
        expressionImageId: expr.imageId,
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
      reason: typeof payload.args?.reason === "string" ? payload.args.reason : undefined,
    }),
  };
}
