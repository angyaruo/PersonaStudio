export interface CssSanitizeResult {
  css: string;
  warnings: string[];
}

export interface ScopeCssOptions {
  forceImportant?: boolean;
  messageId?: string;
}

const MAX_CUSTOM_CSS_LENGTH = 32_768;

function stripProhibitedControlChars(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31)) {
      continue;
    }
    out += input[i];
  }
  return out;
}

function isAllowedCssUrl(rawUrl: string): boolean {
  const unquoted = rawUrl.trim().replace(/^['"]|['"]$/g, "").trim();
  const normalized = unquoted.replace(/[\s\r\n]+/g, "").toLowerCase();
  if (!normalized) return false;
  if (
    normalized.startsWith("javascript:")
    || normalized.startsWith("vbscript:")
    || normalized.startsWith("data:text/html")
  ) {
    return false;
  }
  if (
    normalized.startsWith("https://")
    || normalized.startsWith("http://")
    || normalized.startsWith("data:image/")
    || normalized.startsWith("/api/v1/images/")
    || normalized.startsWith("/api/v1/personas/")
  ) {
    return true;
  }
  return false;
}

/**
 * Strips dangerous CSS constructs (javascript:, expression(), @import, closing </style>,
 * disallowed url() schemes, IE behavior/-moz-binding) before scoping & injection.
 */
export function sanitizeUserCss(rawCss: string): CssSanitizeResult {
  const warnings: string[] = [];
  if (typeof rawCss !== "string" || !rawCss.trim()) {
    return { css: "", warnings };
  }

  let css = stripProhibitedControlChars(rawCss);
  if (css.length > MAX_CUSTOM_CSS_LENGTH) {
    css = css.slice(0, MAX_CUSTOM_CSS_LENGTH);
    warnings.push(`Custom CSS truncated to ${MAX_CUSTOM_CSS_LENGTH} characters.`);
  }

  // Strip HTML style-breakout tags and HTML comment wrappers
  if (/<\/?style/i.test(css)) {
    css = css.replace(/<\/?style[^>]*>/gi, "");
    warnings.push("Removed disallowed <style> tag inside CSS.");
  }
  css = css.replace(/<!--|-->/g, "");

  // Remove @import rules (can load external stylesheets and bypass scoping)
  if (/@import\b/i.test(css)) {
    css = css.replace(/@import\b[^;{}]*(?:;|$)/gi, "");
    warnings.push("Removed disallowed @import rule.");
  }

  // Remove legacy IE expression(), behavior, -moz-binding
  if (/expression\s*\(/i.test(css)) {
    css = css.replace(/expression\s*\([^)]*\)/gi, "none");
    warnings.push("Removed disallowed CSS expression().");
  }
  if (/(?:^|[;{\s])(?:behavior|-moz-binding)\s*:/i.test(css)) {
    css = css.replace(/(?:behavior|-moz-binding)\s*:[^;{}]*(?:;|$)/gi, "");
    warnings.push("Removed disallowed behavior/-moz-binding declaration.");
  }

  // Validate url(...) values
  css = css.replace(/url\(\s*([^)]*?)\s*\)/gi, (match, inner: string) => {
    if (isAllowedCssUrl(inner)) {
      return match;
    }
    warnings.push(`Blocked disallowed CSS url(${inner.slice(0, 48)}).`);
    return "none";
  });

  // Catch any lingering javascript:/vbscript:/data:text/html tokens outside url()
  if (/javascript:|vbscript:|data:text\/html/i.test(css)) {
    css = css.replace(/javascript:|vbscript:|data:text\/html/gi, "");
    warnings.push("Stripped unsafe URI scheme token.");
  }

  return { css: css.trim(), warnings };
}

function escapeCssAttrValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function splitTopLevelCommas(selectorList: string): string[] {
  const parts: string[] = [];
  let depthParen = 0;
  let depthBracket = 0;
  let quote: string | null = null;
  let start = 0;

  for (let i = 0; i < selectorList.length; i += 1) {
    const ch = selectorList[i];
    if (quote) {
      if (ch === "\\" && i + 1 < selectorList.length) {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "(") {
      depthParen += 1;
    } else if (ch === ")") {
      depthParen = Math.max(0, depthParen - 1);
    } else if (ch === "[") {
      depthBracket += 1;
    } else if (ch === "]") {
      depthBracket = Math.max(0, depthBracket - 1);
    } else if (ch === "," && depthParen === 0 && depthBracket === 0) {
      parts.push(selectorList.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(selectorList.slice(start));
  return parts.map((s) => s.trim()).filter(Boolean);
}

function scopeSingleSelector(rawSelector: string, scopePrefix: string): string {
  const sel = rawSelector.trim();
  if (!sel) return scopePrefix;

  // Explicit self-reference via & or :scope
  if (sel.includes("&") || /:scope\b/i.test(sel)) {
    return sel.replace(/&/g, scopePrefix).replace(/:scope\b/gi, scopePrefix);
  }

  // Bare host root selectors are remapped to the user bubble so theme snippets
  // targeting :root / body / html cannot bleed into Lumiverse's global UI.
  if (/^(?:html|body|:root)$/i.test(sel)) {
    return scopePrefix;
  }

  // Remap leading `html ` / `body ` / `:root ` prefixes to the persona bubble
  const leadingHostRe = /^(?:html|body|:root)(?=[\s>+~.:[#])/i;
  if (leadingHostRe.test(sel)) {
    const rest = sel.replace(leadingHostRe, "");
    if (/^[\s>+~]/.test(rest)) {
      return `${scopePrefix} ${rest.trim()}`;
    }
    return `${scopePrefix}${rest}`;
  }

  // Leading combinators or pseudo-classes/elements
  if (/^[>+~]/.test(sel)) {
    return `${scopePrefix} ${sel}`;
  }
  if (/^::?/.test(sel)) {
    return `${scopePrefix}${sel}`;
  }

  return `${scopePrefix} ${sel}`;
}

function addImportantToDeclarations(declarationsBlock: string): string {
  const decls: string[] = [];
  let quote: string | null = null;
  let depthParen = 0;
  let start = 0;

  const pushDecl = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx <= 0) {
      decls.push(trimmed);
      return;
    }
    if (/!\s*important\s*$/i.test(trimmed)) {
      decls.push(trimmed);
      return;
    }
    decls.push(`${trimmed} !important`);
  };

  for (let i = 0; i < declarationsBlock.length; i += 1) {
    const ch = declarationsBlock[i];
    if (quote) {
      if (ch === "\\" && i + 1 < declarationsBlock.length) {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "(") {
      depthParen += 1;
    } else if (ch === ")") {
      depthParen = Math.max(0, depthParen - 1);
    } else if (ch === ";" && depthParen === 0) {
      pushDecl(declarationsBlock.slice(start, i));
      start = i + 1;
    }
  }
  pushDecl(declarationsBlock.slice(start));
  return decls.length > 0 ? `${decls.join("; ")};` : "";
}

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function findMatchingBrace(css: string, openIndex: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = openIndex; i < css.length; i += 1) {
    const ch = css[i];
    if (quote) {
      if (ch === "\\" && i + 1 < css.length) {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

const NESTED_CONTAINER_AT_RULES = /^@(?:media|supports|container|layer|document)\b/i;
const PRESERVED_AT_RULES = /^@(?:(?:-webkit-)?keyframes|font-face|property)\b/i;

function transformRuleList(
  css: string,
  scopePrefix: string,
  forceImportant: boolean,
): string {
  const out: string[] = [];
  let cursor = 0;
  const len = css.length;

  while (cursor < len) {
    // Skip whitespace
    while (cursor < len && /\s/.test(css[cursor])) cursor += 1;
    if (cursor >= len) break;

    // Find next `{` or `;` at top level
    let braceIdx = -1;
    let semiIdx = -1;
    let quote: string | null = null;
    for (let i = cursor; i < len; i += 1) {
      const ch = css[i];
      if (quote) {
        if (ch === "\\" && i + 1 < len) {
          i += 1;
          continue;
        }
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === "{") {
        braceIdx = i;
        break;
      } else if (ch === ";") {
        semiIdx = i;
        break;
      }
    }

    // Bare top-level declaration without a selector (e.g. `color: #fff; background: #222;`)
    // Treat as applying directly to the persona's user message bubble!
    if (semiIdx !== -1 && (braceIdx === -1 || semiIdx < braceIdx)) {
      const stmt = css.slice(cursor, semiIdx).trim();
      cursor = semiIdx + 1;
      if (!stmt || stmt.startsWith("@")) {
        continue;
      }
      if (stmt.includes(":")) {
        const body = forceImportant ? addImportantToDeclarations(stmt) : `${stmt};`;
        out.push(`${scopePrefix} { ${body} }`);
      }
      continue;
    }

    if (braceIdx === -1) {
      // Trailing bare declaration without semicolon
      const tail = css.slice(cursor).trim();
      if (tail && !tail.startsWith("@") && tail.includes(":")) {
        const body = forceImportant ? addImportantToDeclarations(tail) : `${tail};`;
        out.push(`${scopePrefix} { ${body} }`);
      }
      break;
    }

    const closeIdx = findMatchingBrace(css, braceIdx);
    if (closeIdx === -1) break;

    const prelude = css.slice(cursor, braceIdx).trim();
    const inner = css.slice(braceIdx + 1, closeIdx);
    cursor = closeIdx + 1;

    if (!prelude) continue;

    if (prelude.startsWith("@")) {
      if (NESTED_CONTAINER_AT_RULES.test(prelude)) {
        const nested = transformRuleList(inner, scopePrefix, forceImportant);
        if (nested.trim()) {
          out.push(`${prelude} {\n${nested}\n}`);
        }
      } else if (PRESERVED_AT_RULES.test(prelude)) {
        // Keep @keyframes / @font-face intact without injecting !important
        out.push(`${prelude} { ${inner.trim()} }`);
      }
      // Drop unknown / disallowed at-rules (e.g. @charset, @namespace, @page)
      continue;
    }

    const selectors = splitTopLevelCommas(prelude).map((sel) =>
      scopeSingleSelector(sel, scopePrefix),
    );
    if (selectors.length === 0) continue;

    const processedBody = forceImportant
      ? addImportantToDeclarations(inner)
      : inner.trim();
    if (!processedBody) continue;
    out.push(`${selectors.join(", ")} { ${processedBody} }`);
  }

  return out.join("\n");
}

/**
 * Builds the exact CSS attribute selector prefix targeting ONLY user messages sent by
 * the given persona.
 */
export function buildPersonaUserMessageScopeSelector(
  personaId: string,
  messageId?: string,
): string {
  const safeId = escapeCssAttrValue(personaId);
  if (messageId) {
    return `[data-message-id="${escapeCssAttrValue(messageId)}"][data-part="user"][data-persona-studio-persona="${safeId}"]`;
  }
  return `[data-message-id][data-part="user"][data-persona-studio-persona="${safeId}"]`;
}

/**
 * Sanitizes and scopes user-authored custom CSS so it ONLY affects user messages
 * sent while the specified persona is active, never character messages or Lumiverse UI.
 */
export function scopeCssToPersonaUserMessages(
  rawCss: string,
  personaId: string,
  options?: ScopeCssOptions,
): CssSanitizeResult {
  const sanitized = sanitizeUserCss(rawCss);
  if (!sanitized.css) {
    return { css: "", warnings: sanitized.warnings };
  }
  const scopePrefix = buildPersonaUserMessageScopeSelector(personaId, options?.messageId);
  const withoutComments = stripCssComments(sanitized.css);
  const scoped = transformRuleList(
    withoutComments,
    scopePrefix,
    options?.forceImportant ?? true,
  );
  return {
    css: scoped,
    warnings: sanitized.warnings,
  };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface SignatureTemplateVars {
  personaName: string;
  personaTitle?: string;
  expression?: string;
  timestamp?: string;
}

/**
 * Interpolates supported forum-signature placeholders with HTML-escaped values.
 * The returned HTML is subsequently passed through `ctx.dom.inject()` (DOMPurify).
 */
export function renderSignatureHtml(
  template: string,
  vars: SignatureTemplateVars,
): string {
  if (!template || !template.trim()) return "";
  const replacements: Record<string, string> = {
    persona_name: escapeHtml(vars.personaName || ""),
    persona_title: escapeHtml(vars.personaTitle || ""),
    expression: escapeHtml(vars.expression || ""),
    timestamp: escapeHtml(vars.timestamp || ""),
  };
  return template.replace(/\{\{\s*(persona_name|persona_title|expression|timestamp)\s*\}\}/gi, (_, key: string) => {
    return replacements[key.toLowerCase()] ?? "";
  });
}
