/**
 * Pure utilities for Persona Expression label inference, sidecar prompting,
 * and fuzzy resolution of LLM classification responses.
 */

export function normalizeExpressionLabel(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * Infers a clean expression label from an uploaded sprite filename.
 * Examples:
 *  - `"01_Happy-Smile.png"` -> `"happy_smile"`
 *  - `"blush.webp"` -> `"blush"`
 *  - `"angry (2).jpg"` -> `"angry"`
 */
export function inferLabelFromFilename(filename: string): string {
  const base = filename
    .replace(/^.*[/\\]/, "")
    .replace(/\.[^.]+$/, "")
    .replace(/^\d+[\s._-]+/, "")
    .replace(/\s*\(\d+\)\s*$/, "");
  const normalized = normalizeExpressionLabel(base);
  return normalized || "expression";
}

export function buildPersonaExpressionPrompt(
  labels: string[],
  personaName: string,
): string {
  const uniqueLabels = labels.map((l) => l.trim()).filter(Boolean);
  const labelList = uniqueLabels.join(", ");
  return [
    `You classify the emotional expression for the user's persona "${personaName || "User"}" based on their latest message in the conversation.`,
    `Choose EXACTLY ONE label from this list: [${labelList}].`,
    "Reply with ONLY the single chosen label and nothing else — no explanations, no punctuation, no markdown.",
  ].join("\n");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Resolves a raw LLM / tool output string to one of the persona's available expression labels.
 */
export function resolveExpressionLabel(
  rawResponse: string,
  availableLabels: string[],
): string | null {
  if (!rawResponse || availableLabels.length === 0) return null;

  // Strip reasoning blocks, code fences, and surrounding quotes/whitespace
  const cleaned = rawResponse
    .replace(/<think>[\s\S]*?<\/think>/gi, " ")
    .replace(/```[a-zA-Z0-9_-]*\s*([\s\S]*?)```/g, "$1")
    .trim();
  if (!cleaned) return null;

  const firstLine = cleaned
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0) ?? cleaned;

  const strippedLine = firstLine
    .replace(/^(?:expression|label|emotion|mood)\s*[:=-]\s*/i, "")
    .replace(/^["'`[\](]+|["'`[\]).!,;:]+$/g, "")
    .trim();

  // 1. Exact case-insensitive match on cleaned line
  for (const label of availableLabels) {
    if (label.toLowerCase() === strippedLine.toLowerCase()) {
      return label;
    }
  }

  // 2. Normalized snake_case match
  const normCandidate = normalizeExpressionLabel(strippedLine);
  if (normCandidate) {
    for (const label of availableLabels) {
      if (normalizeExpressionLabel(label) === normCandidate) {
        return label;
      }
    }
  }

  // 3. Token-boundary substring search (longest label first to avoid "joy" beating "joyful")
  const sorted = [...availableLabels].sort((a, b) => b.length - a.length);
  const loweredFull = cleaned.toLowerCase();
  for (const label of sorted) {
    const pattern = new RegExp(`(^|[^a-z0-9_])${escapeRegExp(label.toLowerCase())}($|[^a-z0-9_])`, "i");
    if (pattern.test(loweredFull)) {
      return label;
    }
  }

  // 4. Normalized token match across full response
  const normFull = normalizeExpressionLabel(cleaned);
  for (const label of sorted) {
    const normLabel = normalizeExpressionLabel(label);
    if (!normLabel) continue;
    const pattern = new RegExp(`(^|_)${escapeRegExp(normLabel)}($|_)`);
    if (pattern.test(normFull)) {
      return label;
    }
  }

  return null;
}
