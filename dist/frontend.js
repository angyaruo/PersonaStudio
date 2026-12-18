// src/shared/types.ts
var EXTENSION_ID = "persona_studio";
var GLOBAL_ADDONS_BUCKET_ID = "__global__";
function isBackendMessage(raw) {
  if (typeof raw !== "object" || raw === null)
    return false;
  const t = raw.type;
  return t === "ps:snapshot" || t === "ps:models" || t === "ps:toast" || t === "ps:error";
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
function imageUrlFromId(imageId) {
  return `/api/v1/images/${encodeURIComponent(imageId)}`;
}

// src/frontend/helpers.ts
function uint8ArrayToDataUrl(bytes, mimeType) {
  const safeMime = (mimeType || "image/png").trim() || "image/png";
  const CHUNK_SIZE = 32768;
  const parts = [];
  for (let i = 0;i < bytes.length; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, i + CHUNK_SIZE);
    let chunk = "";
    for (let j = 0;j < slice.length; j += 1) {
      chunk += String.fromCharCode(slice[j]);
    }
    parts.push(chunk);
  }
  const binary = parts.join("");
  const base64 = typeof btoa === "function" ? btoa(binary) : "";
  return `data:${safeMime};base64,${base64}`;
}
function el(tag, opts, children) {
  const node = document.createElement(tag);
  if (opts?.className)
    node.className = opts.className;
  if (opts?.text !== undefined)
    node.textContent = opts.text;
  if (opts?.attrs) {
    for (const [k, v] of Object.entries(opts.attrs)) {
      node.setAttribute(k, v);
    }
  }
  if (opts?.onClick)
    node.addEventListener("click", opts.onClick);
  if (opts?.onChange)
    node.addEventListener("change", opts.onChange);
  if (opts?.onInput)
    node.addEventListener("input", opts.onInput);
  if (children) {
    for (const child of children) {
      if (child === null || child === undefined || child === false)
        continue;
      if (typeof child === "string") {
        node.appendChild(document.createTextNode(child));
      } else {
        node.appendChild(child);
      }
    }
  }
  return node;
}
function svgIcon(svgMarkup, extraClass, color) {
  const span = document.createElement("span");
  span.className = extraClass ? `ps-icon ${extraClass}` : "ps-icon";
  span.setAttribute("aria-hidden", "true");
  if (color)
    span.style.color = color;
  span.innerHTML = svgMarkup;
  return span;
}
function registerHostDomDecorator(ctx, spec) {
  const uiAny = ctx.ui;
  if (typeof uiAny?.registerDomDecorator === "function") {
    return uiAny.registerDomDecorator(spec);
  }
  const ctxAny = ctx;
  if (typeof ctxAny?.registerDomDecorator === "function") {
    const handle = ctxAny.registerDomDecorator({
      target: `[data-spindle-mount="${spec.mount}"]`,
      decorate: (anchor) => {
        const root = document.createElement("span");
        anchor.appendChild(root);
        const cleanup = spec.render(root, {
          mount: spec.mount,
          scope: anchor.getAttribute("data-spindle-scope") ?? "",
          node: anchor,
          root
        });
        return () => {
          if (typeof cleanup === "function")
            cleanup();
          root.remove();
        };
      }
    });
    return () => handle.destroy();
  }
  return () => {};
}
function registerHostIntent(ctx, name, handler) {
  const uiAny = ctx.ui;
  if (typeof uiAny?.registerHostIntentHandler === "function") {
    return uiAny.registerHostIntentHandler(name, handler);
  }
  return () => {};
}
function extractPersonaIdFromAvatarUrl(url) {
  const match = url.match(/\/api\/v1\/personas\/([^/?#]+)\/avatar/i);
  return match ? decodeURIComponent(match[1]) : null;
}
function extractImageIdFromUrl(url) {
  const match = url.match(/\/api\/v1\/images\/([^/?#]+)/i);
  return match ? decodeURIComponent(match[1]) : null;
}
function extractPersonaIdFromEditorScope(scope) {
  const match = scope.match(/^persona-editor:([^:]+):tab$/);
  return match ? match[1] : null;
}
function resolvePersonaIdFromPreviewDetail(snapshot, detail) {
  const url = typeof detail.imageUrl === "string" ? detail.imageUrl : "";
  if (!url)
    return null;
  if (/\/api\/v1\/characters\//i.test(url)) {
    return null;
  }
  const directPersonaId = extractPersonaIdFromAvatarUrl(url);
  if (directPersonaId) {
    return directPersonaId;
  }
  const imageId = extractImageIdFromUrl(url);
  if (imageId && snapshot) {
    for (const p of snapshot.personas) {
      if (p.imageId === imageId)
        return p.id;
    }
    for (const [personaId, pData] of Object.entries(snapshot.store.personas)) {
      if (pData.altAvatars.some((a) => a.imageId === imageId) || pData.expressions.some((e) => e.imageId === imageId) || pData.gallery.some((g) => g.imageId === imageId)) {
        return personaId;
      }
    }
  }
  return null;
}

// src/frontend/styles.ts
var STUDIO_ICON_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="8" r="4"/><path d="M3.5 20c1.4-3.8 4.4-5.5 7.5-5.5s6.1 1.7 7.5 5.5"/><path d="M18.5 3.5l.8 1.7 1.7.8-1.7.8-.8 1.7-.8-1.7-1.7-.8 1.7-.8.8-1.7z"/></svg>';
var GALLERY_STACK_ICON_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="3" width="15" height="13" rx="2"/><path d="M6 12l4-3.5 3.5 3 2.5-2 5 4.5"/><circle cx="10.5" cy="7.5" r="1.1"/><path d="M3 8v10a2 2 0 0 0 2 2h12"/></svg>';
var AVATAR_SWAP_ICON_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="9" r="3.2"/><path d="M6.5 18.2c1.2-2.4 3.2-3.7 5.5-3.7s4.3 1.3 5.5 3.7"/><circle cx="12" cy="12" r="9"/></svg>';
var EXPRESSION_ICON_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="9" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="10" r="1" fill="currentColor" stroke="none"/><path d="M8.5 14.5c1 1.6 2.2 2.2 3.5 2.2s2.5-.6 3.5-2.2"/></svg>';
var FOLDER_ICON_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4.2l2 2.2H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/></svg>';
var FOLDER_PLUS_ICON_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4.2l2 2.2H19a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"/><path d="M12 11v5"/><path d="M9.5 13.5h5"/></svg>';
var CHEVRON_RIGHT_ICON_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
var REGEX_ICON_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M17 4v8"/><path d="M13.5 6l7 4"/><path d="M20.5 6l-7 4"/><circle cx="7" cy="17" r="2.2"/><path d="M4 10l3-6"/><path d="M12 20l2-4"/></svg>';
var STYLE_ICON_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a9 9 0 0 0 0 18h1.5a2.5 2.5 0 0 0 0-5H13a1.5 1.5 0 0 1 0-3h3a5 5 0 0 0 5-5c0-2.8-3.6-5-9-5z"/><circle cx="8" cy="10.5" r="1" fill="currentColor" stroke="none"/><circle cx="11.5" cy="7.5" r="1" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r="1" fill="currentColor" stroke="none"/></svg>';
var WAND_ICON_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4l5 5L8 21l-5-5L15 4z"/><path d="M12.5 6.5l5 5"/><path d="M5 3v3"/><path d="M3.5 4.5h3"/><path d="M19 15v3"/><path d="M17.5 16.5h3"/></svg>';
var UPLOAD_ICON_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4"/><path d="M7 9l5-5 5 5"/><path d="M4 20h16"/></svg>';
var STAR_ICON_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.9L12 3z"/></svg>';
var STAR_FILLED_ICON_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l2.7 5.5 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.8 1-6.1-4.4-4.3 6.1-.9L12 3z"/></svg>';
var TRASH_ICON_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M7 7l1 13h8l1-13"/></svg>';
var POWER_ICON_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v9"/><path d="M6.4 6.4a8 8 0 1 0 11.2 0"/></svg>';
var PERSONA_STUDIO_CSS = `
.ps-root {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  color: var(--lumiverse-text, #e8e9f0);
  font-family: var(--lumiverse-font-sans, system-ui, -apple-system, sans-serif);
  font-size: 13px;
  line-height: 1.45;
  box-sizing: border-box;
}

.ps-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 0;
  flex-shrink: 0;
}

.ps-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.ps-title {
  font-size: 14px;
  font-weight: 600;
  margin: 0;
  color: var(--lumiverse-text-strong, var(--lumiverse-text, #f7f8fc));
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.ps-subtitle {
  font-size: 11px;
  color: var(--lumiverse-text-muted, var(--lumiverse-text-dim, #9aa0b4));
  margin: 0;
}

.ps-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ps-col {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

/* Sleek icon-led studio drawer tab bar */
.ps-tabs {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 4px;
  border-bottom: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.1));
  padding-bottom: 8px;
}

.ps-tab-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 34px;
  border: 1px solid transparent;
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.04));
  color: var(--lumiverse-text-dim, #aeb4c7);
  padding: 0 6px;
  border-radius: 8px;
  cursor: pointer;
  font-size: 11px;
  font-weight: 500;
  transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}

.ps-tab-btn:hover {
  background: var(--lumiverse-fill, rgba(255, 255, 255, 0.08));
  color: var(--lumiverse-text, #f0f2f8);
}

.ps-tab-btn.ps-active {
  background: var(--lumiverse-primary-010, rgba(124, 110, 246, 0.2));
  border-color: var(--lumiverse-primary, #7c6ef6);
  color: var(--lumiverse-primary, #d7d1ff);
}

.ps-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.12));
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.05));
  color: var(--lumiverse-text, #eceef5);
  padding: 5px 10px;
  border-radius: 7px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.ps-btn:hover {
  background: var(--lumiverse-fill, rgba(255, 255, 255, 0.11));
}

.ps-btn-icon {
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: 7px;
}

.ps-btn-primary {
  background: var(--lumiverse-primary, #7c6ef6);
  border-color: var(--lumiverse-primary, #7c6ef6);
  color: var(--lumiverse-primary-contrast, #ffffff);
}

.ps-btn-primary:hover {
  filter: brightness(1.08);
}

.ps-btn-danger {
  background: rgba(235, 77, 92, 0.14);
  border-color: rgba(235, 77, 92, 0.4);
  color: #ff9ba4;
}

.ps-btn-sm {
  padding: 3px 7px;
  font-size: 11px;
}

.ps-input,
.ps-select,
.ps-textarea {
  background: var(--lumiverse-input-bg, var(--lumiverse-bg, rgba(14, 16, 24, 0.65)));
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.14));
  color: var(--lumiverse-text, #eceef5);
  border-radius: 7px;
  padding: 6px 8px;
  font-size: 12px;
  font-family: inherit;
  box-sizing: border-box;
}

.ps-textarea {
  width: 100%;
  min-height: 88px;
  resize: vertical;
  font-family: var(--lumiverse-font-mono, ui-monospace, SFMono-Regular, monospace);
}

.ps-card {
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.035));
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.09));
  border-radius: 9px;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ps-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 8px;
}

.ps-thumb-card {
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.04));
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.1));
  border-radius: 8px;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.ps-thumb-card.ps-selected {
  border-color: var(--lumiverse-primary, #7c6ef6);
  box-shadow: 0 0 0 1px var(--lumiverse-primary, #7c6ef6);
}

.ps-thumb-img {
  width: 100%;
  aspect-ratio: 1 / 1;
  object-fit: cover;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.25);
}

.ps-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 11px;
  background: var(--lumiverse-primary-010, rgba(124, 110, 246, 0.2));
  color: var(--lumiverse-primary, #d6d0ff);
}

.ps-banner-warn {
  background: rgba(240, 173, 78, 0.14);
  border: 1px solid rgba(240, 173, 78, 0.4);
  color: #ffdca8;
  border-radius: 7px;
  padding: 8px 10px;
  font-size: 12px;
}

.ps-banner-danger {
  background: rgba(235, 77, 92, 0.16);
  border: 1px solid rgba(235, 77, 92, 0.45);
  color: #ffb0b8;
  border-radius: 7px;
  padding: 8px 10px;
  font-size: 12px;
}

/* Native-matching composer expression icon button (mirrors InputArea .attachBtn) */
.ps-composer-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border: none;
  border-radius: var(--lcs-radius, 14px);
  background: transparent;
  color: var(--lumiverse-text-dim, rgba(230, 230, 240, 0.55));
  cursor: pointer;
  flex-shrink: 0;
  padding: 0;
  transition: color 120ms ease, background 120ms ease;
}

.ps-composer-btn:hover {
  color: var(--lumiverse-text, rgba(230, 230, 240, 0.92));
  background: var(--lumiverse-fill, rgba(255, 255, 255, 0.06));
}

.ps-composer-btn.ps-has-queue {
  color: var(--lumiverse-primary, #8c82ff);
  background: var(--lumiverse-primary-010, rgba(140, 130, 255, 0.14));
}

.ps-composer-thumb {
  width: 22px;
  height: 22px;
  border-radius: 999px;
  object-fit: cover;
  border: 1.5px solid var(--lumiverse-primary, #8c82ff);
}

.ps-composer-dot {
  position: absolute;
  top: 7px;
  right: 7px;
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--lumiverse-primary, #8c82ff);
  box-shadow: 0 0 0 2px var(--lumiverse-bg, #14141d);
}

/* Compact 3x2 SVG icon pad for PersonaEditor topRow (keeps Name & Title full width!) */
.ps-editor-icon-grid {
  display: grid;
  grid-template-columns: repeat(3, 26px);
  grid-auto-rows: 26px;
  gap: 4px;
  flex-shrink: 0;
  align-items: center;
  justify-items: center;
}

.ps-editor-icon-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: 7px;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.1));
  background: var(--lumiverse-bg, rgba(255, 255, 255, 0.04));
  color: var(--lumiverse-text-muted, var(--lumiverse-text-dim, #aeb4c7));
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
}

.ps-editor-icon-btn:hover {
  background: var(--lumiverse-primary-010, rgba(124, 110, 246, 0.18));
  border-color: var(--lumiverse-primary, #7c6ef6);
  color: var(--lumiverse-text, #ffffff);
}

.ps-editor-icon-btn.ps-primary-icon {
  color: var(--lumiverse-primary, #a59bff);
  border-color: var(--lumiverse-primary-020, rgba(124, 110, 246, 0.35));
}

/* Native Connection-Folder / Prompt-Category Accordion Styles */
.ps-folder-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.ps-folder-header-row {
  display: flex;
  align-items: center;
  gap: 4px;
}

.ps-folder-accordion-btn {
  appearance: none;
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
  padding: 5px 8px;
  border-radius: 8px;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.08));
  background: var(--lumiverse-fill-medium, rgba(0, 0, 0, 0.2));
  color: var(--lumiverse-text-muted, #aeb4c7);
  cursor: pointer;
  text-align: left;
  transition: background 0.14s ease, border-color 0.14s ease;
}

.ps-folder-accordion-btn:hover {
  background: var(--lumiverse-fill-strong, rgba(255, 255, 255, 0.07));
}

.ps-folder-chevron {
  display: inline-flex;
  align-items: center;
  color: var(--lumiverse-text-dim, #8d93a8);
  transition: transform 0.15s ease;
  flex-shrink: 0;
}

.ps-folder-chevron-open {
  transform: rotate(90deg);
}

.ps-folder-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.45px;
  color: var(--lumiverse-text-muted, #bfc4d6);
  flex: 1;
  min-width: 0;
}

.ps-folder-count {
  font-size: 10px;
  color: var(--lumiverse-text-dim, #8d93a8);
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.06));
  border-radius: 999px;
  padding: 1px 6px;
  line-height: 1.5;
  flex-shrink: 0;
}

.ps-folder-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  display: inline-block;
  flex-shrink: 0;
}

/* Native Add-Ons Library Modal Folder Bar */
.ps-native-folder-bar {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.08));
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.025));
}

.ps-native-folder-chips {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.ps-folder-chip {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: 999px;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.1));
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.04));
  color: var(--lumiverse-text-muted, #aeb4c7);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.ps-folder-chip:hover {
  background: var(--lumiverse-fill, rgba(255, 255, 255, 0.09));
  color: var(--lumiverse-text, #f0f2f8);
}

.ps-folder-chip.ps-active {
  background: var(--lumiverse-primary-010, rgba(124, 110, 246, 0.22));
  border-color: var(--lumiverse-primary, #7c6ef6);
  color: var(--lumiverse-text, #ffffff);
}

.ps-native-card-folder-row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  padding-top: 4px;
  margin-top: 2px;
  border-top: 1px dashed var(--lumiverse-border, rgba(255, 255, 255, 0.07));
}

.ps-native-folder-select {
  background: var(--lumiverse-bg, rgba(14, 16, 24, 0.7));
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.12));
  color: var(--lumiverse-text-muted, #cfd4e4);
  border-radius: 6px;
  padding: 2px 6px;
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
}

/* Input Box Persona Add-Ons Popover Folder Accordion Header */
.ps-popover-folder-row {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 4px;
}

.ps-popover-folder-btn {
  appearance: none;
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
  padding: 4px 7px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.04));
  color: var(--lumiverse-text-muted, #aeb4c7);
  cursor: pointer;
  text-align: left;
  transition: background 0.12s ease, border-color 0.12s ease;
}

.ps-popover-folder-btn:hover {
  background: var(--lumiverse-fill, rgba(255, 255, 255, 0.08));
  border-color: var(--lumiverse-border, rgba(255, 255, 255, 0.08));
}

.ps-popover-folder-toggle {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border-radius: 6px;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.08));
  background: transparent;
  color: var(--lumiverse-text-dim, #8d93a8);
  cursor: pointer;
  flex-shrink: 0;
}

.ps-popover-folder-toggle:hover {
  background: var(--lumiverse-fill, rgba(255, 255, 255, 0.09));
  color: var(--lumiverse-primary, #a59bff);
}

.ps-popover-folder-toggle.ps-on {
  color: var(--lumiverse-primary, #a59bff);
  border-color: var(--lumiverse-primary-020, rgba(124, 110, 246, 0.4));
}

/* Floating Sprite Portrait */
.ps-portrait {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  width: 184px;
  border-radius: 10px;
  background: var(--lumiverse-surface, rgba(20, 22, 32, 0.92));
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.14));
  color: var(--lumiverse-text, #eceef5);
  box-sizing: border-box;
}

.ps-portrait-img {
  width: 100%;
  aspect-ratio: 3 / 4;
  object-fit: cover;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.3);
}

.ps-sig-slot {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px dashed var(--lumiverse-border, rgba(255, 255, 255, 0.12));
  font-size: 12px;
}

.ps-preview-bubble {
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.14));
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.04));
}

.ps-empty {
  color: var(--lumiverse-text-muted, #9aa0b4);
  font-size: 12px;
  text-align: center;
  padding: 12px;
}
`;

// src/frontend/addon-folders-enhancer.ts
function stampExt(node, role) {
  node.setAttribute("data-spindle-ext", EXTENSION_ID);
  node.setAttribute("data-ps-native-role", role);
  return node;
}
function getPersonaBucketData(snapshot, bucketId) {
  const data = snapshot.store.personas[bucketId];
  return {
    folders: [...data?.addonFolders ?? []].sort((a, b) => a.sortOrder - b.sortOrder),
    assignments: data?.addonFolderAssignments ?? {}
  };
}
function detectModalKindAndBucket(modalEl, snapshot) {
  const hasPersonaOutlet = modalEl.querySelector('[id^="persona-addon-outlet-"]') !== null;
  const titleEl = modalEl.querySelector('[class*="title" i]');
  const titleText = (titleEl?.textContent ?? "").trim();
  const hasAddonCards = modalEl.querySelector('[class*="addonCard" i]') !== null;
  const hasGlobalIndicator = modalEl.querySelector('[class*="globalIndicator" i]') !== null;
  if (hasPersonaOutlet || /add-?ons/i.test(titleText)) {
    const isGlobalOnly = !hasPersonaOutlet && (/global\s+add-?ons/i.test(titleText) || hasGlobalIndicator && !/—|-/.test(titleText));
    if (isGlobalOnly) {
      return { kind: "global", bucketId: GLOBAL_ADDONS_BUCKET_ID, persona: null };
    }
    const strippedName = titleText.replace(/\s*[—–-]\s*add-?ons.*$/i, "").trim();
    const matchedPersona = snapshot.personas.find((p) => p.name.trim().toLowerCase() === strippedName.toLowerCase()) ?? snapshot.personas.find((p) => p.id === snapshot.activePersonaId) ?? snapshot.personas[0] ?? null;
    if (matchedPersona) {
      return { kind: "persona", bucketId: matchedPersona.id, persona: matchedPersona };
    }
  }
  if (hasAddonCards && hasGlobalIndicator) {
    return { kind: "global", bucketId: GLOBAL_ADDONS_BUCKET_ID, persona: null };
  }
  return null;
}
function extractNativeModalCards(bodyEl, snapshot, modalInfo, assignments) {
  const cards = Array.from(bodyEl.children).filter((child) => child instanceof HTMLElement && !child.hasAttribute("data-spindle-ext") && /addonCard/i.test(child.className));
  const items = [];
  const usedLocalIds = new Set;
  const usedGlobalIds = new Set;
  const localAddons = modalInfo.persona?.localAddons ?? [];
  const globalByLabel = new Map;
  for (const g of snapshot.globalAddons) {
    const k = g.label.trim().toLowerCase();
    const list = globalByLabel.get(k) ?? [];
    list.push(g.id);
    globalByLabel.set(k, list);
  }
  for (const card of cards) {
    const isGlobalCard = modalInfo.kind === "global" || /addonCardGlobal/i.test(card.className);
    const outletInput = card.querySelector('input[id^="persona-addon-outlet-"]');
    const labelInput = card.querySelector('input[class*="addonLabelInput" i]');
    const globalLabelSpan = card.querySelector('[class*="globalAddonLabel" i]');
    const label = (labelInput?.value ?? globalLabelSpan?.textContent ?? "").trim();
    let addonId = null;
    const kind = isGlobalCard ? "global" : "local";
    if (kind === "local") {
      if (outletInput?.id) {
        addonId = outletInput.id.slice("persona-addon-outlet-".length);
      }
      if (!addonId) {
        const match = localAddons.find((a) => !usedLocalIds.has(a.id) && a.label.trim().toLowerCase() === label.toLowerCase());
        addonId = match?.id ?? null;
      }
      if (addonId)
        usedLocalIds.add(addonId);
    } else {
      const candidates = globalByLabel.get(label.toLowerCase()) ?? [];
      addonId = candidates.find((id) => !usedGlobalIds.has(id)) ?? candidates[0] ?? null;
      if (addonId)
        usedGlobalIds.add(addonId);
    }
    if (!addonId)
      continue;
    const enabled = !/addonCardDisabled/i.test(card.className);
    const folderId = assignments[makeAddonAssignmentKey(kind, addonId)] ?? null;
    items.push({ element: card, kind, id: addonId, label, enabled, folderId });
  }
  return items;
}
function extractPopoverAddonButtons(popoverEl, snapshot, persona, assignments) {
  const buttons = Array.from(popoverEl.children).filter((child) => child instanceof HTMLElement && child.tagName === "BUTTON" && !child.hasAttribute("data-spindle-ext") && /popRowBtn/i.test(child.className));
  const dividerIdx = Array.from(popoverEl.children).findIndex((c) => /popDivider|quickSetName/i.test(c.className ?? ""));
  const globalLabelMap = new Map(snapshot.globalAddons.map((g) => [g.id, g.label]));
  const attachedGlobals = persona.attachedGlobalAddons.map((att) => ({
    id: att.id,
    label: (globalLabelMap.get(att.id) ?? "").trim()
  }));
  const usedLocal = new Set;
  const usedGlobal = new Set;
  const items = [];
  for (const btn of buttons) {
    const childIdx = Array.from(popoverEl.children).indexOf(btn);
    const preferGlobal = dividerIdx !== -1 && childIdx > dividerIdx;
    const textSpans = Array.from(btn.querySelectorAll('[class*="personaMain" i] span'));
    const labelText = (textSpans[textSpans.length - 1]?.textContent ?? btn.textContent ?? "").replace(/\b(ON|OFF)\s*$/i, "").trim();
    const metaText = (btn.querySelector('[class*="popMeta" i]')?.textContent ?? "").trim().toUpperCase();
    const enabled = metaText === "ON" || /popRowBtnActive/i.test(btn.className);
    let kind = preferGlobal ? "global" : "local";
    let addonId = null;
    if (!preferGlobal) {
      const localMatch = persona.localAddons.find((a) => !usedLocal.has(a.id) && a.label.trim().toLowerCase() === labelText.toLowerCase());
      if (localMatch) {
        addonId = localMatch.id;
        usedLocal.add(localMatch.id);
      }
    }
    if (!addonId) {
      const globalMatch = attachedGlobals.find((g) => !usedGlobal.has(g.id) && g.label.toLowerCase() === labelText.toLowerCase());
      if (globalMatch) {
        kind = "global";
        addonId = globalMatch.id;
        usedGlobal.add(globalMatch.id);
      }
    }
    if (!addonId && preferGlobal) {
      const localFallback = persona.localAddons.find((a) => !usedLocal.has(a.id) && a.label.trim().toLowerCase() === labelText.toLowerCase());
      if (localFallback) {
        kind = "local";
        addonId = localFallback.id;
        usedLocal.add(localFallback.id);
      }
    }
    if (!addonId)
      continue;
    const folderId = assignments[makeAddonAssignmentKey(kind, addonId)] ?? null;
    items.push({ element: btn, kind, id: addonId, label: labelText, enabled, folderId });
  }
  return items;
}
function createAddonFoldersEnhancer(ctx, callbacks) {
  const disposers = [];
  const trackedModals = new Map;
  let composerRoot = null;
  let composerObserver = null;
  let popoverApplying = false;
  let lastPopoverSig = "";
  let currentPopoverEl = null;
  const popoverTouchedRows = new Set;
  const popoverInjectedNodes = new Set;
  const localCollapsedOverrides = new Map;
  let uncategorizedCollapsed = false;
  function isFolderCollapsed(bucketId, folder) {
    const key = `${bucketId}:${folder.id}`;
    return localCollapsedOverrides.has(key) ? localCollapsedOverrides.get(key) : folder.collapsed;
  }
  function toggleFolderCollapse(bucketId, folderId) {
    const liveFolder = callbacks.getSnapshot()?.store.personas[bucketId]?.addonFolders.find((f) => f.id === folderId);
    const current = liveFolder ? isFolderCollapsed(bucketId, liveFolder) : Boolean(localCollapsedOverrides.get(`${bucketId}:${folderId}`));
    const next = !current;
    localCollapsedOverrides.set(`${bucketId}:${folderId}`, next);
    callbacks.send({
      type: "ps:folders:update",
      personaId: bucketId,
      folderId,
      patch: { collapsed: next }
    });
    refreshAll(callbacks.getSnapshot());
  }
  function cleanupModalArtifacts(state) {
    for (const node of state.injectedBodyNodes) {
      node.remove();
    }
    state.injectedBodyNodes.clear();
    for (const row of state.injectedCardRows) {
      row.remove();
    }
    state.injectedCardRows.clear();
    for (const card of state.touchedCards) {
      card.style.removeProperty("order");
      card.style.removeProperty("display");
    }
    state.touchedCards.clear();
  }
  function syncNativeModal(state, snapshot) {
    if (!snapshot)
      return;
    const modalInfo = detectModalKindAndBucket(state.modalEl, snapshot);
    if (!modalInfo) {
      if (state.lastSignature !== "") {
        state.lastSignature = "";
        state.root.innerHTML = "";
        cleanupModalArtifacts(state);
      }
      return;
    }
    const bodyEl = state.modalEl.querySelector('[class*="body" i]');
    if (!bodyEl)
      return;
    state.bodyEl = bodyEl;
    if (!state.bodyObserver && typeof MutationObserver !== "undefined") {
      const obs = new MutationObserver(() => {
        if (popoverApplying)
          return;
        syncNativeModal(state, callbacks.getSnapshot());
      });
      obs.observe(bodyEl, { childList: true });
      state.bodyObserver = obs;
    }
    const { folders, assignments } = getPersonaBucketData(snapshot, modalInfo.bucketId);
    const validFolderIds = new Set(folders.map((f) => f.id));
    const cards = extractNativeModalCards(bodyEl, snapshot, modalInfo, assignments);
    if (state.selectedFilter !== "all" && state.selectedFilter !== "uncategorized" && !validFolderIds.has(state.selectedFilter)) {
      state.selectedFilter = "all";
    }
    const sig = JSON.stringify({
      bucketId: modalInfo.bucketId,
      filter: state.selectedFilter,
      showCreateRow: state.showCreateRow,
      uncatCollapsed: uncategorizedCollapsed,
      folders: folders.map((f) => [f.id, f.name, f.color, isFolderCollapsed(modalInfo.bucketId, f)]),
      cards: cards.map((c) => [c.kind, c.id, c.folderId, c.enabled])
    });
    if (sig === state.lastSignature)
      return;
    state.lastSignature = sig;
    popoverApplying = true;
    try {
      state.root.innerHTML = "";
      const bar = el("div", {
        className: "ps-native-folder-bar",
        attrs: { "data-ps-native-modal-folders": modalInfo.bucketId }
      });
      const countsByFolder = new Map;
      let uncatCount = 0;
      for (const c of cards) {
        if (c.folderId && validFolderIds.has(c.folderId)) {
          countsByFolder.set(c.folderId, (countsByFolder.get(c.folderId) ?? 0) + 1);
        } else {
          uncatCount += 1;
        }
      }
      const chips = el("div", { className: "ps-native-folder-chips" }, [
        el("button", {
          className: state.selectedFilter === "all" ? "ps-folder-chip ps-active" : "ps-folder-chip",
          attrs: { type: "button", "data-ps-modal-filter": "all" },
          onClick: () => {
            state.selectedFilter = "all";
            syncNativeModal(state, callbacks.getSnapshot());
          }
        }, [
          svgIcon(FOLDER_ICON_SVG),
          el("span", { text: "All" }),
          el("span", { className: "ps-folder-count", text: String(cards.length) })
        ]),
        ...folders.map((folder) => el("button", {
          className: state.selectedFilter === folder.id ? "ps-folder-chip ps-active" : "ps-folder-chip",
          attrs: { type: "button", "data-ps-modal-filter": folder.id },
          onClick: () => {
            state.selectedFilter = folder.id;
            syncNativeModal(state, callbacks.getSnapshot());
          }
        }, [
          el("span", { className: "ps-folder-dot", attrs: { style: `background:${folder.color}` } }),
          el("span", { text: folder.name }),
          el("span", {
            className: "ps-folder-count",
            text: String(countsByFolder.get(folder.id) ?? 0)
          })
        ])),
        folders.length > 0 ? el("button", {
          className: state.selectedFilter === "uncategorized" ? "ps-folder-chip ps-active" : "ps-folder-chip",
          attrs: { type: "button", "data-ps-modal-filter": "uncategorized" },
          onClick: () => {
            state.selectedFilter = "uncategorized";
            syncNativeModal(state, callbacks.getSnapshot());
          }
        }, [
          el("span", { text: "Uncategorized" }),
          el("span", { className: "ps-folder-count", text: String(uncatCount) })
        ]) : null,
        el("button", {
          className: "ps-btn ps-btn-icon",
          attrs: {
            type: "button",
            title: "Create Add-on Folder",
            "aria-label": "Create Add-on Folder",
            "data-ps-modal-new-folder-btn": "true"
          },
          onClick: () => {
            state.showCreateRow = !state.showCreateRow;
            syncNativeModal(state, callbacks.getSnapshot());
          }
        }, [svgIcon(FOLDER_PLUS_ICON_SVG)]),
        el("button", {
          className: "ps-btn ps-btn-icon",
          attrs: {
            type: "button",
            title: 'Auto-group add-ons by "Prefix : Name"',
            "aria-label": "Auto-group add-ons",
            "data-ps-modal-autogroup-btn": "true"
          },
          onClick: () => {
            callbacks.send({ type: "ps:folders:auto_group", personaId: modalInfo.bucketId });
          }
        }, [svgIcon(WAND_ICON_SVG)])
      ]);
      bar.appendChild(chips);
      if (state.showCreateRow) {
        const nameInput = el("input", {
          className: "ps-input",
          attrs: {
            type: "text",
            placeholder: "Folder name (e.g. Outfits, Abilities)",
            "data-ps-modal-folder-name": "true"
          }
        });
        const colorInput = el("input", {
          className: "ps-input",
          attrs: { type: "color", value: "#8b7cf8" }
        });
        bar.appendChild(el("div", { className: "ps-row" }, [
          nameInput,
          colorInput,
          el("button", {
            className: "ps-btn ps-btn-sm ps-btn-primary",
            text: "Create",
            attrs: { type: "button", "data-ps-modal-folder-submit": "true" },
            onClick: () => {
              const name = nameInput.value.trim();
              if (!name)
                return;
              state.showCreateRow = false;
              callbacks.send({
                type: "ps:folders:create",
                personaId: modalInfo.bucketId,
                name,
                color: colorInput.value
              });
            }
          })
        ]));
      }
      state.root.appendChild(bar);
      state.root.style.order = "1";
      cleanupModalArtifacts(state);
      const modalHeaderEl = state.modalEl.querySelector(':scope > [class*="header" i]');
      const modalFooterEl = state.modalEl.querySelector(':scope > [class*="footer" i]');
      if (modalHeaderEl) {
        modalHeaderEl.style.order = "0";
        state.touchedCards.add(modalHeaderEl);
      }
      bodyEl.style.order = "2";
      state.touchedCards.add(bodyEl);
      if (modalFooterEl) {
        modalFooterEl.style.order = "3";
        state.touchedCards.add(modalFooterEl);
      }
      const hasFolders = folders.length > 0;
      if (hasFolders && cards.length > 0) {
        const folderOrderBase = new Map;
        folders.forEach((f, idx) => folderOrderBase.set(f.id, 100 + idx * 100));
        const uncatBase = 100 + folders.length * 100;
        if (state.selectedFilter === "all") {
          for (const folder of folders) {
            const members = cards.filter((c) => c.folderId === folder.id);
            if (members.length === 0)
              continue;
            const collapsed = isFolderCollapsed(modalInfo.bucketId, folder);
            const activeMembers = members.filter((m) => m.enabled).length;
            const headerRow = stampExt(el("div", {
              className: "ps-folder-header-row",
              attrs: {
                "data-ps-native-folder-header": folder.id,
                style: `order:${folderOrderBase.get(folder.id)}`
              }
            }, [
              el("button", {
                className: "ps-folder-accordion-btn",
                attrs: { type: "button", "data-ps-accordion-toggle": folder.id },
                onClick: () => toggleFolderCollapse(modalInfo.bucketId, folder.id)
              }, [
                svgIcon(CHEVRON_RIGHT_ICON_SVG, collapsed ? "ps-folder-chevron" : "ps-folder-chevron ps-folder-chevron-open"),
                svgIcon(FOLDER_ICON_SVG, undefined, folder.color),
                el("span", { className: "ps-folder-name", text: folder.name }),
                el("span", {
                  className: "ps-folder-count",
                  text: `${activeMembers}/${members.length}`
                })
              ])
            ]), "modal-folder-header");
            bodyEl.appendChild(headerRow);
            state.injectedBodyNodes.add(headerRow);
          }
          if (uncatCount > 0) {
            const uncatHeader = stampExt(el("div", {
              className: "ps-folder-header-row",
              attrs: {
                "data-ps-native-folder-header": "uncategorized",
                style: `order:${uncatBase}`
              }
            }, [
              el("button", {
                className: "ps-folder-accordion-btn",
                attrs: { type: "button", "data-ps-accordion-toggle": "uncategorized" },
                onClick: () => {
                  uncategorizedCollapsed = !uncategorizedCollapsed;
                  syncNativeModal(state, callbacks.getSnapshot());
                }
              }, [
                svgIcon(CHEVRON_RIGHT_ICON_SVG, uncategorizedCollapsed ? "ps-folder-chevron" : "ps-folder-chevron ps-folder-chevron-open"),
                svgIcon(FOLDER_ICON_SVG),
                el("span", { className: "ps-folder-name", text: "Uncategorized" }),
                el("span", { className: "ps-folder-count", text: String(uncatCount) })
              ])
            ]), "modal-folder-header");
            bodyEl.appendChild(uncatHeader);
            state.injectedBodyNodes.add(uncatHeader);
          }
        }
        const seqByBucket = new Map;
        for (const card of cards) {
          const validFolder = card.folderId && validFolderIds.has(card.folderId) ? folders.find((f) => f.id === card.folderId) ?? null : null;
          const bucketKey = validFolder ? validFolder.id : "uncategorized";
          const seq = (seqByBucket.get(bucketKey) ?? 0) + 1;
          seqByBucket.set(bucketKey, seq);
          const baseOrder = validFolder ? folderOrderBase.get(validFolder.id) : uncatBase;
          card.element.style.order = String(baseOrder + seq);
          let visible = true;
          if (state.selectedFilter === "all") {
            visible = validFolder ? !isFolderCollapsed(modalInfo.bucketId, validFolder) : !uncategorizedCollapsed;
          } else if (state.selectedFilter === "uncategorized") {
            visible = validFolder === null;
          } else {
            visible = validFolder?.id === state.selectedFilter;
          }
          card.element.style.display = visible ? "" : "none";
          state.touchedCards.add(card.element);
        }
        for (const child of Array.from(bodyEl.children)) {
          if (!(child instanceof HTMLElement))
            continue;
          if (child.hasAttribute("data-spindle-ext"))
            continue;
          if (/addonCard/i.test(child.className))
            continue;
          if (/sectionAddRow|sectionDivider/i.test(child.className)) {
            child.style.order = String(uncatBase + 500);
            state.touchedCards.add(child);
          }
        }
      }
      if (folders.length > 0) {
        for (const card of cards) {
          const folderSelect = el("select", {
            className: "ps-native-folder-select",
            attrs: {
              "aria-label": `Folder for ${card.label || card.id}`,
              "data-ps-card-folder-select": card.id
            },
            onChange: (ev) => {
              const nextFolderId = ev.target.value || null;
              callbacks.send({
                type: "ps:folders:assign",
                personaId: modalInfo.bucketId,
                addonKind: card.kind,
                addonId: card.id,
                folderId: nextFolderId
              });
            }
          }, [
            el("option", { text: "Uncategorized", attrs: { value: "" } }),
            ...folders.map((f) => el("option", { text: f.name, attrs: { value: f.id } }))
          ]);
          folderSelect.value = card.folderId && validFolderIds.has(card.folderId) ? card.folderId : "";
          const row = stampExt(el("div", { className: "ps-native-card-folder-row" }, [
            svgIcon(FOLDER_ICON_SVG),
            folderSelect
          ]), "card-folder-row");
          card.element.appendChild(row);
          state.injectedCardRows.add(row);
        }
      }
    } finally {
      popoverApplying = false;
    }
  }
  disposers.push(registerHostDomDecorator(ctx, {
    mount: "modal_header_actions",
    priority: 15,
    render(root) {
      const modalEl = root.parentElement?.parentElement ?? root.parentElement;
      if (!modalEl)
        return;
      const state = {
        root,
        modalEl,
        selectedFilter: "all",
        showCreateRow: false,
        lastSignature: "",
        bodyEl: null,
        touchedCards: new Set,
        injectedBodyNodes: new Set,
        injectedCardRows: new Set,
        bodyObserver: null
      };
      trackedModals.set(root, state);
      syncNativeModal(state, callbacks.getSnapshot());
      return () => {
        state.bodyObserver?.disconnect();
        state.bodyObserver = null;
        cleanupModalArtifacts(state);
        trackedModals.delete(root);
      };
    },
    update(root) {
      const state = trackedModals.get(root);
      if (!state)
        return;
      syncNativeModal(state, callbacks.getSnapshot());
    }
  }));
  function cleanupPopoverArtifacts() {
    for (const node of popoverInjectedNodes) {
      node.remove();
    }
    popoverInjectedNodes.clear();
    for (const row of popoverTouchedRows) {
      row.style.removeProperty("order");
      row.style.removeProperty("display");
    }
    popoverTouchedRows.clear();
    lastPopoverSig = "";
  }
  function syncInputAddonPopover(snapshot) {
    if (popoverApplying)
      return;
    const scopeRoot = composerRoot ?? document.body;
    const headerEl = scopeRoot.querySelector('[class*="addonPopoverHeader" i]');
    const popoverEl = headerEl?.parentElement;
    if (!headerEl || !popoverEl || !snapshot || !snapshot.activePersonaId) {
      if (currentPopoverEl) {
        cleanupPopoverArtifacts();
        currentPopoverEl = null;
      }
      return;
    }
    if (currentPopoverEl && currentPopoverEl !== popoverEl) {
      cleanupPopoverArtifacts();
    }
    currentPopoverEl = popoverEl;
    const persona = snapshot.personas.find((p) => p.id === snapshot.activePersonaId);
    if (!persona)
      return;
    const { folders, assignments } = getPersonaBucketData(snapshot, persona.id);
    const validFolderIds = new Set(folders.map((f) => f.id));
    const rows = extractPopoverAddonButtons(popoverEl, snapshot, persona, assignments);
    const sig = JSON.stringify({
      personaId: persona.id,
      uncatCollapsed: uncategorizedCollapsed,
      folders: folders.map((f) => [f.id, f.name, f.color, isFolderCollapsed(persona.id, f)]),
      rows: rows.map((r) => [r.kind, r.id, r.folderId, r.enabled])
    });
    if (sig === lastPopoverSig)
      return;
    lastPopoverSig = sig;
    popoverApplying = true;
    try {
      cleanupPopoverArtifacts();
      lastPopoverSig = sig;
      headerEl.style.order = "-200";
      popoverTouchedRows.add(headerEl);
      for (const child of Array.from(popoverEl.children)) {
        if (!(child instanceof HTMLElement))
          continue;
        if (/addonCreateForm/i.test(child.className)) {
          child.style.order = "-150";
          popoverTouchedRows.add(child);
        }
      }
      const headerTools = stampExt(el("span", { className: "ps-row", attrs: { style: "margin-left:auto;margin-right:4px" } }, [
        el("button", {
          className: "ps-popover-folder-toggle",
          attrs: {
            type: "button",
            title: 'Auto-group add-ons by "Prefix : Name"',
            "aria-label": "Auto-group add-ons",
            "data-ps-popover-autogroup": "true"
          },
          onClick: (ev) => {
            ev.stopPropagation();
            callbacks.send({ type: "ps:folders:auto_group", personaId: persona.id });
          }
        }, [svgIcon(WAND_ICON_SVG)]),
        el("button", {
          className: "ps-popover-folder-toggle",
          attrs: {
            type: "button",
            title: "Manage Add-on Folders",
            "aria-label": "Manage Add-on Folders",
            "data-ps-popover-manage-folders": "true"
          },
          onClick: (ev) => {
            ev.stopPropagation();
            callbacks.openStudio(persona.id, "folders");
          }
        }, [svgIcon(FOLDER_ICON_SVG)])
      ]), "popover-header-tools");
      const createToggle = headerEl.querySelector('[class*="addonCreateToggle" i]');
      if (createToggle) {
        headerEl.insertBefore(headerTools, createToggle);
      } else {
        headerEl.appendChild(headerTools);
      }
      popoverInjectedNodes.add(headerTools);
      if (folders.length === 0 || rows.length === 0) {
        return;
      }
      for (const child of Array.from(popoverEl.children)) {
        if (!(child instanceof HTMLElement))
          continue;
        if (child.hasAttribute("data-spindle-ext"))
          continue;
        if (/popDivider|quickSetName/i.test(child.className)) {
          child.style.display = "none";
          popoverTouchedRows.add(child);
        }
      }
      const folderOrderBase = new Map;
      folders.forEach((f, idx) => folderOrderBase.set(f.id, 100 + idx * 100));
      const uncatBase = 100 + folders.length * 100;
      for (const folder of folders) {
        const members = rows.filter((r) => r.folderId === folder.id);
        if (members.length === 0)
          continue;
        const collapsed = isFolderCollapsed(persona.id, folder);
        const onCount = members.filter((m) => m.enabled).length;
        const allOn = onCount === members.length;
        const folderHeader = stampExt(el("div", {
          className: "ps-popover-folder-row",
          attrs: {
            "data-ps-popover-folder": folder.id,
            style: `order:${folderOrderBase.get(folder.id)}`
          }
        }, [
          el("button", {
            className: "ps-popover-folder-btn",
            attrs: { type: "button", "data-ps-popover-folder-toggle": folder.id },
            onClick: (ev) => {
              ev.stopPropagation();
              toggleFolderCollapse(persona.id, folder.id);
            }
          }, [
            svgIcon(CHEVRON_RIGHT_ICON_SVG, collapsed ? "ps-folder-chevron" : "ps-folder-chevron ps-folder-chevron-open"),
            svgIcon(FOLDER_ICON_SVG, undefined, folder.color),
            el("span", { className: "ps-folder-name", text: folder.name }),
            el("span", { className: "ps-folder-count", text: `${onCount}/${members.length}` })
          ]),
          el("button", {
            className: onCount > 0 ? "ps-popover-folder-toggle ps-on" : "ps-popover-folder-toggle",
            attrs: {
              type: "button",
              title: allOn ? `Disable all in ${folder.name}` : `Enable all in ${folder.name}`,
              "aria-label": allOn ? `Disable all in ${folder.name}` : `Enable all in ${folder.name}`,
              "data-ps-popover-bulk-toggle": folder.id
            },
            onClick: (ev) => {
              ev.stopPropagation();
              const targetEnabled = !allOn;
              for (const m of members) {
                if (m.enabled !== targetEnabled) {
                  m.element.click();
                }
              }
            }
          }, [svgIcon(POWER_ICON_SVG)])
        ]), "popover-folder-header");
        popoverEl.appendChild(folderHeader);
        popoverInjectedNodes.add(folderHeader);
      }
      const uncatMembers = rows.filter((r) => !r.folderId || !validFolderIds.has(r.folderId));
      if (uncatMembers.length > 0) {
        const uncatOn = uncatMembers.filter((m) => m.enabled).length;
        const uncatRow = stampExt(el("div", {
          className: "ps-popover-folder-row",
          attrs: {
            "data-ps-popover-folder": "uncategorized",
            style: `order:${uncatBase}`
          }
        }, [
          el("button", {
            className: "ps-popover-folder-btn",
            attrs: { type: "button", "data-ps-popover-folder-toggle": "uncategorized" },
            onClick: (ev) => {
              ev.stopPropagation();
              uncategorizedCollapsed = !uncategorizedCollapsed;
              syncInputAddonPopover(callbacks.getSnapshot());
            }
          }, [
            svgIcon(CHEVRON_RIGHT_ICON_SVG, uncategorizedCollapsed ? "ps-folder-chevron" : "ps-folder-chevron ps-folder-chevron-open"),
            svgIcon(FOLDER_ICON_SVG),
            el("span", { className: "ps-folder-name", text: "Uncategorized" }),
            el("span", {
              className: "ps-folder-count",
              text: `${uncatOn}/${uncatMembers.length}`
            })
          ])
        ]), "popover-folder-header");
        popoverEl.appendChild(uncatRow);
        popoverInjectedNodes.add(uncatRow);
      }
      const seqByBucket = new Map;
      for (const row of rows) {
        const folder = row.folderId && validFolderIds.has(row.folderId) ? folders.find((f) => f.id === row.folderId) ?? null : null;
        const bucketKey = folder ? folder.id : "uncategorized";
        const seq = (seqByBucket.get(bucketKey) ?? 0) + 1;
        seqByBucket.set(bucketKey, seq);
        const baseOrder = folder ? folderOrderBase.get(folder.id) : uncatBase;
        row.element.style.order = String(baseOrder + seq);
        const collapsed = folder ? isFolderCollapsed(persona.id, folder) : uncategorizedCollapsed;
        row.element.style.display = collapsed ? "none" : "";
        popoverTouchedRows.add(row.element);
      }
    } finally {
      popoverApplying = false;
    }
  }
  function attachComposerHost(composerAncestor) {
    const target = composerAncestor?.closest('[data-component="InputArea"]') ?? composerAncestor?.closest('[class*="inputArea" i]') ?? composerAncestor?.parentElement?.parentElement ?? null;
    if (target === composerRoot) {
      syncInputAddonPopover(callbacks.getSnapshot());
      return;
    }
    composerObserver?.disconnect();
    composerObserver = null;
    composerRoot = target;
    if (composerRoot && typeof MutationObserver !== "undefined") {
      composerObserver = new MutationObserver(() => {
        if (popoverApplying)
          return;
        syncInputAddonPopover(callbacks.getSnapshot());
      });
      composerObserver.observe(composerRoot, { childList: true, subtree: true });
    }
    syncInputAddonPopover(callbacks.getSnapshot());
  }
  function refreshAll(snapshot) {
    for (const state of trackedModals.values()) {
      syncNativeModal(state, snapshot);
    }
    syncInputAddonPopover(snapshot);
  }
  function syncFromSnapshot(snapshot) {
    if (snapshot) {
      for (const [key, overrideVal] of [...localCollapsedOverrides]) {
        const [bucketId, folderId] = key.split(":");
        const serverFolder = snapshot.store.personas[bucketId]?.addonFolders.find((f) => f.id === folderId);
        if (!serverFolder || serverFolder.collapsed === overrideVal) {
          localCollapsedOverrides.delete(key);
        }
      }
    }
    refreshAll(snapshot);
  }
  function destroy() {
    composerObserver?.disconnect();
    composerObserver = null;
    composerRoot = null;
    cleanupPopoverArtifacts();
    currentPopoverEl = null;
    for (const state of [...trackedModals.values()]) {
      state.bodyObserver?.disconnect();
      state.bodyObserver = null;
      cleanupModalArtifacts(state);
    }
    trackedModals.clear();
    for (const dispose of disposers.splice(0)) {
      dispose();
    }
  }
  return {
    syncFromSnapshot,
    attachComposerHost,
    destroy
  };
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
function escapeCssAttrValue(value) {
  return value.replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
}
function splitTopLevelCommas(selectorList) {
  const parts = [];
  let depthParen = 0;
  let depthBracket = 0;
  let quote = null;
  let start = 0;
  for (let i = 0;i < selectorList.length; i += 1) {
    const ch = selectorList[i];
    if (quote) {
      if (ch === "\\" && i + 1 < selectorList.length) {
        i += 1;
        continue;
      }
      if (ch === quote)
        quote = null;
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
function scopeSingleSelector(rawSelector, scopePrefix) {
  const sel = rawSelector.trim();
  if (!sel)
    return scopePrefix;
  if (sel.includes("&") || /:scope\b/i.test(sel)) {
    return sel.replace(/&/g, scopePrefix).replace(/:scope\b/gi, scopePrefix);
  }
  if (/^(?:html|body|:root)$/i.test(sel)) {
    return scopePrefix;
  }
  const leadingHostRe = /^(?:html|body|:root)(?=[\s>+~.:[#])/i;
  if (leadingHostRe.test(sel)) {
    const rest = sel.replace(leadingHostRe, "");
    if (/^[\s>+~]/.test(rest)) {
      return `${scopePrefix} ${rest.trim()}`;
    }
    return `${scopePrefix}${rest}`;
  }
  if (/^[>+~]/.test(sel)) {
    return `${scopePrefix} ${sel}`;
  }
  if (/^::?/.test(sel)) {
    return `${scopePrefix}${sel}`;
  }
  return `${scopePrefix} ${sel}`;
}
function addImportantToDeclarations(declarationsBlock) {
  const decls = [];
  let quote = null;
  let depthParen = 0;
  let start = 0;
  const pushDecl = (raw) => {
    const trimmed = raw.trim();
    if (!trimmed)
      return;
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
  for (let i = 0;i < declarationsBlock.length; i += 1) {
    const ch = declarationsBlock[i];
    if (quote) {
      if (ch === "\\" && i + 1 < declarationsBlock.length) {
        i += 1;
        continue;
      }
      if (ch === quote)
        quote = null;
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
function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}
function findMatchingBrace(css, openIndex) {
  let depth = 0;
  let quote = null;
  for (let i = openIndex;i < css.length; i += 1) {
    const ch = css[i];
    if (quote) {
      if (ch === "\\" && i + 1 < css.length) {
        i += 1;
        continue;
      }
      if (ch === quote)
        quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0)
        return i;
    }
  }
  return -1;
}
var NESTED_CONTAINER_AT_RULES = /^@(?:media|supports|container|layer|document)\b/i;
var PRESERVED_AT_RULES = /^@(?:(?:-webkit-)?keyframes|font-face|property)\b/i;
function transformRuleList(css, scopePrefix, forceImportant) {
  const out = [];
  let cursor = 0;
  const len = css.length;
  while (cursor < len) {
    while (cursor < len && /\s/.test(css[cursor]))
      cursor += 1;
    if (cursor >= len)
      break;
    let braceIdx = -1;
    let semiIdx = -1;
    let quote = null;
    for (let i = cursor;i < len; i += 1) {
      const ch = css[i];
      if (quote) {
        if (ch === "\\" && i + 1 < len) {
          i += 1;
          continue;
        }
        if (ch === quote)
          quote = null;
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
      const tail = css.slice(cursor).trim();
      if (tail && !tail.startsWith("@") && tail.includes(":")) {
        const body = forceImportant ? addImportantToDeclarations(tail) : `${tail};`;
        out.push(`${scopePrefix} { ${body} }`);
      }
      break;
    }
    const closeIdx = findMatchingBrace(css, braceIdx);
    if (closeIdx === -1)
      break;
    const prelude = css.slice(cursor, braceIdx).trim();
    const inner = css.slice(braceIdx + 1, closeIdx);
    cursor = closeIdx + 1;
    if (!prelude)
      continue;
    if (prelude.startsWith("@")) {
      if (NESTED_CONTAINER_AT_RULES.test(prelude)) {
        const nested = transformRuleList(inner, scopePrefix, forceImportant);
        if (nested.trim()) {
          out.push(`${prelude} {
${nested}
}`);
        }
      } else if (PRESERVED_AT_RULES.test(prelude)) {
        out.push(`${prelude} { ${inner.trim()} }`);
      }
      continue;
    }
    const selectors = splitTopLevelCommas(prelude).map((sel) => scopeSingleSelector(sel, scopePrefix));
    if (selectors.length === 0)
      continue;
    const processedBody = forceImportant ? addImportantToDeclarations(inner) : inner.trim();
    if (!processedBody)
      continue;
    out.push(`${selectors.join(", ")} { ${processedBody} }`);
  }
  return out.join(`
`);
}
function buildPersonaUserMessageScopeSelector(personaId) {
  const safeId = escapeCssAttrValue(personaId);
  return `[data-message-id][data-part="user"][data-persona-studio-persona="${safeId}"]`;
}
function scopeCssToPersonaUserMessages(rawCss, personaId, options) {
  const sanitized = sanitizeUserCss(rawCss);
  if (!sanitized.css) {
    return { css: "", warnings: sanitized.warnings };
  }
  const scopePrefix = buildPersonaUserMessageScopeSelector(personaId);
  const withoutComments = stripCssComments(sanitized.css);
  const scoped = transformRuleList(withoutComments, scopePrefix, options?.forceImportant ?? true);
  return {
    css: scoped,
    warnings: sanitized.warnings
  };
}
function escapeHtml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function renderSignatureHtml(template, vars) {
  if (!template || !template.trim())
    return "";
  const replacements = {
    persona_name: escapeHtml(vars.personaName || ""),
    persona_title: escapeHtml(vars.personaTitle || ""),
    expression: escapeHtml(vars.expression || ""),
    timestamp: escapeHtml(vars.timestamp || "")
  };
  return template.replace(/\{\{\s*(persona_name|persona_title|expression|timestamp)\s*\}\}/gi, (_, key) => {
    return replacements[key.toLowerCase()] ?? "";
  });
}

// src/frontend/chat-integration.ts
var SIGNATURE_MOUNTS = [
  "message_body_before",
  "message_body_after",
  "message_footer"
];
function getActiveChatId(ctx, snapshot) {
  return ctx.getActiveChat()?.chatId ?? snapshot?.activeChatId ?? null;
}
function findPersonaSummary(snapshot, personaId) {
  if (!snapshot || !personaId)
    return null;
  return snapshot.personas.find((p) => p.id === personaId) ?? null;
}
function createChatIntegration(ctx, callbacks) {
  const disposers = [];
  const headerRoots = new Set;
  const headerSignatures = new WeakMap;
  const signatureRoots = new Map;
  const signatureFingerprints = new WeakMap;
  const signatureInjectedByRoot = new Map;
  const composerRoots = new Set;
  const composerButtonByRoot = new WeakMap;
  const composerSignatures = new WeakMap;
  let lastCustomCssString = "";
  let removeCustomCssStyle = null;
  let floatPortrait = null;
  let floatPortraitDragUnsub = null;
  let activeModal = null;
  let activeModalKind = null;
  let inputActionHandle = null;
  function closeActiveModal() {
    if (activeModal) {
      const m = activeModal;
      activeModal = null;
      activeModalKind = null;
      m.dismiss();
    }
  }
  function destroyFloatPortrait() {
    if (floatPortraitDragUnsub) {
      floatPortraitDragUnsub();
      floatPortraitDragUnsub = null;
    }
    if (floatPortrait) {
      try {
        floatPortrait.destroy();
      } catch {}
      floatPortrait = null;
    }
  }
  function syncCustomCss(snapshot) {
    let nextCss = "";
    if (snapshot && !snapshot.store.globalStyleKillSwitch) {
      const blocks = [];
      for (const [personaId, pData] of Object.entries(snapshot.store.personas)) {
        const styleCfg = pData.messageStyle;
        if (!styleCfg.enabled || !styleCfg.css.trim())
          continue;
        const scoped = scopeCssToPersonaUserMessages(styleCfg.css, personaId, {
          forceImportant: styleCfg.forceImportant
        });
        if (scoped.css) {
          blocks.push(scoped.css);
        }
      }
      nextCss = blocks.join(`
`);
    }
    if (nextCss === lastCustomCssString)
      return;
    lastCustomCssString = nextCss;
    if (removeCustomCssStyle) {
      removeCustomCssStyle();
      removeCustomCssStyle = null;
    }
    if (nextCss) {
      removeCustomCssStyle = ctx.dom.addStyle(nextCss);
    }
  }
  function resolveMessagePersonaContext(bubble, snapshot) {
    if (bubble.getAttribute("data-part") !== "user")
      return null;
    const messageId = bubble.getAttribute("data-message-id") ?? "";
    if (!messageId)
      return null;
    const chatId = getActiveChatId(ctx, snapshot);
    const chatState = chatId && snapshot ? snapshot.store.chats[chatId] : undefined;
    const stamp = chatState?.messageVisuals[messageId];
    const personaId = stamp?.personaId ?? snapshot?.activePersonaId ?? null;
    const persona = findPersonaSummary(snapshot, personaId);
    const pData = personaId && snapshot ? snapshot.store.personas[personaId] : undefined;
    let avatarImageId = null;
    const displayMode = pData?.expressionConfig.displayMode ?? "both";
    if (displayMode !== "portrait_only" && stamp?.expressionImageId) {
      avatarImageId = stamp.expressionImageId;
    } else if (stamp?.altAvatarImageId) {
      avatarImageId = stamp.altAvatarImageId;
    } else if (snapshot && personaId) {
      const activeAlt = resolveEffectiveAltAvatar(snapshot.store, personaId, chatId);
      if (activeAlt)
        avatarImageId = activeAlt.imageId;
    }
    const expressionLabel = stamp?.expressionLabel ?? (snapshot && personaId ? resolveEffectiveExpression(snapshot.store, personaId, chatId)?.label ?? null : null);
    return {
      messageId,
      personaId,
      persona,
      expressionLabel,
      avatarImageId
    };
  }
  function applyUserMessageHeader(root, snapshot) {
    const bubble = root.closest("[data-message-id]");
    if (!bubble)
      return;
    if (bubble.getAttribute("data-part") !== "user")
      return;
    const info = resolveMessagePersonaContext(bubble, snapshot);
    if (!info)
      return;
    const pData = info.personaId && snapshot ? snapshot.store.personas[info.personaId] : undefined;
    const showBadge = Boolean(info.expressionLabel) && Boolean(pData) && pData?.expressionConfig.displayMode !== "portrait_only";
    const targetSrc = info.avatarImageId ? imageUrlFromId(info.avatarImageId) : null;
    const nextSig = `${info.personaId ?? ""}|${targetSrc ?? ""}|${showBadge ? info.expressionLabel : ""}`;
    if (headerSignatures.get(root) === nextSig) {
      return;
    }
    headerSignatures.set(root, nextSig);
    if (info.personaId) {
      if (bubble.getAttribute("data-persona-studio-persona") !== info.personaId) {
        bubble.setAttribute("data-persona-studio-persona", info.personaId);
      }
    } else if (bubble.hasAttribute("data-persona-studio-persona")) {
      bubble.removeAttribute("data-persona-studio-persona");
    }
    for (const img of Array.from(bubble.querySelectorAll("img"))) {
      if (img.closest("[data-spindle-ext]") || img.closest(".message-body") || img.closest(".ps-sig-slot") || img.closest('[class*="markdown" i]') || img.closest('[class*="messageText" i]') || img.closest('[class*="messageBody" i]')) {
        continue;
      }
      const currentSrc = img.getAttribute("src") ?? "";
      const isAvatarImg = img.hasAttribute("data-ps-orig-src") || /\/api\/v1\/personas\//i.test(currentSrc) || /avatar/i.test(img.className) || img.closest('[class*="avatar" i]') !== null;
      if (!isAvatarImg)
        continue;
      const origSrc = img.getAttribute("data-ps-orig-src");
      if (targetSrc) {
        if (origSrc === null) {
          img.setAttribute("data-ps-orig-src", currentSrc);
        }
        if (currentSrc !== targetSrc) {
          img.setAttribute("src", targetSrc);
        }
      } else if (origSrc !== null) {
        img.setAttribute("src", origSrc);
        img.removeAttribute("data-ps-orig-src");
      }
    }
    if (showBadge && info.expressionLabel) {
      const existingBadge = root.querySelector("[data-ps-msg-expression]");
      if (existingBadge) {
        existingBadge.textContent = info.expressionLabel;
        existingBadge.setAttribute("data-ps-msg-expression", info.expressionLabel);
      } else {
        root.innerHTML = "";
        root.appendChild(el("span", {
          className: "ps-badge",
          text: info.expressionLabel,
          attrs: { "data-ps-msg-expression": info.expressionLabel }
        }));
      }
    } else if (root.childNodes.length > 0) {
      root.innerHTML = "";
    }
  }
  function applyUserMessageSignature(root, mount, snapshot) {
    const bubble = root.closest("[data-message-id]");
    if (!bubble || bubble.getAttribute("data-part") !== "user")
      return;
    let rendered = "";
    let personaIdForSlot = "";
    if (snapshot && !snapshot.store.globalStyleKillSwitch) {
      const info = resolveMessagePersonaContext(bubble, snapshot);
      if (info?.personaId) {
        const pData = snapshot.store.personas[info.personaId];
        const styleCfg = pData?.messageStyle;
        if (styleCfg && styleCfg.enabled && styleCfg.signaturePosition === mount && styleCfg.signatureHtml.trim()) {
          rendered = renderSignatureHtml(styleCfg.signatureHtml, {
            personaName: info.persona?.name ?? "User",
            personaTitle: info.persona?.title ?? "",
            expression: info.expressionLabel ?? "",
            timestamp: ""
          }).trim();
          personaIdForSlot = info.personaId;
        }
      }
    }
    const nextSig = `${personaIdForSlot}|${rendered}`;
    if (signatureFingerprints.get(root) === nextSig) {
      return;
    }
    signatureFingerprints.set(root, nextSig);
    const prevInjected = signatureInjectedByRoot.get(root);
    if (prevInjected) {
      ctx.dom.uninject(prevInjected);
      signatureInjectedByRoot.delete(root);
    }
    if (!rendered || !personaIdForSlot)
      return;
    const wrapper = ctx.dom.inject(root, `<div class="ps-sig-slot" data-ps-signature-persona="${personaIdForSlot}">${rendered}</div>`, "beforeend");
    signatureInjectedByRoot.set(root, wrapper);
  }
  function renderComposerButton(root, snapshot) {
    const chatId = getActiveChatId(ctx, snapshot);
    const personaId = snapshot?.activePersonaId ?? null;
    const pData = personaId && snapshot ? snapshot.store.personas[personaId] : undefined;
    const chatState = chatId && snapshot ? snapshot.store.chats[chatId] : undefined;
    const queuedLabel = personaId ? chatState?.queuedNextExpressionByPersona[personaId] ?? null : null;
    const activeExpr = snapshot && personaId ? resolveEffectiveExpression(snapshot.store, personaId, chatId) : null;
    const queuedExpr = queuedLabel && pData ? pData.expressions.find((e) => e.label.toLowerCase() === queuedLabel.toLowerCase()) ?? null : null;
    const displayExpr = queuedExpr ?? activeExpr;
    const nextSig = `${queuedLabel ?? ""}|${displayExpr?.imageId ?? ""}|${displayExpr?.label ?? ""}`;
    let btn = composerButtonByRoot.get(root);
    if (!btn || !root.contains(btn)) {
      root.innerHTML = "";
      btn = el("button", {
        className: "ps-composer-btn",
        attrs: {
          type: "button",
          "data-ps-composer-btn": "true",
          "aria-label": "Persona Expression & Avatar"
        },
        onClick: (ev) => {
          ev.stopPropagation();
          openQuickComposerModal();
        }
      });
      root.appendChild(btn);
      composerButtonByRoot.set(root, btn);
      composerSignatures.delete(root);
    }
    if (composerSignatures.get(root) === nextSig) {
      return;
    }
    composerSignatures.set(root, nextSig);
    btn.className = queuedLabel ? "ps-composer-btn ps-has-queue" : "ps-composer-btn";
    const tooltip = queuedLabel ? `Next expression: ${queuedLabel}` : activeExpr ? `Persona expression: ${activeExpr.label}` : "Persona expression & avatar";
    btn.setAttribute("title", tooltip);
    btn.setAttribute("aria-label", tooltip);
    if (queuedLabel) {
      btn.setAttribute("data-ps-queued-expression", queuedLabel);
    } else {
      btn.removeAttribute("data-ps-queued-expression");
    }
    btn.innerHTML = "";
    if (displayExpr && queuedLabel) {
      btn.appendChild(el("img", {
        className: "ps-composer-thumb",
        attrs: { src: imageUrlFromId(displayExpr.imageId), alt: displayExpr.label }
      }));
      btn.appendChild(el("span", { className: "ps-composer-dot" }));
    } else {
      btn.appendChild(svgIcon(EXPRESSION_ICON_SVG));
      if (queuedLabel) {
        btn.appendChild(el("span", { className: "ps-composer-dot" }));
      }
    }
  }
  function syncFloatPortrait(snapshot) {
    const canFloat = Boolean(snapshot?.grantedPermissions.includes("ui_panels"));
    const personaId = snapshot?.activePersonaId ?? null;
    const pData = personaId && snapshot ? snapshot.store.personas[personaId] : undefined;
    const chatId = getActiveChatId(ctx, snapshot);
    const shouldShow = canFloat && Boolean(personaId) && Boolean(pData) && (pData?.expressions.length ?? 0) > 0 && pData?.expressionConfig.displayMode !== "avatar_only" && pData?.expressionConfig.portraitVisible === true;
    if (!shouldShow || !snapshot || !personaId || !pData) {
      destroyFloatPortrait();
      return;
    }
    if (!floatPortrait) {
      try {
        floatPortrait = ctx.ui.createFloatWidget({
          initialPosition: pData.expressionConfig.portraitPosition,
          touchScrollMode: "guarded"
        });
        floatPortraitDragUnsub = floatPortrait.onDragEnd((pos) => {
          const latest = callbacks.getSnapshot();
          const pid = latest?.activePersonaId;
          if (!pid)
            return;
          callbacks.send({
            type: "ps:expr:update_config",
            personaId: pid,
            patch: { portraitPosition: { x: Math.round(pos.x), y: Math.round(pos.y) } }
          });
        });
      } catch {
        destroyFloatPortrait();
        return;
      }
    }
    const activeExpr = resolveEffectiveExpression(snapshot.store, personaId, chatId) ?? pData.expressions[0];
    const persona = findPersonaSummary(snapshot, personaId);
    const root = floatPortrait.root;
    root.innerHTML = "";
    const container = el("div", { className: "ps-portrait", attrs: { "data-ps-portrait": personaId } }, [
      el("div", { className: "ps-header" }, [
        el("span", { className: "ps-title", text: persona?.name ?? "Persona" }),
        el("button", {
          className: "ps-btn ps-btn-sm",
          text: "Hide",
          attrs: { type: "button", "data-ps-portrait-hide": "true" },
          onClick: () => {
            callbacks.send({
              type: "ps:expr:update_config",
              personaId,
              patch: { portraitVisible: false }
            });
          }
        })
      ]),
      el("img", {
        className: "ps-portrait-img",
        attrs: {
          src: imageUrlFromId(activeExpr.imageId),
          alt: activeExpr.label,
          "data-ps-portrait-label": activeExpr.label
        }
      }),
      el("div", { className: "ps-row" }, [
        el("span", { className: "ps-badge", text: activeExpr.label }),
        el("span", { className: "ps-subtitle", text: pData.expressionConfig.mode })
      ]),
      el("div", { className: "ps-row" }, pData.expressions.slice(0, 6).map((expr) => el("button", {
        className: expr.label === activeExpr.label ? "ps-btn ps-btn-sm ps-btn-primary" : "ps-btn ps-btn-sm",
        text: expr.label,
        attrs: { type: "button", "data-ps-portrait-expr": expr.label },
        onClick: () => {
          if (!chatId)
            return;
          callbacks.send({
            type: "ps:expr:set_active",
            chatId,
            personaId,
            label: expr.label
          });
        }
      })))
    ]);
    root.appendChild(container);
  }
  function renderGalleryAndAvatarModalBody(root, personaId) {
    const snapshot = callbacks.getSnapshot();
    const persona = findPersonaSummary(snapshot, personaId);
    const pData = snapshot?.store.personas[personaId];
    const chatId = getActiveChatId(ctx, snapshot);
    const activeAlt = snapshot ? resolveEffectiveAltAvatar(snapshot.store, personaId, chatId) : null;
    const canUpload = Boolean(snapshot?.grantedPermissions.includes("images"));
    root.innerHTML = "";
    const wrap = el("div", { className: "ps-root", attrs: { "data-ps-modal": "gallery-avatar", "data-persona-id": personaId } });
    wrap.appendChild(el("div", { className: "ps-header" }, [
      el("div", { className: "ps-col" }, [
        el("h3", { className: "ps-title" }, [
          svgIcon(GALLERY_STACK_ICON_SVG),
          el("span", { text: persona?.name ?? "Persona" })
        ]),
        el("p", {
          className: "ps-subtitle",
          text: activeAlt ? `Active avatar: ${activeAlt.label}` : "Base Persona Avatar"
        })
      ]),
      el("div", { className: "ps-row" }, [
        el("button", {
          className: "ps-btn ps-btn-sm",
          attrs: { type: "button", title: "Open Persona Studio" },
          onClick: () => {
            closeActiveModal();
            callbacks.openStudio(personaId, "gallery");
          }
        }, [svgIcon(AVATAR_SWAP_ICON_SVG), el("span", { text: "Studio" })])
      ])
    ]));
    const altSection = el("div", { className: "ps-card" }, [
      el("div", { className: "ps-header" }, [
        el("strong", { className: "ps-title" }, [
          svgIcon(AVATAR_SWAP_ICON_SVG),
          el("span", { text: "Avatars" })
        ]),
        canUpload ? el("button", {
          className: "ps-btn ps-btn-sm ps-btn-primary",
          attrs: {
            type: "button",
            title: "Upload Alternate Avatar",
            "data-ps-modal-upload-avatar": "true"
          },
          onClick: async () => {
            const picked = await ctx.uploads.pickFile({ accept: ["image/*"], multiple: false });
            if (picked.length === 0)
              return;
            const file = picked[0];
            callbacks.send({
              type: "ps:avatar:upload",
              personaId,
              dataUrl: uint8ArrayToDataUrl(file.bytes, file.mimeType),
              filename: file.name,
              activateInChatId: chatId
            });
          }
        }, [svgIcon(UPLOAD_ICON_SVG), el("span", { text: "Upload" })]) : el("span", { className: "ps-subtitle", text: 'Grant "images" to upload' })
      ])
    ]);
    const altGrid = el("div", { className: "ps-grid" });
    altGrid.appendChild(el("div", {
      className: !activeAlt ? "ps-thumb-card ps-selected" : "ps-thumb-card",
      attrs: { "data-ps-avatar-card": "base" }
    }, [
      el("img", {
        className: "ps-thumb-img",
        attrs: {
          src: persona?.imageId ? imageUrlFromId(persona.imageId) : `/api/v1/personas/${encodeURIComponent(personaId)}/avatar`,
          alt: "Base Avatar"
        }
      }),
      el("span", { text: "Base Avatar" }),
      chatId ? el("button", {
        className: "ps-btn ps-btn-sm",
        text: "Use in Chat",
        attrs: { type: "button", "data-ps-use-base-avatar": "true" },
        onClick: () => {
          callbacks.send({
            type: "ps:avatar:set_chat_active",
            chatId,
            personaId,
            avatarId: null
          });
        }
      }) : null
    ]));
    for (const alt of pData?.altAvatars ?? []) {
      const isSelected = activeAlt?.id === alt.id;
      altGrid.appendChild(el("div", {
        className: isSelected ? "ps-thumb-card ps-selected" : "ps-thumb-card",
        attrs: { "data-ps-avatar-card": alt.id }
      }, [
        el("img", {
          className: "ps-thumb-img",
          attrs: { src: imageUrlFromId(alt.imageId), alt: alt.label }
        }),
        el("span", { text: alt.label }),
        el("div", { className: "ps-row" }, [
          chatId ? el("button", {
            className: "ps-btn ps-btn-sm ps-btn-primary",
            text: "This Chat",
            attrs: { type: "button", "data-ps-use-chat-avatar": alt.id },
            onClick: () => {
              callbacks.send({
                type: "ps:avatar:set_chat_active",
                chatId,
                personaId,
                avatarId: alt.id
              });
            }
          }) : null,
          el("button", {
            className: "ps-btn ps-btn-sm",
            text: pData?.defaultAltAvatarId === alt.id ? "Default" : "Set Default",
            attrs: { type: "button", "data-ps-set-default-avatar": alt.id },
            onClick: () => {
              callbacks.send({
                type: "ps:avatar:set_default",
                personaId,
                avatarId: pData?.defaultAltAvatarId === alt.id ? null : alt.id
              });
            }
          })
        ])
      ]));
    }
    altSection.appendChild(altGrid);
    wrap.appendChild(altSection);
    const gallerySection = el("div", { className: "ps-card" }, [
      el("div", { className: "ps-header" }, [
        el("strong", { className: "ps-title" }, [
          svgIcon(GALLERY_STACK_ICON_SVG),
          el("span", { text: `Gallery (${pData?.gallery.length ?? 0})` })
        ]),
        canUpload ? el("button", {
          className: "ps-btn ps-btn-sm ps-btn-primary",
          attrs: {
            type: "button",
            title: "Add Gallery Images",
            "data-ps-modal-upload-gallery": "true"
          },
          onClick: async () => {
            const picked = await ctx.uploads.pickFile({ accept: ["image/*"], multiple: true });
            if (picked.length === 0)
              return;
            callbacks.send({
              type: "ps:gallery:upload",
              personaId,
              items: picked.map((f) => ({
                dataUrl: uint8ArrayToDataUrl(f.bytes, f.mimeType),
                filename: f.name
              }))
            });
          }
        }, [svgIcon(UPLOAD_ICON_SVG), el("span", { text: "Add" })]) : null
      ])
    ]);
    const galleryItems = pData?.gallery ?? [];
    let selectedGalleryId = null;
    const lightboxHost = el("div", { className: "ps-col", attrs: { "data-ps-gallery-lightbox": "true" } });
    const renderLightbox = () => {
      lightboxHost.innerHTML = "";
      if (!selectedGalleryId)
        return;
      const item = galleryItems.find((g) => g.id === selectedGalleryId);
      if (!item)
        return;
      const titleInput = el("input", {
        className: "ps-input",
        attrs: { type: "text", value: item.title, placeholder: "Title" }
      });
      const captionInput = el("input", {
        className: "ps-input",
        attrs: { type: "text", value: item.caption, placeholder: "Caption" }
      });
      lightboxHost.appendChild(el("div", { className: "ps-card", attrs: { "data-ps-lightbox-item": item.id } }, [
        el("div", { className: "ps-header" }, [
          el("strong", { text: item.title }),
          el("button", {
            className: "ps-btn ps-btn-sm",
            text: "Close",
            attrs: { type: "button" },
            onClick: () => {
              selectedGalleryId = null;
              renderLightbox();
            }
          })
        ]),
        el("img", {
          attrs: {
            src: imageUrlFromId(item.imageId),
            alt: item.title,
            style: "width:100%;max-height:280px;object-fit:contain;border-radius:8px;background:rgba(0,0,0,0.35)"
          }
        }),
        el("div", { className: "ps-row" }, [
          titleInput,
          captionInput,
          el("button", {
            className: "ps-btn ps-btn-sm ps-btn-primary",
            text: "Save",
            attrs: { type: "button" },
            onClick: () => {
              callbacks.send({
                type: "ps:gallery:update_item",
                personaId,
                itemId: item.id,
                patch: { title: titleInput.value, caption: captionInput.value }
              });
            }
          })
        ])
      ]));
    };
    gallerySection.appendChild(lightboxHost);
    if (galleryItems.length === 0) {
      gallerySection.appendChild(el("div", { className: "ps-empty", text: "No gallery images yet for this persona." }));
    } else {
      const grid = el("div", { className: "ps-grid" });
      for (const item of galleryItems) {
        grid.appendChild(el("div", { className: "ps-thumb-card", attrs: { "data-ps-gallery-item": item.id } }, [
          el("img", {
            className: "ps-thumb-img",
            attrs: { src: imageUrlFromId(item.imageId), alt: item.title, style: "cursor:pointer" },
            onClick: () => {
              selectedGalleryId = item.id;
              renderLightbox();
            }
          }),
          el("span", { text: item.title }),
          item.caption ? el("span", { className: "ps-subtitle", text: item.caption }) : null,
          el("div", { className: "ps-row" }, [
            el("button", {
              className: "ps-btn ps-btn-icon",
              attrs: {
                type: "button",
                title: "Use as Chat Avatar",
                "aria-label": "Use as Chat Avatar",
                "data-ps-promote-avatar": item.id
              },
              onClick: () => {
                callbacks.send({
                  type: "ps:gallery:promote_to_avatar",
                  personaId,
                  itemId: item.id,
                  activateInChatId: chatId
                });
              }
            }, [svgIcon(AVATAR_SWAP_ICON_SVG)]),
            el("button", {
              className: "ps-btn ps-btn-icon",
              attrs: {
                type: "button",
                title: item.favorite ? "Unfavorite" : "Favorite",
                "aria-label": item.favorite ? "Unfavorite" : "Favorite"
              },
              onClick: () => {
                callbacks.send({
                  type: "ps:gallery:update_item",
                  personaId,
                  itemId: item.id,
                  patch: { favorite: !item.favorite }
                });
              }
            }, [svgIcon(item.favorite ? STAR_FILLED_ICON_SVG : STAR_ICON_SVG)])
          ])
        ]));
      }
      gallerySection.appendChild(grid);
    }
    wrap.appendChild(gallerySection);
    root.appendChild(wrap);
  }
  function renderQuickComposerModalBody(root) {
    const snapshot = callbacks.getSnapshot();
    const chatId = getActiveChatId(ctx, snapshot);
    const personaId = snapshot?.activePersonaId ?? null;
    const persona = findPersonaSummary(snapshot, personaId);
    const pData = personaId && snapshot ? snapshot.store.personas[personaId] : undefined;
    const chatState = chatId && snapshot ? snapshot.store.chats[chatId] : undefined;
    const queuedLabel = personaId ? chatState?.queuedNextExpressionByPersona[personaId] ?? null : null;
    root.innerHTML = "";
    const wrap = el("div", { className: "ps-root", attrs: { "data-ps-modal": "quick-composer" } });
    if (!personaId) {
      wrap.appendChild(el("div", { className: "ps-empty", text: "No active persona detected. Open Persona Studio to configure personas." }));
      root.appendChild(wrap);
      return;
    }
    wrap.appendChild(el("div", { className: "ps-header" }, [
      el("div", { className: "ps-col" }, [
        el("h3", { className: "ps-title" }, [
          svgIcon(EXPRESSION_ICON_SVG),
          el("span", { text: persona?.name ?? "Persona" })
        ]),
        el("p", {
          className: "ps-subtitle",
          text: queuedLabel ? `Next message: ${queuedLabel}` : `Mode: ${pData?.expressionConfig.mode ?? "manual"}`
        })
      ]),
      el("button", {
        className: "ps-btn ps-btn-icon",
        attrs: {
          type: "button",
          title: "Open Persona Gallery & Avatars",
          "aria-label": "Open Persona Gallery & Avatars"
        },
        onClick: () => openGalleryAndAvatarModal(personaId)
      }, [svgIcon(GALLERY_STACK_ICON_SVG)])
    ]));
    const modeRow = el("div", { className: "ps-row" });
    for (const mode of ["manual", "sidecar", "council"]) {
      modeRow.appendChild(el("button", {
        className: pData?.expressionConfig.mode === mode ? "ps-btn ps-btn-sm ps-btn-primary" : "ps-btn ps-btn-sm",
        text: mode === "manual" ? "Manual" : mode === "sidecar" ? "Sidecar Auto" : "Council Auto",
        attrs: { type: "button", "data-ps-quick-mode": mode },
        onClick: () => {
          callbacks.send({
            type: "ps:expr:update_config",
            personaId,
            patch: { mode }
          });
        }
      }));
    }
    if (chatId && pData && pData.expressions.length > 0 && snapshot?.grantedPermissions.includes("generation")) {
      modeRow.appendChild(el("button", {
        className: "ps-btn ps-btn-sm",
        text: "Detect Now (Sidecar)",
        attrs: { type: "button", "data-ps-detect-now": "true" },
        onClick: () => {
          callbacks.send({
            type: "ps:expr:detect_now",
            chatId,
            personaId
          });
        }
      }));
    }
    if (pData && snapshot?.grantedPermissions.includes("ui_panels")) {
      modeRow.appendChild(el("button", {
        className: "ps-btn ps-btn-sm",
        text: pData.expressionConfig.portraitVisible ? "Hide Portrait" : "Show Portrait",
        attrs: { type: "button", "data-ps-toggle-portrait": "true" },
        onClick: () => {
          callbacks.send({
            type: "ps:expr:update_config",
            personaId,
            patch: { portraitVisible: !pData.expressionConfig.portraitVisible }
          });
        }
      }));
    }
    wrap.appendChild(modeRow);
    const expressions = pData?.expressions ?? [];
    if (expressions.length === 0) {
      wrap.appendChild(el("div", { className: "ps-empty", text: "No expressions uploaded for this persona yet." }));
      wrap.appendChild(el("button", {
        className: "ps-btn ps-btn-primary",
        text: "Upload Expressions in Persona Studio",
        attrs: { type: "button" },
        onClick: () => {
          closeActiveModal();
          callbacks.openStudio(personaId, "expressions");
        }
      }));
    } else {
      const grid = el("div", { className: "ps-grid" });
      if (chatId) {
        grid.appendChild(el("div", { className: !queuedLabel ? "ps-thumb-card ps-selected" : "ps-thumb-card" }, [
          el("span", { text: "Auto / Default" }),
          el("span", { className: "ps-subtitle", text: "Clear next-message override" }),
          el("button", {
            className: "ps-btn ps-btn-sm",
            text: "Clear Queue",
            attrs: { type: "button", "data-ps-clear-queue": "true" },
            onClick: () => {
              callbacks.send({
                type: "ps:expr:queue_next",
                chatId,
                personaId,
                label: null
              });
            }
          })
        ]));
      }
      for (const expr of expressions) {
        const isQueued = queuedLabel?.toLowerCase() === expr.label.toLowerCase();
        grid.appendChild(el("div", {
          className: isQueued ? "ps-thumb-card ps-selected" : "ps-thumb-card",
          attrs: { "data-ps-expr-card": expr.label }
        }, [
          el("img", {
            className: "ps-thumb-img",
            attrs: { src: imageUrlFromId(expr.imageId), alt: expr.label }
          }),
          el("span", { text: expr.label }),
          chatId ? el("button", {
            className: "ps-btn ps-btn-sm ps-btn-primary",
            text: isQueued ? "Queued" : "Use Next Msg",
            attrs: { type: "button", "data-ps-queue-expr": expr.label },
            onClick: () => {
              callbacks.send({
                type: "ps:expr:queue_next",
                chatId,
                personaId,
                label: expr.label
              });
            }
          }) : null
        ]));
      }
      wrap.appendChild(grid);
    }
    root.appendChild(wrap);
  }
  function openGalleryAndAvatarModal(personaId) {
    closeActiveModal();
    const modal = ctx.ui.showModal({
      title: "Persona Gallery & Avatars",
      width: 640,
      maxHeight: 620
    });
    activeModal = modal;
    activeModalKind = { kind: "gallery-avatar", personaId };
    modal.onDismiss(() => {
      if (activeModal === modal) {
        activeModal = null;
        activeModalKind = null;
      }
    });
    renderGalleryAndAvatarModalBody(modal.root, personaId);
  }
  function openQuickComposerModal() {
    closeActiveModal();
    const modal = ctx.ui.showModal({
      title: "Persona Expressions & Avatars",
      width: 520,
      maxHeight: 560
    });
    activeModal = modal;
    activeModalKind = { kind: "quick-composer" };
    modal.onDismiss(() => {
      if (activeModal === modal) {
        activeModal = null;
        activeModalKind = null;
      }
    });
    renderQuickComposerModalBody(modal.root);
  }
  disposers.push(registerHostIntent(ctx, "image-preview", (detail) => {
    const snapshot = callbacks.getSnapshot();
    const personaId = resolvePersonaIdFromPreviewDetail(snapshot, detail);
    if (!personaId)
      return false;
    openGalleryAndAvatarModal(personaId);
    return true;
  }));
  disposers.push(registerHostDomDecorator(ctx, {
    mount: "message_header",
    priority: 20,
    render(root) {
      headerRoots.add(root);
      applyUserMessageHeader(root, callbacks.getSnapshot());
      return () => {
        headerRoots.delete(root);
      };
    },
    update(root) {
      applyUserMessageHeader(root, callbacks.getSnapshot());
    }
  }));
  for (const mount of SIGNATURE_MOUNTS) {
    disposers.push(registerHostDomDecorator(ctx, {
      mount,
      priority: 30,
      render(root) {
        signatureRoots.set(root, mount);
        applyUserMessageSignature(root, mount, callbacks.getSnapshot());
        return () => {
          const injected = signatureInjectedByRoot.get(root);
          if (injected) {
            ctx.dom.uninject(injected);
            signatureInjectedByRoot.delete(root);
          }
          signatureRoots.delete(root);
        };
      },
      update(root) {
        applyUserMessageSignature(root, mount, callbacks.getSnapshot());
      }
    }));
  }
  disposers.push(registerHostDomDecorator(ctx, {
    mount: "chat_input_tools_left",
    priority: 10,
    render(root, meta) {
      composerRoots.add(root);
      renderComposerButton(root, callbacks.getSnapshot());
      callbacks.onComposerMounted?.(meta.node);
      return () => {
        composerRoots.delete(root);
        composerButtonByRoot.delete(root);
        composerSignatures.delete(root);
      };
    },
    update(root, meta) {
      renderComposerButton(root, callbacks.getSnapshot());
      callbacks.onComposerMounted?.(meta.node);
    }
  }));
  inputActionHandle = ctx.ui.registerInputBarAction({
    id: "persona_studio_quick_picker",
    label: "Persona Expression & Avatar",
    subtitle: "Pick next expression or alternate avatar",
    iconSvg: EXPRESSION_ICON_SVG,
    enabled: true
  });
  const unsubInputClick = inputActionHandle.onClick(() => {
    openQuickComposerModal();
  });
  disposers.push(unsubInputClick);
  function syncFromSnapshot(snapshot) {
    syncCustomCss(snapshot);
    for (const root of [...headerRoots]) {
      applyUserMessageHeader(root, snapshot);
    }
    for (const [root, mount] of [...signatureRoots]) {
      applyUserMessageSignature(root, mount, snapshot);
    }
    for (const root of [...composerRoots]) {
      renderComposerButton(root, snapshot);
    }
    syncFloatPortrait(snapshot);
    if (activeModal && activeModalKind) {
      if (activeModalKind.kind === "gallery-avatar") {
        renderGalleryAndAvatarModalBody(activeModal.root, activeModalKind.personaId);
      } else {
        renderQuickComposerModalBody(activeModal.root);
      }
    }
  }
  function destroy() {
    closeActiveModal();
    destroyFloatPortrait();
    if (removeCustomCssStyle) {
      removeCustomCssStyle();
      removeCustomCssStyle = null;
    }
    for (const [, injected] of [...signatureInjectedByRoot]) {
      ctx.dom.uninject(injected);
    }
    signatureInjectedByRoot.clear();
    if (inputActionHandle) {
      inputActionHandle.destroy();
      inputActionHandle = null;
    }
    for (const dispose of disposers.splice(0)) {
      dispose();
    }
    headerRoots.clear();
    signatureRoots.clear();
    composerRoots.clear();
  }
  return {
    syncFromSnapshot,
    openGalleryAndAvatarModal,
    openQuickComposerModal,
    destroy
  };
}

// src/frontend/studio-panel.ts
var STUDIO_TABS = [
  { id: "gallery", label: "Gallery", iconSvg: GALLERY_STACK_ICON_SVG },
  { id: "avatars", label: "Alt Avatars", iconSvg: AVATAR_SWAP_ICON_SVG },
  { id: "expressions", label: "Expressions", iconSvg: EXPRESSION_ICON_SVG },
  { id: "folders", label: "Add-on Folders", iconSvg: FOLDER_ICON_SVG },
  { id: "regexes", label: "Regexes", iconSvg: REGEX_ICON_SVG },
  { id: "style", label: "Custom CSS & Sig", iconSvg: STYLE_ICON_SVG }
];
function createStudioPanel(ctx, callbacks) {
  let selectedPersonaId = null;
  let activeTab = "gallery";
  let lastNotice = null;
  let folderSearch = "";
  let galleryFavoritesOnly = false;
  let previewSignatureInjected = null;
  const disposers = [];
  const drawerHandle = ctx.ui.registerDrawerTab({
    id: "persona_studio",
    title: "Persona Studio",
    shortName: "Personas+",
    description: "Manage persona galleries, alternate avatars, expressions, add-on folders, regexes, and custom CSS/signatures.",
    keywords: ["persona", "gallery", "avatar", "expression", "regex", "signature", "css"],
    iconSvg: STUDIO_ICON_SVG
  });
  disposers.push(drawerHandle.onActivate(() => {
    callbacks.send({
      type: "ps:refresh",
      activeChatId: ctx.getActiveChat()?.chatId ?? null
    });
  }));
  const editorRoots = new Map;
  const editorRenderedPersona = new WeakMap;
  function renderPersonaEditorIcons(root, personaId) {
    if (editorRenderedPersona.get(root) === personaId && root.querySelector(".ps-editor-icon-grid") !== null) {
      return;
    }
    editorRenderedPersona.set(root, personaId);
    root.innerHTML = "";
    const makeIconBtn = (opts) => el("button", {
      className: opts.primary ? "ps-editor-icon-btn ps-primary-icon" : "ps-editor-icon-btn",
      attrs: {
        type: "button",
        title: opts.title,
        "aria-label": opts.title,
        ...opts.dataAttr
      },
      onClick: (ev) => {
        ev.stopPropagation();
        opts.onClick();
      }
    }, [svgIcon(opts.iconSvg)]);
    const grid = el("div", {
      className: "ps-editor-icon-grid",
      attrs: { "data-ps-editor-persona": personaId }
    }, [
      makeIconBtn({
        iconSvg: GALLERY_STACK_ICON_SVG,
        title: "Persona Gallery & Avatars",
        primary: true,
        dataAttr: { "data-ps-editor-open-gallery": personaId },
        onClick: () => callbacks.openGalleryModal(personaId)
      }),
      makeIconBtn({
        iconSvg: AVATAR_SWAP_ICON_SVG,
        title: "Alternate Avatars",
        dataAttr: { "data-ps-editor-open-tab": "avatars" },
        onClick: () => focusPersonaTab(personaId, "avatars")
      }),
      makeIconBtn({
        iconSvg: EXPRESSION_ICON_SVG,
        title: "Persona Expressions",
        dataAttr: { "data-ps-editor-open-tab": "expressions" },
        onClick: () => focusPersonaTab(personaId, "expressions")
      }),
      makeIconBtn({
        iconSvg: FOLDER_ICON_SVG,
        title: "Add-on Folders",
        dataAttr: { "data-ps-editor-open-tab": "folders" },
        onClick: () => focusPersonaTab(personaId, "folders")
      }),
      makeIconBtn({
        iconSvg: REGEX_ICON_SVG,
        title: "Persona Regexes",
        dataAttr: { "data-ps-editor-open-tab": "regexes" },
        onClick: () => focusPersonaTab(personaId, "regexes")
      }),
      makeIconBtn({
        iconSvg: STYLE_ICON_SVG,
        title: "Custom CSS & Signature",
        dataAttr: { "data-ps-editor-open-tab": "style" },
        onClick: () => focusPersonaTab(personaId, "style")
      })
    ]);
    root.appendChild(grid);
  }
  disposers.push(registerHostDomDecorator(ctx, {
    mount: "persona_editor_tab",
    priority: 10,
    render(root, meta) {
      const personaId = extractPersonaIdFromEditorScope(meta.scope) ?? callbacks.getSnapshot()?.activePersonaId ?? "";
      if (!personaId)
        return;
      editorRoots.set(root, personaId);
      renderPersonaEditorIcons(root, personaId);
      return () => {
        editorRoots.delete(root);
        editorRenderedPersona.delete(root);
      };
    },
    update(root, meta) {
      const personaId = extractPersonaIdFromEditorScope(meta.scope) ?? editorRoots.get(root) ?? callbacks.getSnapshot()?.activePersonaId ?? "";
      if (!personaId)
        return;
      editorRoots.set(root, personaId);
      renderPersonaEditorIcons(root, personaId);
    }
  }));
  function resolveSelectedPersona(snapshot) {
    if (snapshot.personas.length === 0)
      return null;
    if (selectedPersonaId) {
      const existing = snapshot.personas.find((p) => p.id === selectedPersonaId);
      if (existing)
        return existing;
    }
    if (snapshot.activePersonaId) {
      const active = snapshot.personas.find((p) => p.id === snapshot.activePersonaId);
      if (active) {
        selectedPersonaId = active.id;
        return active;
      }
    }
    selectedPersonaId = snapshot.personas[0].id;
    return snapshot.personas[0];
  }
  function clearPreviewSignature() {
    if (previewSignatureInjected) {
      ctx.dom.uninject(previewSignatureInjected);
      previewSignatureInjected = null;
    }
  }
  function buildPermissionBanner(snapshot, required, featureLabel) {
    if (snapshot.grantedPermissions.includes(required))
      return null;
    return el("div", { className: "ps-banner-warn" }, [
      el("span", {
        text: `${featureLabel} needs the "${required}" permission. `
      }),
      el("button", {
        className: "ps-btn ps-btn-sm ps-btn-primary",
        text: `Request "${required}"`,
        attrs: { type: "button" },
        onClick: async () => {
          await ctx.permissions.request([required]);
          callbacks.send({
            type: "ps:refresh",
            activeChatId: ctx.getActiveChat()?.chatId ?? null
          });
        }
      })
    ]);
  }
  function renderGalleryTab(snapshot, persona, data) {
    const chatId = ctx.getActiveChat()?.chatId ?? snapshot.activeChatId;
    const section = el("div", { className: "ps-col", attrs: { "data-ps-tab-content": "gallery" } });
    const permBanner = buildPermissionBanner(snapshot, "images", "Uploading gallery images");
    if (permBanner)
      section.appendChild(permBanner);
    section.appendChild(el("div", { className: "ps-row" }, [
      el("button", {
        className: "ps-btn ps-btn-primary",
        text: "+ Upload Gallery Images",
        attrs: { type: "button", "data-ps-upload-gallery": "true" },
        onClick: async () => {
          const files = await ctx.uploads.pickFile({ accept: ["image/*"], multiple: true });
          if (files.length === 0)
            return;
          callbacks.send({
            type: "ps:gallery:upload",
            personaId: persona.id,
            items: files.map((f) => ({
              dataUrl: uint8ArrayToDataUrl(f.bytes, f.mimeType),
              filename: f.name
            }))
          });
        }
      }),
      el("button", {
        className: galleryFavoritesOnly ? "ps-btn ps-btn-primary" : "ps-btn",
        text: galleryFavoritesOnly ? "Favorites Only: ON" : "Favorites Only",
        attrs: { type: "button" },
        onClick: () => {
          galleryFavoritesOnly = !galleryFavoritesOnly;
          render(callbacks.getSnapshot(), lastNotice);
        }
      })
    ]));
    const items = galleryFavoritesOnly ? data.gallery.filter((g) => g.favorite) : data.gallery;
    if (items.length === 0) {
      section.appendChild(el("div", {
        className: "ps-empty",
        text: "No images in this persona's gallery yet. Upload art, outfits, or portraits here!"
      }));
      return section;
    }
    const grid = el("div", { className: "ps-grid" });
    for (const item of items) {
      grid.appendChild(el("div", { className: "ps-thumb-card", attrs: { "data-ps-studio-gallery": item.id } }, [
        el("img", {
          className: "ps-thumb-img",
          attrs: { src: imageUrlFromId(item.imageId), alt: item.title }
        }),
        el("strong", { text: item.title }),
        item.caption ? el("span", { className: "ps-subtitle", text: item.caption }) : null,
        el("div", { className: "ps-row" }, [
          el("button", {
            className: "ps-btn ps-btn-sm",
            text: "Alt Avatar",
            attrs: { type: "button" },
            onClick: () => {
              callbacks.send({
                type: "ps:gallery:promote_to_avatar",
                personaId: persona.id,
                itemId: item.id,
                activateInChatId: chatId
              });
            }
          }),
          el("button", {
            className: "ps-btn ps-btn-sm",
            text: "Expression",
            attrs: { type: "button" },
            onClick: () => {
              callbacks.send({
                type: "ps:gallery:promote_to_expression",
                personaId: persona.id,
                itemId: item.id,
                label: item.title
              });
            }
          }),
          el("button", {
            className: "ps-btn ps-btn-sm",
            text: item.favorite ? "Unstar" : "Star",
            attrs: { type: "button" },
            onClick: () => {
              callbacks.send({
                type: "ps:gallery:update_item",
                personaId: persona.id,
                itemId: item.id,
                patch: { favorite: !item.favorite }
              });
            }
          }),
          el("button", {
            className: "ps-btn ps-btn-sm ps-btn-danger",
            text: "Delete",
            attrs: { type: "button" },
            onClick: () => {
              callbacks.send({
                type: "ps:gallery:delete_item",
                personaId: persona.id,
                itemId: item.id,
                deleteImageAsset: false
              });
            }
          })
        ])
      ]));
    }
    section.appendChild(grid);
    return section;
  }
  function renderAvatarsTab(snapshot, persona, data) {
    const chatId = ctx.getActiveChat()?.chatId ?? snapshot.activeChatId;
    const activeAlt = resolveEffectiveAltAvatar(snapshot.store, persona.id, chatId);
    const section = el("div", { className: "ps-col", attrs: { "data-ps-tab-content": "avatars" } });
    const permBanner = buildPermissionBanner(snapshot, "images", "Uploading alternate avatars");
    if (permBanner)
      section.appendChild(permBanner);
    const labelInput = el("input", {
      className: "ps-input",
      attrs: { type: "text", placeholder: "Avatar label (e.g. Armor, Casual)" }
    });
    section.appendChild(el("div", { className: "ps-row" }, [
      labelInput,
      el("button", {
        className: "ps-btn ps-btn-primary",
        text: "+ Upload Alternate Avatar",
        attrs: { type: "button", "data-ps-upload-avatar": "true" },
        onClick: async () => {
          const files = await ctx.uploads.pickFile({ accept: ["image/*"], multiple: false });
          if (files.length === 0)
            return;
          const f = files[0];
          callbacks.send({
            type: "ps:avatar:upload",
            personaId: persona.id,
            dataUrl: uint8ArrayToDataUrl(f.bytes, f.mimeType),
            filename: f.name,
            label: labelInput.value.trim() || undefined,
            activateInChatId: chatId
          });
        }
      })
    ]));
    const grid = el("div", { className: "ps-grid" });
    grid.appendChild(el("div", { className: !activeAlt ? "ps-thumb-card ps-selected" : "ps-thumb-card" }, [
      el("img", {
        className: "ps-thumb-img",
        attrs: {
          src: persona.imageId ? imageUrlFromId(persona.imageId) : `/api/v1/personas/${encodeURIComponent(persona.id)}/avatar`,
          alt: "Base Avatar"
        }
      }),
      el("strong", { text: "Base Persona Avatar" }),
      chatId ? el("button", {
        className: "ps-btn ps-btn-sm",
        text: "Use in Chat",
        attrs: { type: "button" },
        onClick: () => {
          callbacks.send({
            type: "ps:avatar:set_chat_active",
            chatId,
            personaId: persona.id,
            avatarId: null
          });
        }
      }) : null
    ]));
    for (const alt of data.altAvatars) {
      const isActive = activeAlt?.id === alt.id;
      const isDefault = data.defaultAltAvatarId === alt.id;
      grid.appendChild(el("div", {
        className: isActive ? "ps-thumb-card ps-selected" : "ps-thumb-card",
        attrs: { "data-ps-studio-avatar": alt.id }
      }, [
        el("img", {
          className: "ps-thumb-img",
          attrs: { src: imageUrlFromId(alt.imageId), alt: alt.label }
        }),
        el("strong", { text: alt.label }),
        el("div", { className: "ps-row" }, [
          chatId ? el("button", {
            className: "ps-btn ps-btn-sm ps-btn-primary",
            text: isActive ? "Active" : "This Chat",
            attrs: { type: "button" },
            onClick: () => {
              callbacks.send({
                type: "ps:avatar:set_chat_active",
                chatId,
                personaId: persona.id,
                avatarId: alt.id
              });
            }
          }) : null,
          el("button", {
            className: "ps-btn ps-btn-sm",
            text: isDefault ? "Default ★" : "Default",
            attrs: { type: "button" },
            onClick: () => {
              callbacks.send({
                type: "ps:avatar:set_default",
                personaId: persona.id,
                avatarId: isDefault ? null : alt.id
              });
            }
          }),
          el("button", {
            className: "ps-btn ps-btn-sm ps-btn-danger",
            text: "Delete",
            attrs: { type: "button" },
            onClick: () => {
              callbacks.send({
                type: "ps:avatar:delete",
                personaId: persona.id,
                avatarId: alt.id
              });
            }
          })
        ])
      ]));
    }
    section.appendChild(grid);
    return section;
  }
  function renderExpressionsTab(snapshot, persona, data) {
    const chatId = ctx.getActiveChat()?.chatId ?? snapshot.activeChatId;
    const cfg = data.expressionConfig;
    const section = el("div", { className: "ps-col", attrs: { "data-ps-tab-content": "expressions" } });
    const imgBanner = buildPermissionBanner(snapshot, "images", "Uploading expression sprites");
    if (imgBanner)
      section.appendChild(imgBanner);
    const modeSelect = el("select", {
      className: "ps-select",
      attrs: { "data-ps-expr-mode": "true" },
      onChange: (ev) => {
        const val = ev.target.value;
        callbacks.send({
          type: "ps:expr:update_config",
          personaId: persona.id,
          patch: { mode: val }
        });
      }
    }, [
      el("option", { text: "Manual (Composer Picker)", attrs: { value: "manual" } }),
      el("option", { text: "Sidecar LLM Auto-Detect", attrs: { value: "sidecar" } }),
      el("option", { text: "Council Tool Auto-Select", attrs: { value: "council" } })
    ]);
    modeSelect.value = cfg.mode;
    const displaySelect = el("select", {
      className: "ps-select",
      attrs: { "data-ps-expr-display": "true" },
      onChange: (ev) => {
        const val = ev.target.value;
        callbacks.send({
          type: "ps:expr:update_config",
          personaId: persona.id,
          patch: { displayMode: val }
        });
      }
    }, [
      el("option", { text: "Both (Message Avatar + Portrait)", attrs: { value: "both" } }),
      el("option", { text: "Message Avatar Only", attrs: { value: "avatar_only" } }),
      el("option", { text: "Floating Portrait Only", attrs: { value: "portrait_only" } })
    ]);
    displaySelect.value = cfg.displayMode;
    const configCard = el("div", { className: "ps-card" }, [
      el("div", { className: "ps-row" }, [
        el("label", { text: "Detection Mode:" }),
        modeSelect,
        el("label", { text: "Display:" }),
        displaySelect
      ])
    ]);
    if (cfg.mode === "sidecar") {
      const genBanner = buildPermissionBanner(snapshot, "generation", "Sidecar auto-detection");
      if (genBanner)
        configCard.appendChild(genBanner);
      const connSelect = el("select", {
        className: "ps-select",
        attrs: { "data-ps-sidecar-conn": "true" },
        onChange: (ev) => {
          const val = ev.target.value || null;
          callbacks.send({
            type: "ps:expr:update_config",
            personaId: persona.id,
            patch: { sidecarConnectionId: val, sidecarModel: null }
          });
          if (val) {
            callbacks.send({ type: "ps:expr:list_models", connectionId: val });
          }
        }
      }, [
        el("option", { text: "(Auto / First Connection)", attrs: { value: "" } }),
        ...snapshot.connections.map((c) => el("option", { text: `${c.name} (${c.model})`, attrs: { value: c.id } }))
      ]);
      connSelect.value = cfg.sidecarConnectionId ?? "";
      const models = cfg.sidecarConnectionId ? callbacks.getModelsForConnection(cfg.sidecarConnectionId) : [];
      const modelInput = el("input", {
        className: "ps-input",
        attrs: {
          type: "text",
          placeholder: models.length > 0 ? `Model override (e.g. ${models[0].id})` : "Optional model override",
          value: cfg.sidecarModel ?? ""
        },
        onChange: (ev) => {
          const val = ev.target.value.trim() || null;
          callbacks.send({
            type: "ps:expr:update_config",
            personaId: persona.id,
            patch: { sidecarModel: val }
          });
        }
      });
      configCard.appendChild(el("div", { className: "ps-row" }, [
        el("label", { text: "Sidecar Connection:" }),
        connSelect,
        modelInput
      ]));
    } else if (cfg.mode === "council") {
      const toolsBanner = buildPermissionBanner(snapshot, "tools", "Council tool auto-selection");
      if (toolsBanner)
        configCard.appendChild(toolsBanner);
      configCard.appendChild(el("p", {
        className: "ps-subtitle",
        text: 'Council members can invoke the "Set Persona Expression" tool automatically.'
      }));
    }
    if (cfg.displayMode !== "avatar_only") {
      const uiBanner = buildPermissionBanner(snapshot, "ui_panels", "Floating Persona Portrait panel");
      if (uiBanner)
        configCard.appendChild(uiBanner);
      configCard.appendChild(el("div", { className: "ps-row" }, [
        el("button", {
          className: cfg.portraitVisible ? "ps-btn ps-btn-sm ps-btn-primary" : "ps-btn ps-btn-sm",
          text: cfg.portraitVisible ? "Portrait Sprite: Visible" : "Portrait Sprite: Hidden",
          attrs: { type: "button", "data-ps-studio-toggle-portrait": "true" },
          onClick: () => {
            callbacks.send({
              type: "ps:expr:update_config",
              personaId: persona.id,
              patch: { portraitVisible: !cfg.portraitVisible }
            });
          }
        })
      ]));
    }
    section.appendChild(configCard);
    section.appendChild(el("div", { className: "ps-row" }, [
      el("button", {
        className: "ps-btn ps-btn-primary",
        text: "+ Upload Expressions (Batch)",
        attrs: { type: "button", "data-ps-upload-exprs": "true" },
        onClick: async () => {
          const files = await ctx.uploads.pickFile({ accept: ["image/*"], multiple: true });
          if (files.length === 0)
            return;
          callbacks.send({
            type: "ps:expr:upload_batch",
            personaId: persona.id,
            items: files.map((f) => ({
              dataUrl: uint8ArrayToDataUrl(f.bytes, f.mimeType),
              filename: f.name
            }))
          });
        }
      }),
      chatId && data.expressions.length > 0 && snapshot.grantedPermissions.includes("generation") ? el("button", {
        className: "ps-btn",
        text: "Detect Now (Sidecar)",
        attrs: { type: "button" },
        onClick: () => {
          callbacks.send({
            type: "ps:expr:detect_now",
            chatId,
            personaId: persona.id
          });
        }
      }) : null
    ]));
    if (data.expressions.length === 0) {
      section.appendChild(el("div", {
        className: "ps-empty",
        text: "No expression sprites yet. Multi-select PNG/WebP sprites (filenames like happy.png, blush.png become labels automatically!)."
      }));
      return section;
    }
    const grid = el("div", { className: "ps-grid" });
    for (const expr of data.expressions) {
      grid.appendChild(el("div", { className: "ps-thumb-card", attrs: { "data-ps-studio-expr": expr.label } }, [
        el("img", {
          className: "ps-thumb-img",
          attrs: { src: imageUrlFromId(expr.imageId), alt: expr.label }
        }),
        el("strong", { text: expr.label }),
        el("div", { className: "ps-row" }, [
          chatId ? el("button", {
            className: "ps-btn ps-btn-sm ps-btn-primary",
            text: "Queue Next",
            attrs: { type: "button" },
            onClick: () => {
              callbacks.send({
                type: "ps:expr:queue_next",
                chatId,
                personaId: persona.id,
                label: expr.label
              });
            }
          }) : null,
          el("button", {
            className: "ps-btn ps-btn-sm",
            text: cfg.fallbackLabel === expr.label ? "Fallback ★" : "Fallback",
            attrs: { type: "button" },
            onClick: () => {
              callbacks.send({
                type: "ps:expr:update_config",
                personaId: persona.id,
                patch: { fallbackLabel: cfg.fallbackLabel === expr.label ? null : expr.label }
              });
            }
          }),
          el("button", {
            className: "ps-btn ps-btn-sm ps-btn-danger",
            text: "Delete",
            attrs: { type: "button" },
            onClick: () => {
              callbacks.send({
                type: "ps:expr:delete",
                personaId: persona.id,
                expressionId: expr.id
              });
            }
          })
        ])
      ]));
    }
    section.appendChild(grid);
    return section;
  }
  function renderFoldersTab(snapshot, persona, data) {
    const section = el("div", { className: "ps-col", attrs: { "data-ps-tab-content": "folders" } });
    const newFolderName = el("input", {
      className: "ps-input",
      attrs: { type: "text", placeholder: "New folder (e.g. Outfits, Abilities)", style: "flex:1;min-width:120px" }
    });
    const newFolderColor = el("input", {
      className: "ps-input",
      attrs: { type: "color", value: "#8b7cf8", style: "width:34px;padding:2px" }
    });
    const searchInput = el("input", {
      className: "ps-input",
      attrs: { type: "text", placeholder: "Filter add-ons...", value: folderSearch, style: "width:100%" },
      onInput: (ev) => {
        folderSearch = ev.target.value;
        render(callbacks.getSnapshot(), lastNotice);
      }
    });
    section.appendChild(el("div", { className: "ps-row" }, [
      newFolderName,
      newFolderColor,
      el("button", {
        className: "ps-btn ps-btn-primary ps-btn-icon",
        attrs: {
          type: "button",
          title: "Create Folder",
          "aria-label": "Create Folder",
          "data-ps-create-folder": "true"
        },
        onClick: () => {
          const name = newFolderName.value.trim();
          if (!name)
            return;
          callbacks.send({
            type: "ps:folders:create",
            personaId: persona.id,
            name,
            color: newFolderColor.value
          });
        }
      }, [svgIcon(FOLDER_PLUS_ICON_SVG)]),
      el("button", {
        className: "ps-btn ps-btn-icon",
        attrs: {
          type: "button",
          title: 'Auto-group add-ons by "Prefix : Name"',
          "aria-label": "Auto-group add-ons",
          "data-ps-autogroup-folders": "true"
        },
        onClick: () => {
          callbacks.send({
            type: "ps:folders:auto_group",
            personaId: persona.id
          });
        }
      }, [svgIcon(WAND_ICON_SVG)])
    ]));
    section.appendChild(searchInput);
    const attachedGlobalMap = new Map(persona.attachedGlobalAddons.map((g) => [g.id, g.enabled]));
    const allAddons = [
      ...persona.localAddons.map((a) => ({
        kind: "local",
        id: a.id,
        label: a.label,
        enabled: a.enabled,
        folderId: data.addonFolderAssignments[makeAddonAssignmentKey("local", a.id)] ?? null
      })),
      ...snapshot.globalAddons.filter((g) => attachedGlobalMap.has(g.id)).map((g) => ({
        kind: "global",
        id: g.id,
        label: `${g.label} (Global)`,
        enabled: attachedGlobalMap.get(g.id) ?? false,
        folderId: data.addonFolderAssignments[makeAddonAssignmentKey("global", g.id)] ?? null
      }))
    ].filter((a) => !folderSearch.trim() || a.label.toLowerCase().includes(folderSearch.toLowerCase()));
    const renderAddonRow = (addon) => {
      const folderPicker = el("select", {
        className: "ps-native-folder-select",
        onChange: (ev) => {
          const nextFolder = ev.target.value || null;
          callbacks.send({
            type: "ps:folders:assign",
            personaId: persona.id,
            addonKind: addon.kind,
            addonId: addon.id,
            folderId: nextFolder
          });
        }
      }, [
        el("option", { text: "Uncategorized", attrs: { value: "" } }),
        ...data.addonFolders.map((f) => el("option", { text: f.name, attrs: { value: f.id } }))
      ]);
      folderPicker.value = addon.folderId ?? "";
      return el("div", { className: "ps-header", attrs: { style: "padding:3px 6px" } }, [
        el("span", { text: `${addon.enabled ? "●" : "○"} ${addon.label}` }),
        folderPicker
      ]);
    };
    for (const folder of data.addonFolders) {
      const members = allAddons.filter((a) => a.folderId === folder.id);
      const onCount = members.filter((m) => m.enabled).length;
      const allOn = members.length > 0 && onCount === members.length;
      const group = el("div", { className: "ps-folder-group", attrs: { "data-ps-folder-card": folder.id } }, [
        el("div", { className: "ps-folder-header-row" }, [
          el("button", {
            className: "ps-folder-accordion-btn",
            attrs: { type: "button" },
            onClick: () => {
              callbacks.send({
                type: "ps:folders:update",
                personaId: persona.id,
                folderId: folder.id,
                patch: { collapsed: !folder.collapsed }
              });
            }
          }, [
            svgIcon(CHEVRON_RIGHT_ICON_SVG, folder.collapsed ? "ps-folder-chevron" : "ps-folder-chevron ps-folder-chevron-open"),
            svgIcon(FOLDER_ICON_SVG, undefined, folder.color),
            el("span", { className: "ps-folder-name", text: folder.name }),
            el("span", { className: "ps-folder-count", text: `${onCount}/${members.length}` })
          ]),
          el("button", {
            className: allOn ? "ps-btn ps-btn-icon ps-btn-primary" : "ps-btn ps-btn-icon",
            attrs: {
              type: "button",
              title: allOn ? "Disable All in Folder" : "Enable All in Folder",
              "aria-label": allOn ? "Disable All in Folder" : "Enable All in Folder"
            },
            onClick: () => {
              callbacks.send({
                type: "ps:folders:bulk_toggle",
                personaId: persona.id,
                folderId: folder.id,
                enabled: !allOn
              });
            }
          }, [svgIcon(POWER_ICON_SVG)]),
          el("button", {
            className: "ps-btn ps-btn-icon ps-btn-danger",
            attrs: { type: "button", title: "Delete Folder", "aria-label": "Delete Folder" },
            onClick: () => {
              callbacks.send({
                type: "ps:folders:delete",
                personaId: persona.id,
                folderId: folder.id
              });
            }
          }, [svgIcon(TRASH_ICON_SVG)])
        ])
      ]);
      if (!folder.collapsed) {
        const listCard = el("div", { className: "ps-card" });
        if (members.length === 0) {
          listCard.appendChild(el("div", { className: "ps-subtitle", text: "No add-ons assigned yet." }));
        } else {
          for (const m of members)
            listCard.appendChild(renderAddonRow(m));
        }
        group.appendChild(listCard);
      }
      section.appendChild(group);
    }
    const uncategorized = allAddons.filter((a) => !a.folderId || !data.addonFolders.some((f) => f.id === a.folderId));
    const uncatCard = el("div", { className: "ps-card" }, [
      el("div", { className: "ps-header" }, [
        el("span", { className: "ps-folder-name", text: "Uncategorized" }),
        el("span", { className: "ps-folder-count", text: String(uncategorized.length) })
      ])
    ]);
    if (uncategorized.length === 0) {
      uncatCard.appendChild(el("div", { className: "ps-subtitle", text: "No uncategorized add-ons." }));
    } else {
      for (const a of uncategorized)
        uncatCard.appendChild(renderAddonRow(a));
    }
    section.appendChild(uncatCard);
    return section;
  }
  function renderRegexesTab(snapshot, persona, data) {
    const chatId = ctx.getActiveChat()?.chatId ?? snapshot.activeChatId;
    const section = el("div", { className: "ps-col", attrs: { "data-ps-tab-content": "regexes" } });
    const permBanner = buildPermissionBanner(snapshot, "regex_scripts", "Syncing persona regexes");
    if (permBanner)
      section.appendChild(permBanner);
    section.appendChild(el("div", { className: "ps-header" }, [
      el("span", {
        className: "ps-subtitle",
        text: `Synced to active chat: ${snapshot.syncedRegexCount} managed rule(s). Never modifies your own regex scripts.`
      }),
      el("button", {
        className: "ps-btn ps-btn-sm",
        text: "Sync Now",
        attrs: { type: "button" },
        onClick: () => callbacks.send({ type: "ps:regex:sync_now", activeChatId: chatId })
      })
    ]));
    const nameIn = el("input", { className: "ps-input", attrs: { type: "text", placeholder: "Rule name" } });
    const findIn = el("input", { className: "ps-input", attrs: { type: "text", placeholder: "Find regex (e.g. \\bfoo\\b)" } });
    const replaceIn = el("input", { className: "ps-input", attrs: { type: "text", placeholder: "Replace with" } });
    const flagsIn = el("input", { className: "ps-input", attrs: { type: "text", value: "g", placeholder: "Flags" } });
    const targetSel = el("select", { className: "ps-select" }, [
      el("option", { text: "Display", attrs: { value: "display" } }),
      el("option", { text: "Prompt", attrs: { value: "prompt" } }),
      el("option", { text: "Response", attrs: { value: "response" } })
    ]);
    const placementSel = el("select", { className: "ps-select" }, [
      el("option", { text: "User + AI", attrs: { value: "both" } }),
      el("option", { text: "User Input Only", attrs: { value: "user_input" } }),
      el("option", { text: "AI Output Only", attrs: { value: "ai_output" } })
    ]);
    section.appendChild(el("div", { className: "ps-card" }, [
      el("strong", { text: "Add Persona Regex Rule" }),
      el("div", { className: "ps-row" }, [nameIn, findIn, replaceIn]),
      el("div", { className: "ps-row" }, [
        flagsIn,
        targetSel,
        placementSel,
        el("button", {
          className: "ps-btn ps-btn-primary",
          text: "+ Add Rule",
          attrs: { type: "button", "data-ps-add-regex": "true" },
          onClick: () => {
            const pVal = placementSel.value;
            const placement = pVal === "user_input" ? ["user_input"] : pVal === "ai_output" ? ["ai_output"] : ["user_input", "ai_output"];
            callbacks.send({
              type: "ps:regex:upsert",
              personaId: persona.id,
              activeChatId: chatId,
              rule: {
                name: nameIn.value,
                findRegex: findIn.value,
                replaceString: replaceIn.value,
                flags: flagsIn.value || "g",
                target: targetSel.value,
                placement
              }
            });
          }
        })
      ])
    ]));
    const importable = snapshot.libraryRegexes.filter((r) => !r.managedByPersonaStudio);
    if (importable.length > 0) {
      const importSel = el("select", { className: "ps-select" }, importable.map((r) => el("option", {
        text: `${r.name} [${r.scope}/${r.target}]`,
        attrs: { value: r.id }
      })));
      section.appendChild(el("div", { className: "ps-row" }, [
        el("span", { className: "ps-subtitle", text: "Import copy from library:" }),
        importSel,
        el("button", {
          className: "ps-btn ps-btn-sm",
          text: "Import Copy",
          attrs: { type: "button" },
          onClick: () => {
            if (!importSel.value)
              return;
            callbacks.send({
              type: "ps:regex:import_library",
              personaId: persona.id,
              sourceScriptId: importSel.value,
              activeChatId: chatId
            });
          }
        })
      ]));
    }
    if (data.regexRules.length === 0) {
      section.appendChild(el("div", {
        className: "ps-empty",
        text: "No regex rules attached to this persona yet."
      }));
      return section;
    }
    for (const rule of data.regexRules) {
      section.appendChild(el("div", { className: "ps-card", attrs: { "data-ps-regex-rule": rule.id } }, [
        el("div", { className: "ps-header" }, [
          el("strong", { text: `${rule.disabled ? "[OFF] " : ""}${rule.name}` }),
          el("div", { className: "ps-row" }, [
            el("button", {
              className: rule.disabled ? "ps-btn ps-btn-sm" : "ps-btn ps-btn-sm ps-btn-primary",
              text: rule.disabled ? "Enable" : "Disable",
              attrs: { type: "button" },
              onClick: () => {
                callbacks.send({
                  type: "ps:regex:toggle",
                  personaId: persona.id,
                  ruleId: rule.id,
                  disabled: !rule.disabled,
                  activeChatId: chatId
                });
              }
            }),
            el("button", {
              className: "ps-btn ps-btn-sm ps-btn-danger",
              text: "Delete",
              attrs: { type: "button" },
              onClick: () => {
                callbacks.send({
                  type: "ps:regex:delete",
                  personaId: persona.id,
                  ruleId: rule.id,
                  activeChatId: chatId
                });
              }
            })
          ])
        ]),
        el("span", {
          className: "ps-subtitle",
          text: `/${rule.findRegex}/${rule.flags} → "${rule.replaceString}" (${rule.target}, ${rule.placement.join("+")})`
        })
      ]));
    }
    return section;
  }
  function renderStyleTab(snapshot, persona, data) {
    clearPreviewSignature();
    const cfg = data.messageStyle;
    const section = el("div", { className: "ps-col", attrs: { "data-ps-tab-content": "style" } });
    section.appendChild(el("div", { className: snapshot.store.globalStyleKillSwitch ? "ps-banner-danger" : "ps-card" }, [
      el("div", { className: "ps-header" }, [
        el("span", {
          text: snapshot.store.globalStyleKillSwitch ? "Emergency Kill-Switch ACTIVE — All persona custom CSS & signatures are paused." : "Safety Kill-Switch: Disable all persona custom CSS/HTML instantly if a style breaks layout."
        }),
        el("button", {
          className: snapshot.store.globalStyleKillSwitch ? "ps-btn ps-btn-sm ps-btn-primary" : "ps-btn ps-btn-sm ps-btn-danger",
          text: snapshot.store.globalStyleKillSwitch ? "Resume Custom Styles" : "Emergency Disable All",
          attrs: { type: "button", "data-ps-killswitch-btn": "true" },
          onClick: () => {
            callbacks.send({
              type: "ps:style:set_killswitch",
              enabled: !snapshot.store.globalStyleKillSwitch
            });
          }
        })
      ])
    ]));
    const enabledCheckbox = el("input", {
      attrs: { type: "checkbox", "data-ps-style-enabled": "true" }
    });
    enabledCheckbox.checked = cfg.enabled;
    const importantCheckbox = el("input", {
      attrs: { type: "checkbox", "data-ps-style-important": "true" }
    });
    importantCheckbox.checked = cfg.forceImportant;
    const posSelect = el("select", { className: "ps-select", attrs: { "data-ps-sig-position": "true" } }, [
      el("option", { text: "Message Footer (Classic Forum Signature)", attrs: { value: "message_footer" } }),
      el("option", { text: "After Message Body", attrs: { value: "message_body_after" } }),
      el("option", { text: "Before Message Body (Header)", attrs: { value: "message_body_before" } })
    ]);
    posSelect.value = cfg.signaturePosition;
    const cssTextarea = el("textarea", {
      className: "ps-textarea",
      attrs: {
        "data-ps-style-css": "true",
        placeholder: `& { border: 1px solid #a78bfa; }
.message-body { font-style: italic; }`
      }
    });
    cssTextarea.value = cfg.css;
    const sigTextarea = el("textarea", {
      className: "ps-textarea",
      attrs: {
        "data-ps-style-sig": "true",
        placeholder: '<div class="sig"><em>— {{persona_name}} ({{persona_title}})</em></div>'
      }
    });
    sigTextarea.value = cfg.signatureHtml;
    const editorCard = el("div", { className: "ps-card" }, [
      el("div", { className: "ps-row" }, [
        el("label", { className: "ps-row" }, [enabledCheckbox, "Enable Custom User-Message Style"]),
        el("label", { className: "ps-row" }, [importantCheckbox, "Override Lumithemes (!important)"])
      ]),
      el("label", { text: "Custom CSS (automatically scoped ONLY to this persona's user messages):" }),
      cssTextarea,
      el("div", { className: "ps-row" }, [
        el("label", { text: "Forum Signature Position:" }),
        posSelect
      ]),
      el("label", {
        text: "HTML Signature (sanitized with DOMPurify; supports {{persona_name}}, {{persona_title}}, {{expression}}):"
      }),
      sigTextarea,
      el("div", { className: "ps-row" }, [
        el("button", {
          className: "ps-btn ps-btn-primary",
          text: "Save Style & Signature",
          attrs: { type: "button", "data-ps-save-style": "true" },
          onClick: () => {
            callbacks.send({
              type: "ps:style:update",
              personaId: persona.id,
              patch: {
                enabled: enabledCheckbox.checked,
                forceImportant: importantCheckbox.checked,
                css: cssTextarea.value,
                signatureHtml: sigTextarea.value,
                signaturePosition: posSelect.value
              }
            });
          }
        })
      ])
    ]);
    section.appendChild(editorCard);
    const scopedPreview = scopeCssToPersonaUserMessages(cfg.css, persona.id, {
      forceImportant: cfg.forceImportant
    });
    const previewSigContainer = el("div", { className: "ps-col" });
    if (cfg.signatureHtml.trim()) {
      const renderedSig = renderSignatureHtml(cfg.signatureHtml, {
        personaName: persona.name,
        personaTitle: persona.title,
        expression: data.expressions[0]?.label ?? "neutral"
      });
      if (renderedSig.trim()) {
        previewSignatureInjected = ctx.dom.inject(previewSigContainer, `<div class="ps-sig-slot">${renderedSig}</div>`, "beforeend");
      }
    }
    section.appendChild(el("div", { className: "ps-card" }, [
      el("strong", { text: "Live Preview (User Message Only)" }),
      el("div", {
        className: "ps-preview-bubble",
        attrs: {
          "data-message-id": "ps-preview",
          "data-part": "user",
          "data-persona-studio-persona": persona.id
        }
      }, [
        el("div", {
          className: "message-body",
          text: `Sample message sent as ${persona.name}.`
        }),
        previewSigContainer
      ]),
      scopedPreview.warnings.length > 0 ? el("div", {
        className: "ps-banner-warn",
        text: `CSS sanitizer notice: ${scopedPreview.warnings.join(" ")}`
      }) : null
    ]));
    return section;
  }
  function render(snapshot, statusNotice) {
    if (statusNotice !== undefined)
      lastNotice = statusNotice;
    clearPreviewSignature();
    const root = drawerHandle.root;
    root.innerHTML = "";
    const container = el("div", { className: "ps-root", attrs: { "data-ps-studio-root": "true" } });
    if (!snapshot) {
      container.appendChild(el("div", { className: "ps-empty", text: "Loading Persona Studio..." }));
      root.appendChild(container);
      return;
    }
    const persona = resolveSelectedPersona(snapshot);
    const personaSelect = el("select", {
      className: "ps-select",
      attrs: { "data-ps-persona-selector": "true" },
      onChange: (ev) => {
        selectedPersonaId = ev.target.value || null;
        render(callbacks.getSnapshot(), lastNotice);
      }
    }, snapshot.personas.map((p) => el("option", {
      text: `${p.name}${p.id === snapshot.activePersonaId ? " (Active)" : ""}`,
      attrs: { value: p.id }
    })));
    if (persona)
      personaSelect.value = persona.id;
    container.appendChild(el("div", { className: "ps-header" }, [
      el("h2", { className: "ps-title" }, [
        svgIcon(STUDIO_ICON_SVG),
        el("span", { text: "Persona Studio" })
      ]),
      snapshot.personas.length > 0 ? personaSelect : null
    ]));
    if (lastNotice) {
      container.appendChild(el("div", { className: "ps-badge", text: lastNotice }));
    }
    const personasPermBanner = buildPermissionBanner(snapshot, "personas", "Persona Studio");
    if (personasPermBanner) {
      container.appendChild(personasPermBanner);
    }
    if (!persona) {
      container.appendChild(el("div", {
        className: "ps-empty",
        text: "No personas found yet. Create a persona in Lumiverse's Personas tab first."
      }));
      root.appendChild(container);
      return;
    }
    const tabBar = el("div", { className: "ps-tabs" }, STUDIO_TABS.map((t) => el("button", {
      className: activeTab === t.id ? "ps-tab-btn ps-active" : "ps-tab-btn",
      attrs: {
        type: "button",
        title: t.label,
        "aria-label": t.label,
        "data-ps-tab": t.id
      },
      onClick: () => {
        activeTab = t.id;
        render(callbacks.getSnapshot(), lastNotice);
      }
    }, [svgIcon(t.iconSvg)])));
    container.appendChild(tabBar);
    const pData = snapshot.store.personas[persona.id] ?? createEmptyPersonaData();
    switch (activeTab) {
      case "gallery":
        container.appendChild(renderGalleryTab(snapshot, persona, pData));
        break;
      case "avatars":
        container.appendChild(renderAvatarsTab(snapshot, persona, pData));
        break;
      case "expressions":
        container.appendChild(renderExpressionsTab(snapshot, persona, pData));
        break;
      case "folders":
        container.appendChild(renderFoldersTab(snapshot, persona, pData));
        break;
      case "regexes":
        container.appendChild(renderRegexesTab(snapshot, persona, pData));
        break;
      case "style":
        container.appendChild(renderStyleTab(snapshot, persona, pData));
        break;
    }
    root.appendChild(container);
    for (const [eRoot, pId] of [...editorRoots]) {
      renderPersonaEditorIcons(eRoot, pId);
    }
  }
  function focusPersonaTab(personaId, tab) {
    selectedPersonaId = personaId;
    activeTab = tab;
    drawerHandle.activate();
    render(callbacks.getSnapshot(), lastNotice);
  }
  function destroy() {
    clearPreviewSignature();
    for (const dispose of disposers.splice(0)) {
      dispose();
    }
    editorRoots.clear();
    drawerHandle.destroy();
  }
  return {
    render,
    focusPersonaTab,
    destroy
  };
}

// src/frontend.ts
function setup(ctx) {
  let latestSnapshot = null;
  let lastNotice = null;
  const modelsByConnection = new Map;
  const disposers = [];
  const removeBaseStyle = ctx.dom.addStyle(PERSONA_STUDIO_CSS);
  disposers.push(removeBaseStyle);
  const send = (msg) => {
    ctx.sendToBackend(msg);
  };
  let studioPanel = null;
  const addonFoldersEnhancer = createAddonFoldersEnhancer(ctx, {
    getSnapshot: () => latestSnapshot,
    send,
    openStudio: (personaId, tab) => {
      studioPanel?.focusPersonaTab(personaId, tab);
    }
  });
  const chatIntegration = createChatIntegration(ctx, {
    getSnapshot: () => latestSnapshot,
    send,
    openStudio: (personaId, tab) => {
      studioPanel?.focusPersonaTab(personaId, tab);
    },
    onComposerMounted: (anchorOrRoot) => {
      addonFoldersEnhancer.attachComposerHost(anchorOrRoot);
    }
  });
  studioPanel = createStudioPanel(ctx, {
    getSnapshot: () => latestSnapshot,
    getModelsForConnection: (connectionId) => modelsByConnection.get(connectionId) ?? [],
    send,
    openGalleryModal: (personaId) => {
      chatIntegration.openGalleryAndAvatarModal(personaId);
    }
  });
  const applySnapshot = (snapshot, notice) => {
    latestSnapshot = snapshot;
    if (notice !== undefined) {
      lastNotice = notice;
    }
    chatIntegration.syncFromSnapshot(snapshot);
    studioPanel?.render(snapshot, lastNotice);
    addonFoldersEnhancer.syncFromSnapshot(snapshot);
  };
  disposers.push(ctx.onBackendMessage((raw) => {
    if (!isBackendMessage(raw))
      return;
    switch (raw.type) {
      case "ps:snapshot":
        applySnapshot(raw.snapshot, raw.notice);
        break;
      case "ps:models":
        modelsByConnection.set(raw.connectionId, raw.models);
        if (latestSnapshot) {
          studioPanel?.render(latestSnapshot, lastNotice);
        }
        break;
      case "ps:toast":
        lastNotice = raw.message;
        if (latestSnapshot) {
          studioPanel?.render(latestSnapshot, lastNotice);
        }
        break;
      case "ps:error":
        lastNotice = `Error (${raw.action}): ${raw.message}`;
        if (latestSnapshot) {
          studioPanel?.render(latestSnapshot, lastNotice);
        }
        break;
    }
  }));
  disposers.push(ctx.events.on("CHAT_SWITCHED", () => {
    send({
      type: "ps:refresh",
      activeChatId: ctx.getActiveChat()?.chatId ?? null
    });
  }));
  disposers.push(ctx.events.on("PERSONA_CHANGED", () => {
    send({
      type: "ps:refresh",
      activeChatId: ctx.getActiveChat()?.chatId ?? null
    });
  }));
  studioPanel.render(null);
  send({
    type: "ps:init",
    activeChatId: ctx.getActiveChat()?.chatId ?? null
  });
  return () => {
    for (const dispose of disposers.splice(0)) {
      dispose();
    }
    addonFoldersEnhancer.destroy();
    chatIntegration.destroy();
    studioPanel?.destroy();
    studioPanel = null;
    latestSnapshot = null;
    modelsByConnection.clear();
  };
}
export {
  setup
};
