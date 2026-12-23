// src/shared/types.ts
var EXTENSION_ID = "persona_studio";
var GLOBAL_ADDONS_BUCKET_ID = "__global__";
var UPLOAD_PART_CHARS = 768 * 1024;
var JSON_TRANSFER_PART_CHARS = 512 * 1024;
function isBackendMessage(raw) {
  if (typeof raw !== "object" || raw === null)
    return false;
  const t = raw.type;
  return t === "ps:snapshot" || t === "ps:models" || t === "ps:toast" || t === "ps:error" || t === "ps:upload:ack" || t === "ps:import:ack" || t === "ps:export:start" || t === "ps:export:part" || t === "ps:characters";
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
function pillGroup(label, key, options, initial, onChange) {
  const row = el("div", { className: "ps-row", attrs: { role: "group", "aria-label": label } });
  for (const [value, text] of options) {
    const button = el("button", {
      className: "ps-choice",
      text,
      attrs: { type: "button", [`data-ps-${key}`]: value, "aria-pressed": String(value === initial) },
      onClick: () => {
        if (button.getAttribute("aria-pressed") === "true")
          return;
        for (const sibling of row.children)
          sibling.setAttribute("aria-pressed", String(sibling === button));
        onChange(value);
      }
    });
    row.appendChild(button);
  }
  return el("div", { className: "ps-choice-field" }, [
    el("span", { className: "ps-choice-title", text: label }),
    row
  ]);
}
function togglePills(label, key, checked, change) {
  return pillGroup(label, key, [["off", "Off"], ["on", "On"]], checked ? "on" : "off", (v) => change(v === "on"));
}
function liveExpressionButton(chatId, personaId, label, active, send) {
  return el("button", {
    className: "ps-btn ps-btn-sm",
    text: active ? "Clear current" : "Use now",
    attrs: { type: "button", "data-ps-live-expr": label, "aria-pressed": String(active) },
    onClick: () => send({ type: "ps:expr:set_active", chatId, personaId, label: active ? null : label })
  });
}
function avatarInheritanceControl(snapshot, personaId, chatId, send) {
  if (!chatId)
    return null;
  const overrides = snapshot.store.chats[chatId]?.activeAltAvatarByPersona;
  const pinned = overrides && Object.hasOwn(overrides, personaId);
  const data = snapshot.store.personas[personaId];
  const label = data?.altAvatars.find((a) => a.id === data.defaultAltAvatarId)?.label ?? "Base Avatar";
  return el("div", { className: "ps-row" }, [
    el("span", {
      className: "ps-subtitle",
      text: pinned ? "This chat has its own avatar." : `Using persona default · ${label}`
    }),
    pinned && el("button", {
      className: "ps-btn ps-btn-sm",
      text: "Use persona default",
      attrs: { type: "button", title: `Follow persona default (${label})`, "data-ps-inherit-avatar": "true" },
      onClick: () => send({ type: "ps:avatar:set_chat_active", chatId, personaId, avatarId: "inherit" })
    })
  ]);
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
var BOX_STUDIO_ICON_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="3"/><rect x="6" y="8" width="12" height="8" rx="1.5" stroke-dasharray="2 2"/><path d="M17.5 2.5l.7 1.5 1.5.7-1.5.7-.7 1.5-.7-1.5-1.5-.7 1.5-.7.7-1.5z"/></svg>';
var EXPORT_ICON_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="M7.5 10.5L12 15l4.5-4.5"/><path d="M4 17.5v1.5a1.5 1.5 0 0 0 1.5 1.5h13a1.5 1.5 0 0 0 1.5-1.5v-1.5"/></svg>';
var IMPORT_ICON_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V4"/><path d="M7.5 8.5L12 4l4.5 4.5"/><path d="M4 17.5v1.5a1.5 1.5 0 0 0 1.5 1.5h13a1.5 1.5 0 0 0 1.5-1.5v-1.5"/></svg>';
var CHARACTER_CARD_ICON_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2.5"/><circle cx="12" cy="9.5" r="2.7"/><path d="M7.8 17c1-2.2 2.4-3.3 4.2-3.3s3.2 1.1 4.2 3.3"/></svg>';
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

.ps-choice-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.ps-choice-title {
  color: var(--lumiverse-text-dim, inherit);
  font-size: calc(10px * var(--lumiverse-font-scale, 1));
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: .08em;
}
.ps-choice {
  appearance: none;
  font: inherit;
  font-size: calc(12px * var(--lumiverse-font-scale, 1));
  color: var(--lumiverse-text, inherit);
  border: 1px solid var(--lumiverse-border, #8886);
  background: var(--lumiverse-fill-subtle, transparent);
  border-radius: 999px;
  padding: 4px 12px;
  line-height: 1.3;
  cursor: pointer;
}
.ps-choice:hover, .ps-choice[aria-pressed="true"] {
  color: var(--lumiverse-primary, #9183f6);
  border-color: currentColor;
  background: var(--lumiverse-primary-010, color-mix(in srgb, currentColor 10%, transparent));
}
.ps-choice[aria-pressed="true"] { font-weight: 600; }
.ps-choice:focus-visible, .ps-rx-token:focus-visible { outline: 2px solid var(--lumiverse-primary, #9183f6); outline-offset: 2px; }
.ps-setting-pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(165px, 100%), 1fr)); gap: 12px; }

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
  color: var(--lumiverse-danger, var(--lumiverse-error, var(--lumiverse-text, #ff9ba4)));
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

.ps-rx-editor { gap: 12px; padding: 14px; min-width: 0; }
.ps-rx-header strong { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ps-rx-badge {
  padding: 2px 7px;
  color: var(--lumiverse-info, #67a4dd);
  background: color-mix(in srgb, currentColor 10%, transparent);
  border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
  font-size: 11px;
  border-radius: 4px;
}
.ps-rx-badge[data-target="response"] { color: var(--lumiverse-success, #42ad97); }
.ps-rx-badge[data-target="prompt"] { color: var(--lumiverse-warning, #d99942); }
.ps-rx-field { min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.ps-rx-field :is(textarea, input:not([type="checkbox"]), select) { width: 100%; min-width: 0; box-sizing: border-box; }
.ps-rx-field textarea { font-family: var(--lumiverse-mono, monospace); min-height: 54px; resize: vertical; }
.ps-rx-label { color: var(--lumiverse-text-dim, inherit); font-size: calc(11px * var(--lumiverse-font-scale, 1)); font-weight: 500; }
.ps-rx-label span { margin-left: 6px; opacity: .75; font-size: .93em; font-weight: 400; }
.ps-rx-tokens { gap: 4px; }
.ps-rx-editor [data-ps-rx="choices"] { grid-template-columns: repeat(auto-fit, minmax(min(152px, 100%), 1fr)); }
.ps-rx-token {
  border: 1px solid var(--lumiverse-border, #8886);
  border-radius: 4px;
  background: var(--lumiverse-bg, transparent);
  color: var(--lumiverse-text-dim, inherit);
  padding: 3px 5px;
  font: calc(10px * var(--lumiverse-font-scale, 1)) var(--lumiverse-mono, monospace);
  cursor: pointer;
}
.ps-rx-tag { color: var(--lumiverse-info, var(--lumiverse-primary, #9988ff)); }
.ps-rx-tag:nth-child(5) { margin-left: 5px; }
.ps-rx-token:hover { border-color: currentColor; color: var(--lumiverse-primary, #9988ff); }
.ps-rx-flags { display: flex; flex-wrap: wrap; max-width: 185px; gap: 7px 4px; }
.ps-rx-flags > div { flex: 0 0 calc(25% - 3px); }
.ps-rx-checks { gap: 8px 10px; }
.ps-rx-more > summary { cursor: pointer; color: var(--lumiverse-primary, #9988ff); font-size: 12px; text-align: right; }
.ps-rx-more > div { margin-top: 10px; }
.ps-rx-editor [role="alert"] { color: var(--lumiverse-danger, #e56565); overflow-wrap: anywhere; }
.ps-rx-editor [role="alert"]:empty { display: none; }
.ps-rx-actions { justify-content: flex-end; }
.ps-rx-library { flex: 1 1 150px; min-width: 0; max-width: 100%; }
[data-ps-regex-rule] { overflow-wrap: anywhere; }

.ps-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 8px;
}

.ps-thumb-card {
  min-width: 0;
  overflow-wrap: anywhere;
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.04));
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.1));
  border-radius: 8px;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.ps-upload-status { font-size: 12px; overflow-wrap: anywhere; color: var(--lumiverse-text-dim, inherit); }
.ps-upload-status:empty, .ps-renaming > span:empty { display: none; }
.ps-image-title { display: flex; align-items: center; gap: 4px; min-width: 0; }
.ps-image-name {
  flex: 1;
  min-width: 0;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  line-height: 1.3;
  overflow: hidden;
  cursor: text;
}
.ps-rename-target { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; touch-action: manipulation; }
.ps-thumb-img.ps-rename-target { cursor: pointer; }
.ps-rename-button {
  display: inline-grid;
  place-items: center;
  border: 0;
  background: transparent;
  color: var(--lumiverse-text-dim, inherit);
  cursor: pointer;
  width: 27px;
  height: 27px;
  flex: none;
  border-radius: 6px;
}
.ps-rename-button:hover, .ps-rename-button:focus-visible {
  background: var(--lumiverse-primary-010, #8882);
  color: var(--lumiverse-primary, inherit);
}
.ps-renaming { flex-direction: column; align-items: stretch; }
.ps-renaming .ps-input { width: 100%; min-width: 0; font-size: 16px; }
.ps-renaming .ps-btn { flex: 1; padding-inline: 4px; min-height: 30px; }
.ps-thumb-card .ps-row { min-width: 0; }
.ps-thumb-card .ps-btn { max-width: 100%; }
[data-ps-lightbox-item] { overflow-wrap: anywhere; }
[data-ps-lightbox-item] .ps-input { min-width: 0; max-width: 100%; }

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

[data-part="user"] img[data-ps-avatar] { content: var(--ps-avatar-image) !important; }
[data-part="user"] img[data-ps-avatar="main"] {
  opacity: 1 !important;
  visibility: visible !important;
}
/* LazyImage places its absolute loading indicator immediately before the image. */
[data-part="user"] div[style*="position: absolute"]:has(+ img[data-ps-avatar="main"]) {
  display: none !important;
}

.ps-badge {
  max-width: 100%;
  box-sizing: border-box;
  overflow-wrap: anywhere;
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
.ps-portrait-root { position: relative; width: 100%; height: 100%; }
.ps-portrait-corner {
  position: absolute;
  z-index: 1;
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  background: transparent;
  touch-action: none;
  user-select: none;
  color: var(--lumiverse-text, #eceef5);
  opacity: 0.55;
}
.ps-portrait-corner::before {
  content: "";
  position: absolute;
  inset: 3px auto auto 3px;
  width: 7px;
  height: 7px;
  border: solid currentColor;
  border-width: 2px 0 0 2px;
  border-radius: 6px 0 0;
}
.ps-portrait-corner:hover, .ps-portrait-corner:focus-visible, .ps-portrait-corner:active { opacity: 1; }
.ps-portrait-corner[data-ps-corner="nw"] { top: 0; left: 0; cursor: nwse-resize; }
.ps-portrait-corner[data-ps-corner="ne"] { top: 0; right: 0; transform: rotate(90deg); cursor: nesw-resize; }
.ps-portrait-corner[data-ps-corner="se"] { bottom: 0; right: 0; transform: rotate(180deg); cursor: nwse-resize; }
.ps-portrait-corner[data-ps-corner="sw"] { bottom: 0; left: 0; transform: rotate(270deg); cursor: nesw-resize; }
.ps-portrait {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
  padding: 8px;
  width: 100%;
  height: 100%;
  font: 13px var(--lumiverse-font-sans, system-ui, sans-serif);
  border-radius: 10px;
  background: var(--lumiverse-surface, var(--lumiverse-bg, rgba(20, 22, 32, 0.92)));
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.14));
  color: var(--lumiverse-text, #eceef5);
  box-sizing: border-box;
}

.ps-portrait .ps-header { flex-wrap: nowrap; gap: 5px; }
.ps-portrait-name { flex: 1; min-width: 0; font-weight: 600; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.ps-portrait .ps-select { min-width: 0; width: 100%; text-overflow: ellipsis; }
.ps-portrait-img {
  width: 100%;
  height: 100%;
  min-height: 0;
  object-fit: contain;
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
  position: relative;
  display: flex;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.14));
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.04));
  overflow: hidden;
  box-sizing: border-box;
}

.ps-preview-inner {
  position: relative;
  z-index: 1;
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ps-preview-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.ps-preview-header-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.ps-preview-avatar {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  overflow: hidden;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(124, 110, 246, 0.2);
  color: #e4e0ff;
  font-weight: 700;
  font-size: 14px;
}

.ps-preview-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.ps-preview-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.ps-preview-name {
  font-size: 14px;
  font-weight: 700;
  line-height: 1.2;
}

.ps-preview-time {
  font-size: 10px;
  opacity: 0.72;
  font-family: ui-monospace, SFMono-Regular, monospace;
}

.ps-preview-dialogue {
  quotes: none;
}

/* Style Mode Switch & Summary Card */
.ps-mode-switch {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
  padding: 4px;
  border-radius: 9px;
  background: var(--lumiverse-bg, rgba(12, 14, 22, 0.55));
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.1));
}

.ps-mode-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 7px 10px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--lumiverse-text-muted, var(--lumiverse-text-dim, #aeb4c7));
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}

.ps-mode-btn:hover {
  color: var(--lumiverse-text, #f0f2f8);
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.05));
}

.ps-mode-btn.ps-active {
  background: var(--lumiverse-primary-010, rgba(124, 110, 246, 0.24));
  border-color: var(--lumiverse-primary, #7c6ef6);
  color: var(--lumiverse-text, #ffffff);
}

.ps-box-summary {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border-radius: 8px;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.12));
  background: var(--lumiverse-bg, rgba(12, 14, 22, 0.45));
}

.ps-swatch-pair {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.ps-swatch-dot {
  width: 14px;
  height: 14px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.28);
  display: inline-block;
  flex-shrink: 0;
}

/* Box Studio Modal */
.ps-box-modal {
  display: flex;
  flex-direction: column;
  gap: 10px;
  color: var(--lumiverse-text, #eceef5);
  font-family: var(--lumiverse-font-sans, system-ui, -apple-system, sans-serif);
  font-size: 12px;
}

.ps-box-preview-stage {
  padding: 12px;
  border-radius: 10px;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.12));
  background: rgba(8, 10, 18, 0.58);
}

.ps-box-subtabs {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 4px;
}

.ps-box-subtab {
  appearance: none;
  padding: 6px 8px;
  border-radius: 7px;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.1));
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.04));
  color: var(--lumiverse-text-dim, #aeb4c7);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  text-align: center;
}

.ps-box-subtab:hover {
  background: var(--lumiverse-fill, rgba(255, 255, 255, 0.09));
  color: var(--lumiverse-text, #ffffff);
}

.ps-box-subtab.ps-active {
  background: var(--lumiverse-primary-010, rgba(124, 110, 246, 0.24));
  border-color: var(--lumiverse-primary, #7c6ef6);
  color: #ffffff;
}

.ps-box-presets-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 7px;
}

.ps-box-preset-card {
  appearance: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px;
  border-radius: 8px;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.11));
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.04));
  color: var(--lumiverse-text, #eceef5);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background 0.14s ease, transform 0.12s ease;
}

.ps-box-preset-card:hover {
  background: var(--lumiverse-fill, rgba(255, 255, 255, 0.08));
}

.ps-box-preset-card.ps-active {
  border-color: var(--lumiverse-primary, #7c6ef6);
  background: var(--lumiverse-primary-010, rgba(124, 110, 246, 0.18));
}

.ps-box-form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(185px, 1fr));
  gap: 8px;
}

.ps-box-color-field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 7px;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.1));
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.03));
}

.ps-box-slider-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ps-box-slider-row input[type="range"] {
  flex: 1;
  min-width: 80px;
}

.ps-box-pill-group {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.ps-box-pill {
  appearance: none;
  padding: 4px 9px;
  border-radius: 999px;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.12));
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.04));
  color: var(--lumiverse-text-dim, #b7bdd0);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
}

.ps-box-pill.ps-active {
  background: var(--lumiverse-primary-010, rgba(124, 110, 246, 0.24));
  border-color: var(--lumiverse-primary, #7c6ef6);
  color: #ffffff;
}

.ps-box-icon-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(74px, 1fr));
  gap: 6px;
}

.ps-box-icon-btn {
  appearance: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 7px 4px;
  border-radius: 8px;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.1));
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.03));
  color: var(--lumiverse-text-dim, #c2c8da);
  font-size: 10px;
  cursor: pointer;
}

.ps-box-icon-btn:hover {
  background: var(--lumiverse-fill, rgba(255, 255, 255, 0.08));
}

.ps-box-icon-btn.ps-active {
  border-color: var(--lumiverse-primary, #7c6ef6);
  background: var(--lumiverse-primary-010, rgba(124, 110, 246, 0.24));
  color: #ffffff;
}

.ps-box-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding-top: 8px;
  border-top: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.1));
}

/* Export / Import buttons placed beside Duplicate & Delete in Lumiverse's native PersonaEditor */
.ps-editor-action-group {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.ps-editor-action-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--lumiverse-text-muted, var(--lumiverse-text-dim, #aeb4c7));
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}

.ps-editor-action-btn:hover {
  background: var(--lumiverse-fill, rgba(255, 255, 255, 0.08));
  color: var(--lumiverse-text, #f0f2f8);
}

.ps-editor-action-btn:focus-visible {
  outline: 2px solid var(--lumiverse-primary, #9183f6);
  outline-offset: 1px;
}

/* Export / Import modal layout */
.ps-port-modal {
  gap: 10px;
  min-width: min(460px, 84vw);
  color: var(--lumiverse-text, #e8e9f0);
  font-family: var(--lumiverse-font-sans, system-ui, -apple-system, sans-serif);
  font-size: 13px;
}

.ps-port-preview {
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.12));
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.04));
  border-radius: 9px;
  padding: 9px 11px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ps-char-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 260px;
  overflow-y: auto;
}

.ps-char-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.1));
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.03));
}

.ps-empty {
  color: var(--lumiverse-text-muted, var(--lumiverse-text-dim, #9aa0b4));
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
var BOX_CORNER_PRESETS = [
  { id: "sharp", label: "Sharp", uniform: true, radius: 4, tl: 4, tr: 4, br: 4, bl: 4 },
  { id: "soft", label: "Soft", uniform: true, radius: 14, tl: 14, tr: 14, br: 14, bl: 14 },
  { id: "plush", label: "Plush", uniform: true, radius: 26, tl: 26, tr: 26, br: 26, bl: 26 },
  { id: "speech_right", label: "Tail Right", uniform: false, radius: 18, tl: 20, tr: 20, br: 4, bl: 20 },
  { id: "speech_left", label: "Tail Left", uniform: false, radius: 18, tl: 20, tr: 20, br: 20, bl: 4 },
  { id: "leaf", label: "Petal", uniform: false, radius: 18, tl: 24, tr: 4, br: 24, bl: 4 }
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
function hexToRgba(hex, opacityPct) {
  const safe = sanitizeHexColor(hex, "#1b192b");
  const r = Number.parseInt(safe.slice(1, 3), 16);
  const g = Number.parseInt(safe.slice(3, 5), 16);
  const b = Number.parseInt(safe.slice(5, 7), 16);
  const alpha = Math.max(0, Math.min(1, opacityPct / 100));
  const roundedAlpha = Math.round(alpha * 100) / 100;
  return `rgba(${r}, ${g}, ${b}, ${roundedAlpha})`;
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
function renderBoxDecoIconSvg(iconId, color = "currentColor", size = 18) {
  const def = BOX_DECO_ICONS.find((i) => i.id === iconId);
  if (!def || !def.svgInner) {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="7"/><path d="M9 9l6 6"/></svg>`;
  }
  const safeColor = color === "currentColor" ? "currentColor" : sanitizeHexColor(color, "#a78bfa");
  const inner = def.svgInner.replace(/currentColor/g, safeColor);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}">${inner}</svg>`;
}
function buildBoxDecoIconDataUrl(iconId, color) {
  if (iconId === "none")
    return null;
  const def = BOX_DECO_ICONS.find((i) => i.id === iconId);
  if (!def || !def.svgInner)
    return null;
  const safeColor = sanitizeHexColor(color, "#a78bfa");
  const colored = def.svgInner.replace(/currentColor/g, safeColor);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">${colored}</svg>`;
  const encoded = encodeURIComponent(svg).replace(/[()']/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  return `url("data:image/svg+xml,${encoded}")`;
}
function compileBoxBuilderCss(rawConfig) {
  const c = sanitizeBoxBuilderConfig(rawConfig);
  const rules = [];
  const bgRgba1 = hexToRgba(c.bodyBgColor, c.bodyBgOpacity);
  const bgRgba2 = hexToRgba(c.bodyBgColor2, c.bodyBgOpacity);
  const bgDecl = c.bodyBgMode === "gradient" ? `background: linear-gradient(${c.bodyBgAngle}deg, ${bgRgba1} 0%, ${bgRgba2} 100%);` : `background: ${bgRgba1};`;
  const radiusCss = c.cornerUniform ? `${c.cornerRadius}px` : `${c.cornerTL}px ${c.cornerTR}px ${c.cornerBR}px ${c.cornerBL}px`;
  let shadowDecl = "box-shadow: none;";
  if (c.shadowIntensity === "soft") {
    shadowDecl = "box-shadow: 0 4px 16px rgba(0, 0, 0, 0.28);";
  } else if (c.shadowIntensity === "dramatic") {
    shadowDecl = `box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55), 0 0 18px ${hexToRgba(c.frameColor, 28)};`;
  } else if (c.shadowIntensity === "neon") {
    shadowDecl = `box-shadow: 0 0 14px ${hexToRgba(c.frameColor, 72)}, 0 0 28px ${hexToRgba(c.frameAccentColor, 38)};`;
  }
  let borderDecl = "border: none;";
  let outlineDecl = "";
  let innerAfterRule = "";
  if (c.frameStyle === "solid") {
    borderDecl = `border: ${c.borderWidth}px solid ${c.frameColor};`;
  } else if (c.frameStyle === "double_ornate") {
    borderDecl = `border: ${c.borderWidth}px solid ${c.frameColor};`;
    const insetPx = c.borderWidth + 4;
    innerAfterRule = `&::after { content: ""; display: block; position: absolute; top: ${insetPx}px; right: ${insetPx}px; bottom: ${insetPx}px; left: ${insetPx}px; width: auto; height: auto; border: 1px solid ${hexToRgba(c.frameAccentColor, 82)}; border-radius: inherit; background: transparent; box-shadow: none; pointer-events: none; z-index: 2; }`;
  } else if (c.frameStyle === "dashed_stitch") {
    borderDecl = `border: ${c.borderWidth}px dashed ${c.frameColor};`;
    innerAfterRule = `&::after { content: ""; display: block; position: absolute; top: 5px; right: 5px; bottom: 5px; left: 5px; width: auto; height: auto; border: 1px dotted ${hexToRgba(c.frameAccentColor, 76)}; border-radius: inherit; background: transparent; box-shadow: none; pointer-events: none; z-index: 2; }`;
  } else if (c.frameStyle === "neon_glow") {
    borderDecl = `border: ${c.borderWidth}px solid ${c.frameColor};`;
    shadowDecl = `box-shadow: 0 0 12px ${hexToRgba(c.frameColor, 80)}, inset 0 0 12px ${hexToRgba(c.frameAccentColor, 36)};`;
  } else if (c.frameStyle === "retro_bevel") {
    const bw = Math.max(2, c.borderWidth);
    borderDecl = `border: ${bw}px solid ${c.frameColor};`;
    shadowDecl = `box-shadow: 4px 4px 0 ${c.frameAccentColor};`;
  } else if (c.frameStyle === "ribbon_accent") {
    borderDecl = `border: 1px solid ${hexToRgba(c.frameColor, 48)};`;
    const baseShadow = c.shadowIntensity === "none" ? "" : `, ${shadowDecl.slice("box-shadow: ".length, -1)}`;
    shadowDecl = `box-shadow: inset 4px 0 0 ${c.frameColor}${baseShadow};`;
  } else if (c.frameStyle === "lace_scallop") {
    borderDecl = `border: ${c.borderWidth}px dotted ${c.frameColor};`;
    outlineDecl = `outline: 2px solid ${hexToRgba(c.frameAccentColor, 58)}; outline-offset: -4px;`;
  }
  rules.push(`& { position: relative; ${bgDecl} ${borderDecl} ${outlineDecl} border-radius: ${radiusCss}; ${shadowDecl} color: ${c.textColor}; --lumiverse-text: ${c.textColor}; --lumiverse-prose-dialogue: ${c.dialogueColor}; --lumiverse-prose-italic: ${c.italicColor}; --lumiverse-prose-bold: ${c.textColor}; --lcs-bubble-bg: ${bgRgba1}; --lcs-glass-bg: ${bgRgba1}; }`);
  if (innerAfterRule) {
    rules.push(innerAfterRule);
  } else {
    rules.push("&::after { content: none; display: none; }");
  }
  if (c.paddingSize === "compact") {
    rules.push('[class*="bubble_"], .ps-preview-inner { position: relative; z-index: 1; padding: 6px 10px; }');
  } else if (c.paddingSize === "cozy") {
    rules.push('[class*="bubble_"], .ps-preview-inner { position: relative; z-index: 1; padding: 18px 22px; }');
  } else {
    rules.push('[class*="bubble_"], .ps-preview-inner { position: relative; z-index: 1; }');
  }
  rules.push(`[class*="content_"], [class*="prose_"], .message-body { color: ${c.textColor}; }`);
  const dialogueExtra = c.dialogueStyle === "bold" ? " font-weight: 700;" : c.dialogueStyle === "glow" ? ` text-shadow: 0 0 8px ${hexToRgba(c.dialogueColor, 68)};` : c.dialogueStyle === "pill_tint" ? ` background: ${hexToRgba(c.dialogueColor, 16)}; padding: 1px 6px; border-radius: 6px;` : "";
  rules.push(`[class*="proseDialogue"], q, .ps-preview-dialogue { color: ${c.dialogueColor};${dialogueExtra} }`);
  rules.push(`[class*="proseItalic"], em, .ps-preview-italic { color: ${c.italicColor}; }`);
  rules.push(`[class*="nameUser"], [class*="name_"], .ps-preview-name { color: ${c.nameColor}; }`);
  if (c.hideAvatarBg) {
    rules.push('[class*="avatarBg"] { display: none; }');
  }
  const iconUrl = buildBoxDecoIconDataUrl(c.decoIcon, c.decoColor);
  if (iconUrl) {
    const iconOpacity = Math.round(c.decoOpacity / 100 * 100) / 100;
    let bgImgs = iconUrl;
    let bgPos = "calc(100% - 10px) 10px";
    let iconSizePx = `${c.decoSize}px`;
    let zIndex = 3;
    if (c.decoPlacement === "top_left") {
      bgPos = "10px 10px";
    } else if (c.decoPlacement === "bottom_right") {
      bgPos = "calc(100% - 10px) calc(100% - 10px)";
    } else if (c.decoPlacement === "bottom_left") {
      bgPos = "10px calc(100% - 10px)";
    } else if (c.decoPlacement === "top_corners") {
      bgImgs = `${iconUrl}, ${iconUrl}`;
      bgPos = "10px 10px, calc(100% - 10px) 10px";
    } else if (c.decoPlacement === "all_corners") {
      bgImgs = `${iconUrl}, ${iconUrl}, ${iconUrl}, ${iconUrl}`;
      bgPos = "10px 10px, calc(100% - 10px) 10px, 10px calc(100% - 10px), calc(100% - 10px) calc(100% - 10px)";
    } else if (c.decoPlacement === "watermark") {
      bgPos = "center center";
      iconSizePx = `${Math.round(c.decoSize * 2.4)}px`;
      zIndex = 0;
    }
    rules.push(`&::before { content: ""; display: block; position: absolute; top: 0; right: 0; bottom: 0; left: 0; width: auto; height: auto; border: none; border-radius: inherit; box-shadow: none; pointer-events: none; z-index: ${zIndex}; opacity: ${iconOpacity}; background-image: ${bgImgs}; background-position: ${bgPos}; background-repeat: no-repeat; background-size: ${iconSizePx}; }`);
  } else {
    rules.push("&::before { content: none; display: none; }");
  }
  if (c.avatarPosition === "right") {
    rules.push("& { flex-direction: row-reverse; }", '[class*="header_"], .ps-preview-header { flex-direction: row-reverse; }', '[class*="headerLeft"], .ps-preview-header-left { flex-direction: row-reverse; }', '[class*="metaWrap"], .ps-preview-meta { align-items: flex-end; text-align: right; }');
  } else if (c.avatarPosition === "left") {
    rules.push("& { flex-direction: row; }", '[class*="header_"], .ps-preview-header { flex-direction: row; }', '[class*="headerLeft"], .ps-preview-header-left { flex-direction: row; }', '[class*="metaWrap"], .ps-preview-meta { align-items: flex-start; text-align: left; }');
  } else if (c.avatarPosition === "top_center") {
    rules.push("& { flex-direction: column; align-items: center; }", '[class*="header_"], .ps-preview-header { flex-direction: column; align-items: center; justify-content: center; }', '[class*="headerLeft"], .ps-preview-header-left { flex-direction: column; align-items: center; max-width: 100%; }', '[class*="metaWrap"], .ps-preview-meta { align-items: center; text-align: center; }');
  } else if (c.avatarPosition === "hidden") {
    rules.push('[class*="avatar_"]:not([class*="avatarBg"]), [class*="avatarBg"], .ps-preview-avatar { display: none; }');
  }
  if (c.avatarPosition !== "hidden") {
    const avatarDecl = [];
    if (c.avatarShape === "circle")
      avatarDecl.push("border-radius: 999px;");
    else if (c.avatarShape === "rounded")
      avatarDecl.push("border-radius: 12px;");
    else if (c.avatarShape === "square")
      avatarDecl.push("border-radius: 2px;");
    else if (c.avatarShape === "arch")
      avatarDecl.push("border-radius: 999px 999px 8px 8px;");
    if (c.avatarRing === "frame_match") {
      avatarDecl.push(`border: 2px solid ${c.frameColor}; box-shadow: 0 0 10px ${hexToRgba(c.frameColor, 48)};`);
    } else if (c.avatarRing === "double_ring") {
      avatarDecl.push(`border: 2px solid ${c.frameColor}; outline: 2px solid ${c.frameAccentColor}; outline-offset: 2px;`);
    }
    if (avatarDecl.length > 0) {
      rules.push(`[class*="avatar_"]:not([class*="avatarBg"]), .ps-preview-avatar { ${avatarDecl.join(" ")} }`);
    }
  }
  return rules.join(`
`);
}
function resolveEffectivePersonaRawCss(styleCfg) {
  return styleCfg.styleMode === "box_studio" ? compileBoxBuilderCss(styleCfg.boxBuilder) : styleCfg.css;
}

// src/shared/expression-matcher.ts
function normalizeExpressionLabel(raw) {
  return raw.trim().toLowerCase().replace(/[\s-]+/g, "_").replace(/[^a-z0-9_]/g, "").replace(/_+/g, "_").replace(/^_+|_+$/g, "");
}

// src/frontend/rename-image.ts
var PENCIL = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m15 5 4 4M3 21l5-1L21 7a2.8 2.8 0 0 0-4-4L4 16z"/></svg>';
function editableThumbnail(item, personaId, actions, { preview, alternate = false } = {}) {
  const expression = !alternate && "label" in item;
  const name = "title" in item ? item.title : ("displayName" in item ? item.displayName : null) ?? item.label;
  const hint = "Double-click or press and hold to rename";
  const image = el("img", {
    className: "ps-thumb-img ps-rename-target",
    attrs: { src: imageUrlFromId(item.imageId), alt: name, title: hint, draggable: "false" }
  });
  const text = el("strong", { className: "ps-image-name ps-rename-target", text: name, attrs: { title: name } });
  const pencil = el("button", {
    className: "ps-rename-button",
    attrs: { type: "button", title: hint, "aria-label": "Rename " + name, "data-ps-rename": item.id },
    onClick: () => begin()
  }, [svgIcon(PENCIL)]);
  const row = el("div", { className: "ps-image-title" }, [text, pencil]);
  let press;
  let previewTimer;
  let editing = false;
  function cancelPress() {
    clearTimeout(press);
    press = undefined;
  }
  function begin() {
    cancelPress();
    clearTimeout(previewTimer);
    if (editing || !row.isConnected)
      return;
    editing = true;
    const doc = row.ownerDocument;
    const input = doc.createElement("input");
    input.type = "text";
    input.className = "ps-input";
    input.value = name;
    input.setAttribute("aria-label", alternate ? "Alternate avatar name" : expression ? "Expression name" : "Gallery title");
    input.setAttribute("data-ps-rename-input", item.id);
    const message = doc.createElement("span");
    message.className = "ps-subtitle";
    message.setAttribute("aria-live", "polite");
    const controls = doc.createElement("div");
    controls.className = "ps-row";
    const button = (label, action) => {
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      btn.className = "ps-btn ps-btn-sm" + (label === "Save" ? " ps-btn-primary" : "");
      btn.addEventListener("click", action);
      controls.appendChild(btn);
    };
    const cancel = () => {
      editing = false;
      row.classList.remove("ps-renaming");
      row.replaceChildren(text, pencil);
      pencil.focus();
    };
    function save() {
      const value = input.value.trim();
      if (value === name)
        return cancel();
      if (!value) {
        message.textContent = "Enter a name.";
        return;
      }
      if (alternate) {
        actions.send({ type: "ps:avatar:rename", personaId, avatarId: item.id, label: value });
      } else if (expression) {
        const label = normalizeExpressionLabel(value);
        const others = actions.getSnapshot()?.store.personas[personaId]?.expressions ?? [];
        if (!label || others.some((e) => e.id !== item.id && e.label.toLowerCase() === label)) {
          message.textContent = label ? "This label is already in use." : "Include a letter or number.";
          return;
        }
        actions.send({ type: "ps:expr:rename", personaId, expressionId: item.id, label: value });
      } else {
        actions.send({ type: "ps:gallery:update_item", personaId, itemId: item.id, patch: { title: value } });
      }
    }
    input.addEventListener("input", () => {
      const key = expression && normalizeExpressionLabel(input.value);
      message.textContent = key && key !== input.value.trim() ? "Label: " + key : "";
    });
    input.addEventListener("keydown", (event) => {
      if (event.isComposing || event.key !== "Enter" && event.key !== "Escape")
        return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Enter")
        save();
      else
        cancel();
    });
    button("Save", save);
    button("Cancel", cancel);
    row.classList.add("ps-renaming");
    row.replaceChildren(input, message, controls);
    input.focus();
    input.select();
  }
  for (const target of [text, image]) {
    target.addEventListener("dblclick", (event) => {
      event.preventDefault();
      begin();
    });
    let startX = 0;
    let startY = 0;
    target.addEventListener("pointerdown", (event) => {
      cancelPress();
      if (event.pointerType === "mouse" || event.isPrimary === false || event.button !== 0)
        return;
      startX = event.clientX;
      startY = event.clientY;
      press = setTimeout(begin, 500);
    });
    target.addEventListener("pointermove", (event) => {
      if (press && Math.hypot(event.clientX - startX, event.clientY - startY) > 10)
        cancelPress();
    });
    for (const type of ["pointerup", "pointercancel", "pointerleave"])
      target.addEventListener(type, cancelPress);
    target.addEventListener("contextmenu", (event) => {
      if (press || editing)
        event.preventDefault();
    });
  }
  if (preview) {
    image.addEventListener("click", () => {
      clearTimeout(previewTimer);
      if (!editing)
        previewTimer = setTimeout(() => {
          if (image.isConnected && !editing)
            preview();
        }, 300);
    });
  }
  return [image, row];
}

// src/frontend/portrait-resize.ts
var INSET = 12;
function viewport(ctx) {
  return ctx.ui.geometry?.layoutViewportSize?.() ?? { width: window.innerWidth, height: window.innerHeight };
}
function fit(size, bounds) {
  return {
    width: Math.max(1, Math.min(Math.floor(bounds.width), Math.max(156, Math.round(size.width)))),
    height: Math.max(1, Math.min(Math.floor(bounds.height), Math.max(180, Math.round(size.height))))
  };
}
function initialPortraitSize(ctx, size) {
  const view = viewport(ctx);
  return fit(size, { width: view.width - 2 * INSET, height: view.height - 2 * INSET });
}
function addPortraitCorners(ctx, widget, initial, save) {
  const { root } = widget;
  let size = initial;
  let drag = null;
  function measure() {
    const rect = ctx.ui.geometry?.layoutElementRect?.(root);
    if (rect?.width && rect.height) {
      return { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
    }
    return { ...widget.getPosition(), width: root.offsetWidth || size.width, height: root.offsetHeight || size.height };
  }
  function apply(rect) {
    size = { width: rect.width, height: rect.height };
    widget.setSize(rect.width, rect.height);
    widget.moveTo(rect.x, rect.y);
  }
  for (const corner of ["nw", "ne", "sw", "se"]) {
    let resize = function(start, dx, dy) {
      const view = viewport(ctx);
      const right = start.x + start.width;
      const bottom = start.y + start.height;
      const next = fit({
        width: start.width + (west ? -dx : dx),
        height: start.height + (north ? -dy : dy)
      }, {
        width: (west ? right : view.width - start.x) - INSET,
        height: (north ? bottom : view.height - start.y) - INSET
      });
      apply({ ...next, x: west ? right - next.width : start.x, y: north ? bottom - next.height : start.y });
    }, finish = function(event) {
      if (!drag || drag.corner !== corner || drag.pointer !== event.pointerId)
        return;
      const { start } = drag;
      drag = null;
      if (event.type !== "pointerup")
        apply(start);
      else if (start.width !== size.width || start.height !== size.height)
        save(size, widget.getPosition());
    };
    const west = corner.endsWith("w");
    const north = corner.startsWith("n");
    const label = `Resize portrait from ${north ? "top" : "bottom"} ${west ? "left" : "right"}`;
    const handle = el("button", {
      className: "ps-portrait-corner",
      attrs: {
        type: "button",
        "data-ps-corner": corner,
        "aria-label": label,
        title: label + " (drag or use arrow keys)"
      }
    });
    handle.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (drag || event.button !== 0 || event.isPrimary === false || widget.isFullscreen())
        return;
      handle.setPointerCapture?.(event.pointerId);
      drag = { pointer: event.pointerId, corner, x: event.clientX, y: event.clientY, start: measure() };
    });
    handle.addEventListener("pointermove", (event) => {
      if (!drag || drag.corner !== corner || drag.pointer !== event.pointerId)
        return;
      const scale = ctx.ui.geometry?.getUiScale?.() || 1;
      resize(drag.start, (event.clientX - drag.x) / scale, (event.clientY - drag.y) / scale);
    });
    handle.addEventListener("pointerup", finish);
    handle.addEventListener("pointercancel", finish);
    handle.addEventListener("lostpointercapture", finish);
    handle.addEventListener("keydown", (event) => {
      if (drag || widget.isFullscreen())
        return;
      const dx = event.key === "ArrowRight" ? 8 : event.key === "ArrowLeft" ? -8 : 0;
      const dy = event.key === "ArrowDown" ? 8 : event.key === "ArrowUp" ? -8 : 0;
      if (!dx && !dy)
        return;
      event.preventDefault();
      event.stopPropagation();
      resize(measure(), dx, dy);
      save(size, widget.getPosition());
    });
    root.appendChild(handle);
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
function buildPersonaUserMessageScopeSelector(personaId, messageId) {
  const safeId = escapeCssAttrValue(personaId);
  if (messageId) {
    return `[data-message-id="${escapeCssAttrValue(messageId)}"][data-part="user"][data-persona-studio-persona="${safeId}"]`;
  }
  return `[data-message-id][data-part="user"][data-persona-studio-persona="${safeId}"]`;
}
function scopeCssToPersonaUserMessages(rawCss, personaId, options) {
  const sanitized = sanitizeUserCss(rawCss);
  if (!sanitized.css) {
    return { css: "", warnings: sanitized.warnings };
  }
  const scopePrefix = buildPersonaUserMessageScopeSelector(personaId, options?.messageId);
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
  let portraitOwner = null;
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
    portraitOwner = null;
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
        const effectiveRawCss = resolveEffectivePersonaRawCss(styleCfg);
        if (!styleCfg.enabled || !effectiveRawCss.trim())
          continue;
        const scoped = scopeCssToPersonaUserMessages(effectiveRawCss, personaId, {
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
    const avatar = bubble.querySelector('[class*="avatar" i] img, img[class*="avatar" i]');
    const original = avatar?.getAttribute("src") ?? "";
    const personaId = snapshot ? stamp?.personaId ?? bubble.getAttribute("data-persona-id") ?? extractPersonaIdFromAvatarUrl(original) ?? snapshot.activePersonaId : null;
    const persona = findPersonaSummary(snapshot, personaId);
    const pData = personaId && snapshot ? snapshot.store.personas[personaId] : undefined;
    let avatarImageId = null;
    const displayMode = pData?.expressionConfig.displayMode ?? "both";
    const live = displayMode !== "portrait_only" && pData?.expressionConfig.useAsAvatar;
    const current = snapshot && personaId ? resolveEffectiveExpression(snapshot.store, personaId, chatId) : null;
    const sprite = live ? current?.imageId : stamp?.expressionImageId;
    if (displayMode !== "portrait_only" && sprite) {
      avatarImageId = sprite;
    } else if (stamp?.altAvatarImageId) {
      avatarImageId = stamp.altAvatarImageId;
    } else if (snapshot && personaId) {
      const activeAlt = resolveEffectiveAltAvatar(snapshot.store, personaId, chatId);
      if (activeAlt)
        avatarImageId = activeAlt.imageId;
    }
    const expressionLabel = live ? current?.label ?? null : stamp?.expressionLabel ?? current?.label ?? null;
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
    const badgeName = showBadge ? pData?.expressions.find((e) => e.label === info.expressionLabel)?.displayName ?? info.expressionLabel : "";
    const nextSig = `${info.personaId ?? ""}|${targetSrc ?? ""}|${showBadge ? info.expressionLabel : ""}|${badgeName}`;
    if (info.personaId) {
      if (bubble.getAttribute("data-persona-studio-persona") !== info.personaId) {
        bubble.setAttribute("data-persona-studio-persona", info.personaId);
      }
    } else if (bubble.hasAttribute("data-persona-studio-persona")) {
      bubble.removeAttribute("data-persona-studio-persona");
    }
    const replacement = targetSrc ? `url("${targetSrc}")` : "";
    for (const img of Array.from(bubble.querySelectorAll("img"))) {
      if (img.closest("[data-spindle-ext]") || img.closest(".message-body") || img.closest(".ps-sig-slot") || img.closest('[class*="markdown" i]') || img.closest('[class*="messageText" i]') || img.closest('[class*="messageBody" i]')) {
        continue;
      }
      const avatar = img.closest('[class*="avatar" i]');
      const kind = avatar && /avatarBg/i.test(avatar.className) ? "background" : "main";
      if (replacement && (avatar || /\/api\/v1\/personas\//i.test(img.getAttribute("src") ?? ""))) {
        if (img.style.getPropertyValue("--ps-avatar-image") !== replacement) {
          img.style.setProperty("--ps-avatar-image", replacement);
        }
        if (img.dataset.psAvatar !== kind)
          img.dataset.psAvatar = kind;
      } else if (img.hasAttribute("data-ps-avatar")) {
        img.removeAttribute("data-ps-avatar");
        img.style.removeProperty("--ps-avatar-image");
      }
    }
    if (headerSignatures.get(root) === nextSig)
      return;
    headerSignatures.set(root, nextSig);
    if (showBadge && info.expressionLabel && badgeName) {
      const existingBadge = root.querySelector("[data-ps-msg-expression]");
      if (existingBadge) {
        existingBadge.textContent = badgeName;
        existingBadge.setAttribute("data-ps-msg-expression", info.expressionLabel);
      } else {
        root.innerHTML = "";
        root.appendChild(el("span", {
          className: "ps-badge",
          text: badgeName,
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
    const nextSig = `${queuedLabel ?? ""}|${displayExpr?.imageId ?? ""}|${displayExpr?.displayName ?? displayExpr?.label ?? ""}`;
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
    const tooltip = queuedLabel ? `Next expression: ${queuedExpr?.displayName ?? queuedLabel}` : activeExpr ? `Persona expression: ${activeExpr.displayName ?? activeExpr.label}` : "Persona expression & avatar";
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
        attrs: { src: imageUrlFromId(displayExpr.imageId), alt: displayExpr.displayName ?? displayExpr.label }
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
    if (portraitOwner !== personaId)
      destroyFloatPortrait();
    if (!floatPortrait) {
      try {
        const size = initialPortraitSize(ctx, pData.expressionConfig.portraitSize);
        floatPortrait = ctx.ui.createFloatWidget({
          ...size,
          chromeless: true,
          initialPosition: pData.expressionConfig.portraitPosition,
          touchScrollMode: "guarded"
        });
        portraitOwner = personaId;
        floatPortrait.root.classList.add("ps-portrait-root");
        addPortraitCorners(ctx, floatPortrait, size, (portraitSize, portraitPosition) => {
          callbacks.send({ type: "ps:expr:update_config", personaId, patch: { portraitSize, portraitPosition } });
        });
        floatPortraitDragUnsub = floatPortrait.onDragEnd((pos) => {
          callbacks.send({
            type: "ps:expr:update_config",
            personaId,
            patch: { portraitPosition: { x: Math.round(pos.x), y: Math.round(pos.y) } }
          });
        });
      } catch {
        destroyFloatPortrait();
        return;
      }
    }
    const current = resolveEffectiveExpression(snapshot.store, personaId, chatId);
    const activeExpr = current ?? pData.expressions[0];
    const persona = findPersonaSummary(snapshot, personaId);
    const root = floatPortrait.root;
    const picker = el("select", {
      className: "ps-select",
      attrs: { "aria-label": "Current expression", "data-ps-portrait-picker": "true" },
      onChange: () => {
        if (chatId)
          callbacks.send({ type: "ps:expr:set_active", chatId, personaId, label: picker.value });
      }
    }, pData.expressions.map((expr) => el("option", { text: expr.displayName ?? expr.label, attrs: { value: expr.label } })));
    if (!current) {
      picker.prepend(el("option", { text: "Choose expression", attrs: { value: "", disabled: "" } }));
    }
    picker.value = current?.label ?? "";
    picker.disabled = !chatId;
    picker.title = activeExpr.displayName ?? activeExpr.label;
    const container = el("div", { className: "ps-portrait", attrs: { "data-ps-portrait": personaId } }, [
      el("div", { className: "ps-header" }, [
        el("span", { className: "ps-portrait-name", text: persona?.name ?? "Persona" }),
        el("span", { className: "ps-subtitle", text: pData.expressionConfig.mode }),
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
          alt: activeExpr.displayName ?? activeExpr.label,
          draggable: "false",
          "data-ps-portrait-label": activeExpr.label
        }
      }),
      picker
    ]);
    const previous = root.querySelector(".ps-portrait");
    if (previous)
      previous.replaceWith(container);
    else
      root.prepend(container);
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
    const inheritance = snapshot && avatarInheritanceControl(snapshot, personaId, chatId, callbacks.send);
    if (inheritance)
      altSection.appendChild(inheritance);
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
        ...editableThumbnail(alt, personaId, callbacks, { alternate: true }),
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
          onClick: () => callbacks.uploads.pick("gallery", personaId)
        }, [svgIcon(UPLOAD_ICON_SVG), el("span", { text: "Add" })]) : null
      ])
    ]);
    gallerySection.appendChild(callbacks.uploads.status("gallery", personaId));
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
          ...editableThumbnail(item, personaId, callbacks, {
            preview: () => {
              selectedGalleryId = item.id;
              renderLightbox();
            }
          }),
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
          text: queuedLabel ? `Next message: ${pData?.expressions.find((e) => e.label === queuedLabel)?.displayName ?? queuedLabel}` : `Mode: ${pData?.expressionConfig.mode ?? "manual"}`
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
        text: pData.expressionConfig.portraitVisible && pData.expressionConfig.displayMode !== "avatar_only" ? "Hide Portrait" : "Show Portrait",
        attrs: { type: "button", "data-ps-toggle-portrait": "true" },
        onClick: () => {
          callbacks.send({
            type: "ps:expr:update_config",
            personaId,
            patch: pData.expressionConfig.displayMode === "avatar_only" ? { portraitVisible: true, displayMode: "both" } : { portraitVisible: !pData.expressionConfig.portraitVisible }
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
          ...editableThumbnail(expr, personaId, callbacks),
          chatId && pData?.expressionConfig.useAsAvatar && pData.expressionConfig.displayMode !== "portrait_only" ? liveExpressionButton(chatId, personaId, expr.label, snapshot?.store.chats[chatId]?.activeExpressionByPersona[personaId] === expr.label, callbacks.send) : null,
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
        applyUserMessageHeader(root, null);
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

// src/shared/persona-portability.ts
var PERSONA_PORTABLE_FORMAT = "persona_studio_persona";
var PERSONA_PORTABLE_VERSION = 1;
var LUMIVERSE_PERSONAS_EXPORT_TYPE = "lumiverse_personas";
var LUMIVERSE_PERSONAS_EXPORT_VERSION = 1;
var IMAGE_DATA_URL_RE = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/;
function isSafeImageDataUrl(value) {
  return typeof value === "string" && IMAGE_DATA_URL_RE.test(value);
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

// src/frontend/portability-modals.ts
function triggerJsonDownload(filename, mimeType, jsonText) {
  try {
    if (typeof Blob === "undefined" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
      return false;
    }
    const blob = new Blob([jsonText], { type: mimeType || "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {}
    }, 1000);
    return true;
  } catch {
    return false;
  }
}
function formatByteSize(bytes) {
  if (bytes < 1024)
    return `${bytes} B`;
  if (bytes < 1024 * 1024)
    return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
function createPortabilityController(ctx, opts) {
  let stopped = false;
  let sequence = 0;
  let activeModal = null;
  let activeModalKind = null;
  const pendingExports = new Map;
  let lastExportResult = null;
  let exportStatusText = "";
  let exportStatusError = false;
  let exportBusy = false;
  let exportRerender = null;
  let pendingImportAck = null;
  let importStatusText = "";
  let importStatusError = false;
  let importBusy = false;
  let importRerender = null;
  let cachedCharacters = null;
  let charactersLoading = false;
  let charactersError = "";
  function closeActiveModal() {
    const prev = activeModal;
    activeModal = null;
    activeModalKind = null;
    exportRerender = null;
    importRerender = null;
    try {
      prev?.dismiss();
    } catch {}
  }
  function sendImportPart(msg) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingImportAck = null;
        reject(new Error("No response from Lumiverse while importing persona file."));
      }, 60000);
      pendingImportAck = {
        id: msg.transferId,
        index: msg.index,
        finish: (ack) => {
          clearTimeout(timer);
          pendingImportAck = null;
          resolve(ack);
        }
      };
      try {
        opts.send(msg);
      } catch (err) {
        clearTimeout(timer);
        pendingImportAck = null;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }
  function buildPermBanner(required, label) {
    const snap = opts.getSnapshot();
    if (!snap || snap.grantedPermissions.includes(required))
      return null;
    return el("div", { className: "ps-banner-warn" }, [
      el("span", { text: `${label} needs the "${required}" permission. ` }),
      el("button", {
        className: "ps-btn ps-btn-sm ps-btn-primary",
        text: `Request "${required}"`,
        attrs: { type: "button" },
        onClick: async () => {
          await ctx.permissions.request([required]);
          opts.send({ type: "ps:refresh", activeChatId: ctx.getActiveChat()?.chatId ?? null });
        }
      })
    ]);
  }
  function openExportModal(persona) {
    closeActiveModal();
    let format = "card_v2";
    let includeAddonsInDescription = "all";
    let includeStudioData = true;
    let includeImages = true;
    let includeGalleryImages = false;
    exportStatusText = "";
    exportStatusError = false;
    exportBusy = false;
    lastExportResult = null;
    const modal = ctx.ui.showModal({
      title: `Export Persona — ${persona.name}`,
      width: 520
    });
    modal.onDismiss(() => {
      if (activeModal === modal) {
        activeModal = null;
        activeModalKind = null;
        exportRerender = null;
      }
    });
    activeModal = modal;
    activeModalKind = "export";
    const renderBody = () => {
      modal.root.innerHTML = "";
      const snap = opts.getSnapshot();
      const pData = snap?.store.personas[persona.id];
      const localAddonCount = persona.localAddons.length;
      const globalAddonCount = persona.attachedGlobalAddons.length;
      const folderCount = pData?.addonFolders.length ?? 0;
      const regexCount = pData?.regexRules.length ?? 0;
      const exprCount = pData?.expressions.length ?? 0;
      const galleryCount = pData?.gallery.length ?? 0;
      const wrap = el("div", { className: "ps-col ps-port-modal", attrs: { "data-ps-export-modal": persona.id } });
      wrap.appendChild(el("div", { className: "ps-port-preview" }, [
        el("strong", { text: persona.name }),
        persona.title ? el("span", { className: "ps-subtitle", text: persona.title }) : null,
        el("div", {
          className: "ps-subtitle",
          text: `${localAddonCount} local add-on${localAddonCount === 1 ? "" : "s"} · ` + `${globalAddonCount} global add-on${globalAddonCount === 1 ? "" : "s"} · ` + `${folderCount} folder${folderCount === 1 ? "" : "s"} · ` + `${regexCount} regex${regexCount === 1 ? "" : "es"} · ` + `${exprCount} expression${exprCount === 1 ? "" : "s"} · ` + `${galleryCount} gallery image${galleryCount === 1 ? "" : "s"}`
        })
      ]));
      wrap.appendChild(pillGroup("Export Format", "export-format", [
        ["card_v2", "Character Card v2 + Persona Studio"],
        ["lumiverse_persona", "Lumiverse Persona Export"]
      ], format, (val) => {
        format = val;
        renderBody();
      }));
      wrap.appendChild(el("div", {
        className: "ps-subtitle",
        text: format === "card_v2" ? "Exports a standard chara_card_v2 JSON: upload it straight into Lumiverse Characters (or SillyTavern) with all add-ons formatted into Description, OR import it back into Persona Studio with everything intact." : "Exports a Lumiverse native lumiverse_personas v1 JSON compatible with Persona Manager bulk import and Persona Studio."
      }));
      if (format === "card_v2") {
        wrap.appendChild(pillGroup("Add-ons in Card Description", "export-desc-addons", [
          ["all", "All Add-ons"],
          ["enabled", "Enabled Only"],
          ["none", "None"]
        ], includeAddonsInDescription, (val) => {
          includeAddonsInDescription = val;
        }));
      }
      wrap.appendChild(el("div", { className: "ps-setting-pair" }, [
        togglePills("Include Studio Data (Folders, Regex, CSS)", "export-studio", includeStudioData, (v) => {
          includeStudioData = v;
        }),
        togglePills("Embed Avatar & Sprites", "export-images", includeImages, (v) => {
          includeImages = v;
          renderBody();
        })
      ]));
      if (includeImages && galleryCount > 0 && includeStudioData) {
        wrap.appendChild(togglePills(`Embed Gallery Images (${galleryCount})`, "export-gallery", includeGalleryImages, (v) => {
          includeGalleryImages = v;
        }));
      }
      if (includeImages) {
        const imgBanner = buildPermBanner("images", "Embedding images");
        if (imgBanner)
          wrap.appendChild(imgBanner);
      }
      wrap.appendChild(el("div", { className: "ps-row" }, [
        el("button", {
          className: "ps-btn ps-btn-primary",
          attrs: {
            type: "button",
            "data-ps-export-download-btn": "true",
            ...exportBusy ? { disabled: "true" } : {}
          },
          onClick: () => {
            exportBusy = true;
            exportStatusError = false;
            exportStatusText = "Preparing persona JSON export...";
            renderBody();
            opts.send({
              type: "ps:export:persona",
              personaId: persona.id,
              options: {
                format,
                includeAddonsInDescription,
                includeImages,
                includeGalleryImages,
                includeStudioData
              }
            });
          }
        }, [svgIcon(EXPORT_ICON_SVG), el("span", { text: exportBusy ? "Exporting..." : "Download JSON" })]),
        lastExportResult ? el("button", {
          className: "ps-btn ps-btn-sm",
          text: "Download Again",
          attrs: { type: "button", "data-ps-export-redownload": "true" },
          onClick: () => {
            if (!lastExportResult)
              return;
            triggerJsonDownload(lastExportResult.filename, lastExportResult.mimeType, lastExportResult.jsonText);
          }
        }) : null,
        lastExportResult ? el("button", {
          className: "ps-btn ps-btn-sm",
          text: "Copy JSON",
          attrs: { type: "button", "data-ps-export-copy": "true" },
          onClick: async () => {
            if (!lastExportResult)
              return;
            try {
              await navigator.clipboard.writeText(lastExportResult.jsonText);
              exportStatusError = false;
              exportStatusText = `Copied ${lastExportResult.filename} to clipboard.`;
              renderBody();
            } catch {
              exportStatusError = true;
              exportStatusText = "Clipboard unavailable in this browser view. Use Download Again instead.";
              renderBody();
            }
          }
        }) : null
      ]));
      if (exportStatusText) {
        wrap.appendChild(el("div", {
          className: exportStatusError ? "ps-banner-warn" : "ps-badge",
          attrs: { role: "status", "data-ps-export-status": "true" },
          text: exportStatusText
        }));
      }
      const charSection = el("div", { className: "ps-card ps-col" }, [
        el("strong", { text: "Convert Directly to Character Card" }),
        el("span", {
          className: "ps-subtitle",
          text: "Creates a new Character Card in your Lumiverse library with your persona and attached add-ons formatted into Description."
        }),
        buildPermBanner("characters", "Saving as a character card"),
        el("div", { className: "ps-row" }, [
          el("button", {
            className: "ps-btn",
            attrs: {
              type: "button",
              "data-ps-export-to-char-btn": "true",
              ...exportBusy ? { disabled: "true" } : {}
            },
            onClick: () => {
              exportBusy = true;
              exportStatusError = false;
              exportStatusText = "Creating character card in Lumiverse library...";
              renderBody();
              opts.send({
                type: "ps:export:to_character",
                personaId: persona.id,
                includeAddonsInDescription,
                includeAvatar: includeImages
              });
            }
          }, [svgIcon(CHARACTER_CARD_ICON_SVG), el("span", { text: "Save to Character Library" })])
        ])
      ]);
      wrap.appendChild(charSection);
      modal.root.appendChild(wrap);
    };
    exportRerender = renderBody;
    renderBody();
  }
  function openImportModal() {
    closeActiveModal();
    let mode = "file";
    let cardFieldMode = "description";
    let importImages = true;
    let importStudioData = true;
    let switchToImported = false;
    let charSearch = "";
    let pickedFileName = "";
    let pickedJsonText = "";
    let parsedPreview = null;
    importStatusText = "";
    importStatusError = false;
    importBusy = false;
    charactersError = "";
    const modal = ctx.ui.showModal({
      title: "Import Persona or Character Card",
      width: 520
    });
    modal.onDismiss(() => {
      if (activeModal === modal) {
        activeModal = null;
        activeModalKind = null;
        importRerender = null;
      }
    });
    activeModal = modal;
    activeModalKind = "import";
    const renderBody = () => {
      modal.root.innerHTML = "";
      const wrap = el("div", { className: "ps-col ps-port-modal", attrs: { "data-ps-import-modal": "true" } });
      wrap.appendChild(pillGroup("Source", "import-source", [
        ["file", "JSON File"],
        ["character", "Character Library"]
      ], mode, (val) => {
        mode = val;
        importStatusText = "";
        importStatusError = false;
        if (mode === "character" && !cachedCharacters && !charactersLoading) {
          if (opts.getSnapshot()?.grantedPermissions.includes("characters")) {
            charactersLoading = true;
            opts.send({ type: "ps:import:list_characters" });
          }
        }
        renderBody();
      }));
      const personasPermBanner = buildPermBanner("personas", "Importing personas");
      if (personasPermBanner)
        wrap.appendChild(personasPermBanner);
      if (mode === "file") {
        wrap.appendChild(el("div", { className: "ps-row" }, [
          el("button", {
            className: "ps-btn ps-btn-primary",
            attrs: {
              type: "button",
              "data-ps-import-pick-btn": "true",
              ...importBusy ? { disabled: "true" } : {}
            },
            onClick: async () => {
              try {
                const files = await ctx.uploads.pickFile({
                  accept: [".json", "application/json"],
                  multiple: false
                });
                if (files.length === 0 || stopped)
                  return;
                const file = files[0];
                const text = new TextDecoder("utf-8").decode(file.bytes);
                const parsed = parseImportedPersonaFile(text);
                pickedFileName = file.name;
                pickedJsonText = text;
                parsedPreview = parsed;
                importStatusError = false;
                importStatusText = `Ready to import ${parsed.formatLabel}.`;
                renderBody();
              } catch (err) {
                pickedFileName = "";
                pickedJsonText = "";
                parsedPreview = null;
                importStatusError = true;
                importStatusText = err instanceof Error ? err.message : String(err);
                renderBody();
              }
            }
          }, [svgIcon(IMPORT_ICON_SVG), el("span", { text: pickedFileName ? "Choose Different JSON" : "Choose JSON File" })]),
          pickedFileName ? el("span", { className: "ps-subtitle", text: pickedFileName }) : null
        ]));
        wrap.appendChild(el("div", {
          className: "ps-subtitle",
          text: "Supports Persona Studio JSON, Lumiverse Persona exports (with add-ons), and Character Card JSON (v1 / v2 / v3)."
        }));
        if (parsedPreview) {
          const previewCard = el("div", { className: "ps-port-preview ps-col", attrs: { "data-ps-import-preview": parsedPreview.kind } }, [
            el("div", { className: "ps-row" }, [
              el("span", { className: "ps-badge", text: parsedPreview.formatLabel }),
              el("span", {
                className: "ps-subtitle",
                text: `${parsedPreview.entries.length} entr${parsedPreview.entries.length === 1 ? "y" : "ies"}`
              })
            ]),
            ...parsedPreview.entries.slice(0, 5).map((entry) => {
              const details = [];
              if (entry.localAddonCount > 0)
                details.push(`${entry.localAddonCount} local add-on(s)`);
              if (entry.globalAddonCount > 0)
                details.push(`${entry.globalAddonCount} global add-on(s)`);
              if (entry.folderCount > 0)
                details.push(`${entry.folderCount} folder(s)`);
              if (entry.regexCount > 0)
                details.push(`${entry.regexCount} regex(es)`);
              if (entry.hasStyle) {
                details.push(entry.styleMode === "box_studio" ? "Box Studio style" : "custom CSS / sig");
              }
              if (entry.imageCount > 0)
                details.push(`${entry.imageCount} image(s)`);
              if (entry.extraCardFields.length > 0) {
                details.push(`card fields: ${entry.extraCardFields.join(", ")}`);
              }
              return el("div", { className: "ps-col", attrs: { style: "gap:2px" } }, [
                el("strong", { text: entry.title ? `${entry.name} — ${entry.title}` : entry.name }),
                details.length > 0 ? el("span", { className: "ps-subtitle", text: details.join(" · ") }) : null
              ]);
            }),
            parsedPreview.entries.length > 5 ? el("span", { className: "ps-subtitle", text: `…and ${parsedPreview.entries.length - 5} more.` }) : null
          ]);
          wrap.appendChild(previewCard);
          const hasCardEntries = parsedPreview.entries.some((e) => e.kind === "character_card");
          const hasBundleEntries = parsedPreview.entries.some((e) => e.kind === "bundle");
          if (hasCardEntries) {
            wrap.appendChild(pillGroup("Extra Character Card Fields", "import-card-mode", [
              ["description", "Merge into Description"],
              ["addons", "Turn into Local Add-ons"]
            ], cardFieldMode, (val) => {
              cardFieldMode = val;
            }));
          }
          if (hasBundleEntries) {
            wrap.appendChild(el("div", { className: "ps-setting-pair" }, [
              togglePills("Import Studio Data", "import-studio", importStudioData, (v) => {
                importStudioData = v;
              }),
              togglePills("Import Embedded Images", "import-images", importImages, (v) => {
                importImages = v;
              })
            ]));
          }
          wrap.appendChild(togglePills("Switch to Imported Persona", "import-switch", switchToImported, (v) => {
            switchToImported = v;
          }));
          wrap.appendChild(el("div", { className: "ps-row" }, [
            el("button", {
              className: "ps-btn ps-btn-primary",
              attrs: {
                type: "button",
                "data-ps-import-confirm-btn": "true",
                ...importBusy ? { disabled: "true" } : {}
              },
              onClick: async () => {
                if (!pickedJsonText || importBusy)
                  return;
                importBusy = true;
                importStatusError = false;
                importStatusText = "Importing persona...";
                renderBody();
                try {
                  const transferId = `imp_${Date.now()}_${++sequence}`;
                  const totalParts = Math.max(1, Math.ceil(pickedJsonText.length / JSON_TRANSFER_PART_CHARS));
                  let lastAck = null;
                  for (let i = 0;i < totalParts; i += 1) {
                    if (stopped)
                      return;
                    if (totalParts > 1) {
                      importStatusText = `Sending part ${i + 1} of ${totalParts}...`;
                      renderBody();
                    }
                    const start = i * JSON_TRANSFER_PART_CHARS;
                    lastAck = await sendImportPart({
                      type: "ps:import:part",
                      transferId,
                      index: i,
                      last: i === totalParts - 1,
                      data: pickedJsonText.slice(start, start + JSON_TRANSFER_PART_CHARS),
                      cardFieldMode,
                      importImages,
                      importStudioData,
                      switchToImported
                    });
                    if (lastAck.error) {
                      throw new Error(lastAck.error);
                    }
                  }
                  importStatusError = false;
                  importStatusText = lastAck?.summary || "Imported persona successfully.";
                  pickedJsonText = "";
                  pickedFileName = "";
                  parsedPreview = null;
                } catch (err) {
                  importStatusError = true;
                  importStatusText = err instanceof Error ? err.message : String(err);
                } finally {
                  importBusy = false;
                  if (!stopped)
                    renderBody();
                }
              }
            }, [svgIcon(IMPORT_ICON_SVG), el("span", { text: importBusy ? "Importing..." : "Import Persona" })])
          ]));
        }
      } else {
        const charsPermBanner = buildPermBanner("characters", "Reading your Character Library");
        if (charsPermBanner)
          wrap.appendChild(charsPermBanner);
        wrap.appendChild(pillGroup("Extra Character Card Fields", "import-char-mode", [
          ["description", "Merge into Description"],
          ["addons", "Turn into Local Add-ons"]
        ], cardFieldMode, (val) => {
          cardFieldMode = val;
        }));
        wrap.appendChild(el("div", { className: "ps-setting-pair" }, [
          togglePills("Copy Card Avatar", "import-char-avatar", importImages, (v) => {
            importImages = v;
          }),
          togglePills("Switch to Imported Persona", "import-char-switch", switchToImported, (v) => {
            switchToImported = v;
          })
        ]));
        const searchInput = el("input", {
          className: "ps-input",
          attrs: { type: "text", placeholder: "Search character cards...", value: charSearch },
          onInput: (ev) => {
            charSearch = ev.target.value;
            renderCharList();
          }
        });
        searchInput.value = charSearch;
        const listHost = el("div", { className: "ps-char-list", attrs: { "data-ps-import-char-list": "true" } });
        const renderCharList = () => {
          listHost.innerHTML = "";
          if (charactersLoading) {
            listHost.appendChild(el("div", { className: "ps-empty", text: "Loading character cards..." }));
            return;
          }
          if (charactersError) {
            listHost.appendChild(el("div", { className: "ps-banner-warn", text: charactersError }));
            return;
          }
          const q = charSearch.trim().toLowerCase();
          const filtered = (cachedCharacters ?? []).filter((c) => !q || c.name.toLowerCase().includes(q) || c.tags.some((t) => t.toLowerCase().includes(q)));
          if (filtered.length === 0) {
            listHost.appendChild(el("div", {
              className: "ps-empty",
              text: cachedCharacters ? "No matching character cards found." : "Grant permission or refresh to list characters."
            }));
            return;
          }
          for (const ch of filtered) {
            listHost.appendChild(el("div", { className: "ps-char-row", attrs: { "data-ps-import-char-id": ch.id } }, [
              el("div", { className: "ps-col", attrs: { style: "gap:2px;min-width:0;flex:1" } }, [
                el("strong", { text: ch.name }),
                ch.extraFields.length > 0 ? el("span", { className: "ps-subtitle", text: `Extra fields: ${ch.extraFields.join(", ")}` }) : ch.descriptionPreview ? el("span", { className: "ps-subtitle", text: ch.descriptionPreview }) : null
              ]),
              el("button", {
                className: "ps-btn ps-btn-sm ps-btn-primary",
                text: "Convert",
                attrs: {
                  type: "button",
                  "data-ps-convert-char-btn": ch.id,
                  ...importBusy ? { disabled: "true" } : {}
                },
                onClick: () => {
                  importBusy = true;
                  importStatusError = false;
                  importStatusText = `Converting "${ch.name}" to persona...`;
                  renderBody();
                  opts.send({
                    type: "ps:import:from_character",
                    characterId: ch.id,
                    cardFieldMode,
                    importAvatar: importImages,
                    switchToImported
                  });
                }
              })
            ]));
          }
        };
        wrap.appendChild(el("div", { className: "ps-row" }, [
          searchInput,
          el("button", {
            className: "ps-btn ps-btn-sm",
            text: "Refresh",
            attrs: { type: "button" },
            onClick: () => {
              charactersLoading = true;
              charactersError = "";
              opts.send({ type: "ps:import:list_characters" });
              renderBody();
            }
          })
        ]));
        renderCharList();
        wrap.appendChild(listHost);
      }
      if (importStatusText) {
        wrap.appendChild(el("div", {
          className: importStatusError ? "ps-banner-warn" : "ps-badge",
          attrs: { role: "status", "data-ps-import-status": "true" },
          text: importStatusText
        }));
      }
      modal.root.appendChild(wrap);
    };
    importRerender = renderBody;
    renderBody();
  }
  function handleExportStart(msg) {
    pendingExports.set(msg.exportId, {
      exportId: msg.exportId,
      filename: msg.filename,
      mimeType: msg.mimeType,
      totalParts: msg.totalParts,
      byteLength: msg.byteLength,
      summary: msg.summary,
      pieces: []
    });
    if (activeModalKind === "export") {
      exportStatusError = false;
      exportStatusText = `Downloading ${msg.filename} (${formatByteSize(msg.byteLength)})...`;
      exportRerender?.();
    }
  }
  function handleExportPart(msg) {
    const entry = pendingExports.get(msg.exportId);
    if (!entry)
      return;
    entry.pieces[msg.index] = msg.data;
    if (!msg.last)
      return;
    pendingExports.delete(msg.exportId);
    const jsonText = entry.pieces.join("");
    lastExportResult = {
      filename: entry.filename,
      mimeType: entry.mimeType,
      jsonText,
      summary: entry.summary
    };
    exportBusy = false;
    const downloaded = triggerJsonDownload(entry.filename, entry.mimeType, jsonText);
    exportStatusError = false;
    exportStatusText = downloaded ? `${entry.summary} Saved ${entry.filename}.` : `${entry.summary} Click Copy JSON or Download Again to save ${entry.filename}.`;
    exportRerender?.();
  }
  function handleImportAck(msg) {
    if (pendingImportAck?.id === msg.transferId && pendingImportAck.index === msg.index) {
      pendingImportAck.finish(msg);
    }
  }
  function handleCharactersList(characters) {
    cachedCharacters = characters;
    charactersLoading = false;
    charactersError = "";
    importRerender?.();
  }
  function handleSnapshotNotice(notice) {
    if (!notice)
      return;
    if (activeModalKind === "export" && exportBusy && /Character Library/i.test(notice)) {
      exportBusy = false;
      exportStatusError = false;
      exportStatusText = notice;
      exportRerender?.();
    } else if (activeModalKind === "import" && importBusy && /Converted card|Imported "/i.test(notice)) {
      importBusy = false;
      importStatusError = false;
      importStatusText = notice;
      importRerender?.();
    } else if (activeModalKind === "import" && importRerender && !cachedCharacters) {
      importRerender();
    }
  }
  function handleError(action, message) {
    if (action === "ps:export:persona" || action === "ps:export:to_character") {
      exportBusy = false;
      exportStatusError = true;
      exportStatusText = message;
      exportRerender?.();
    } else if (action === "ps:import:list_characters") {
      charactersLoading = false;
      charactersError = message;
      importRerender?.();
    } else if (action === "ps:import:from_character") {
      importBusy = false;
      importStatusError = true;
      importStatusText = message;
      importRerender?.();
    }
  }
  return {
    openExportModal,
    openImportModal,
    handleExportStart,
    handleExportPart,
    handleImportAck,
    handleCharactersList,
    handleSnapshotNotice,
    handleError,
    destroy() {
      stopped = true;
      pendingExports.clear();
      pendingImportAck?.finish({
        type: "ps:import:ack",
        transferId: pendingImportAck.id,
        index: pendingImportAck.index,
        error: "Extension closed."
      });
      closeActiveModal();
    }
  };
}

// src/frontend/box-studio-modal.ts
var PREVIEW_MESSAGE_ID = "ps-box-studio-preview";
var FRAME_LABELS = [
  { id: "none", label: "None" },
  { id: "solid", label: "Solid" },
  { id: "double_ornate", label: "Double Ornate" },
  { id: "dashed_stitch", label: "Dashed Stitch" },
  { id: "neon_glow", label: "Neon Glow" },
  { id: "retro_bevel", label: "Retro Bevel" },
  { id: "ribbon_accent", label: "Ribbon Bar" },
  { id: "lace_scallop", label: "Lace Scallop" }
];
var SHADOW_LABELS = [
  { id: "none", label: "None" },
  { id: "soft", label: "Soft" },
  { id: "dramatic", label: "Dramatic" },
  { id: "neon", label: "Neon Glow" }
];
var PLACEMENT_LABELS = [
  { id: "top_right", label: "Top Right" },
  { id: "top_left", label: "Top Left" },
  { id: "bottom_right", label: "Bottom Right" },
  { id: "bottom_left", label: "Bottom Left" },
  { id: "top_corners", label: "Top Corners" },
  { id: "all_corners", label: "All 4 Corners" },
  { id: "watermark", label: "Watermark" }
];
var AVATAR_POS_LABELS = [
  { id: "default", label: "Theme Default" },
  { id: "right", label: "Right" },
  { id: "left", label: "Left" },
  { id: "top_center", label: "Top Center" },
  { id: "hidden", label: "Hidden" }
];
var AVATAR_SHAPE_LABELS = [
  { id: "default", label: "Default" },
  { id: "circle", label: "Circle" },
  { id: "rounded", label: "Rounded" },
  { id: "square", label: "Square" },
  { id: "arch", label: "Arch" }
];
var AVATAR_RING_LABELS = [
  { id: "none", label: "None" },
  { id: "frame_match", label: "Match Frame" },
  { id: "double_ring", label: "Double Ring" }
];
var DIALOGUE_STYLE_LABELS = [
  { id: "normal", label: "Normal" },
  { id: "bold", label: "Bold" },
  { id: "glow", label: "Glow" },
  { id: "pill_tint", label: "Tinted Pill" }
];
var PADDING_LABELS = [
  { id: "compact", label: "Compact" },
  { id: "normal", label: "Normal" },
  { id: "cozy", label: "Cozy" }
];
function openBoxStudioModal(ctx, opts) {
  let draft = sanitizeBoxBuilderConfig(opts.styleConfig.boxBuilder);
  let activeTab = "presets";
  let removePreviewStyle = null;
  let injectedSig = null;
  let closed = false;
  const modal = ctx.ui.showModal({
    title: "Box Studio — Build Your Own Box",
    width: 840,
    maxHeight: 720
  });
  function clearPreviewResources() {
    if (removePreviewStyle) {
      removePreviewStyle();
      removePreviewStyle = null;
    }
    if (injectedSig) {
      ctx.dom.uninject(injectedSig);
      injectedSig = null;
    }
  }
  function close() {
    if (closed)
      return;
    closed = true;
    clearPreviewResources();
    modal.dismiss();
    opts.onClosed?.();
  }
  modal.onDismiss(() => {
    if (closed)
      return;
    closed = true;
    clearPreviewResources();
    opts.onClosed?.();
  });
  function syncPreviewStyle() {
    if (removePreviewStyle) {
      removePreviewStyle();
      removePreviewStyle = null;
    }
    const rawCss = compileBoxBuilderCss(draft);
    const scoped = scopeCssToPersonaUserMessages(rawCss, opts.persona.id, {
      forceImportant: opts.styleConfig.forceImportant,
      messageId: PREVIEW_MESSAGE_ID
    });
    if (scoped.css) {
      removePreviewStyle = ctx.dom.addStyle(scoped.css);
    }
  }
  function makeColorPickerRow(label, value, dataAttr, onUpdate) {
    const hexLabel = el("span", { className: "ps-subtitle", text: value });
    const input = el("input", {
      attrs: {
        type: "color",
        value,
        [dataAttr]: "true"
      },
      onChange: (ev) => {
        const next = ev.target.value;
        hexLabel.textContent = next;
        onUpdate(next);
        syncPreviewStyle();
      }
    });
    input.addEventListener("input", () => {
      hexLabel.textContent = input.value;
      onUpdate(input.value);
      syncPreviewStyle();
    });
    return el("label", { className: "ps-box-color-field" }, [
      el("span", { text: label }),
      el("span", { className: "ps-row" }, [hexLabel, input])
    ]);
  }
  function makeSliderRow(label, value, min, max, unit, dataAttr, onUpdate) {
    const valBadge = el("span", { className: "ps-subtitle", text: `${value}${unit}` });
    const slider = el("input", {
      attrs: {
        type: "range",
        min: String(min),
        max: String(max),
        value: String(value),
        [dataAttr]: "true"
      }
    });
    slider.addEventListener("input", () => {
      const next = Number(slider.value);
      valBadge.textContent = `${next}${unit}`;
      onUpdate(next);
      syncPreviewStyle();
    });
    return el("div", { className: "ps-col" }, [
      el("div", { className: "ps-header" }, [
        el("span", { text: label }),
        valBadge
      ]),
      el("div", { className: "ps-box-slider-row" }, [slider])
    ]);
  }
  const root = modal.root;
  root.innerHTML = "";
  const previewAvatarEl = el("div", { className: "ps-preview-avatar", attrs: { "data-ps-box-preview-avatar": "true" } }, [
    opts.persona.imageId ? el("img", {
      attrs: {
        src: imageUrlFromId(opts.persona.imageId),
        alt: opts.persona.name
      }
    }) : el("span", { text: (opts.persona.name[0] || "P").toUpperCase() })
  ]);
  const sigSlotEl = el("div", { className: "ps-col" });
  const sigHtml = opts.styleConfig.signatureHtml.trim();
  if (sigHtml) {
    const rendered = renderSignatureHtml(sigHtml, {
      personaName: opts.persona.name,
      personaTitle: opts.persona.title,
      expression: opts.activeExpressionLabel ?? "neutral"
    });
    if (rendered.trim()) {
      injectedSig = ctx.dom.inject(sigSlotEl, `<div class="ps-sig-slot">${rendered}</div>`, "beforeend");
    }
  }
  const bodyEl = el("div", { className: "message-body" }, [
    el("div", {}, [
      el("em", {
        className: "ps-preview-italic",
        text: "*She pauses beside the lantern-lit balustrade, tracing the gilded trim.*"
      })
    ]),
    el("div", {}, [
      el("q", {
        className: "ps-preview-dialogue",
        text: '"Careful — this custom message box might just steal the scene."'
      }),
      " ",
      el("span", { text: "Even inline dialogue & narration adapt live." })
    ])
  ]);
  const previewInnerChildren = [
    el("div", { className: "ps-preview-header" }, [
      el("div", { className: "ps-preview-header-left" }, [
        el("div", { className: "ps-preview-meta" }, [
          el("span", { className: "ps-preview-name", text: opts.persona.name }),
          el("span", { className: "ps-preview-time", text: "#1 · Preview" })
        ])
      ])
    ])
  ];
  if (opts.styleConfig.signaturePosition === "message_body_before") {
    previewInnerChildren.push(sigSlotEl, bodyEl);
  } else {
    previewInnerChildren.push(bodyEl, sigSlotEl);
  }
  const previewBubble = el("div", {
    className: "ps-preview-bubble",
    attrs: {
      "data-message-id": PREVIEW_MESSAGE_ID,
      "data-part": "user",
      "data-persona-studio-persona": opts.persona.id,
      "data-ps-box-preview": "true"
    }
  }, [
    previewAvatarEl,
    el("div", { className: "ps-preview-inner" }, previewInnerChildren)
  ]);
  const tabsContainer = el("div", { className: "ps-box-subtabs" });
  const panelContainer = el("div", { className: "ps-card" });
  function renderTabs() {
    tabsContainer.innerHTML = "";
    const tabs = [
      { id: "presets", label: "Presets" },
      { id: "colors", label: "Colors" },
      { id: "shape", label: "Shape & Frame" },
      { id: "icons", label: "Icons" },
      { id: "avatar", label: "Avatar" }
    ];
    for (const tab of tabs) {
      tabsContainer.appendChild(el("button", {
        className: activeTab === tab.id ? "ps-box-subtab ps-active" : "ps-box-subtab",
        text: tab.label,
        attrs: {
          type: "button",
          "data-ps-box-tab": tab.id
        },
        onClick: () => {
          activeTab = tab.id;
          renderTabs();
          renderPanel();
        }
      }));
    }
  }
  function renderPanel() {
    panelContainer.innerHTML = "";
    if (activeTab === "presets") {
      panelContainer.appendChild(el("div", { className: "ps-header" }, [
        el("strong", { text: "Pre-Built Message Bodies" }),
        el("span", { className: "ps-subtitle", text: "Pick a starting box, then customize every detail across the tabs." })
      ]));
      const grid = el("div", { className: "ps-box-presets-grid" });
      for (const preset of BOX_STUDIO_PRESETS) {
        const isActive = draft.presetId === preset.id;
        grid.appendChild(el("button", {
          className: isActive ? "ps-box-preset-card ps-active" : "ps-box-preset-card",
          attrs: {
            type: "button",
            "data-ps-box-preset": preset.id
          },
          onClick: () => {
            const cloned = getBoxPresetById(preset.id);
            if (cloned) {
              draft = cloned;
              syncPreviewStyle();
              renderPanel();
            }
          }
        }, [
          el("div", { className: "ps-header" }, [
            el("div", { className: "ps-row" }, [
              el("span", {
                className: "ps-swatch-pair"
              }, [
                el("span", {
                  className: "ps-swatch-dot",
                  attrs: { style: `background:${preset.swatchColors[0]}` }
                }),
                el("span", {
                  className: "ps-swatch-dot",
                  attrs: { style: `background:${preset.swatchColors[1]}` }
                })
              ]),
              el("strong", { text: preset.name })
            ]),
            preset.config.decoIcon !== "none" ? el("span", { className: "ps-icon" }, [
              svgIcon(renderBoxDecoIconSvg(preset.config.decoIcon, preset.swatchColors[1], 14))
            ]) : null
          ]),
          el("span", { className: "ps-subtitle", text: preset.tagline })
        ]));
      }
      panelContainer.appendChild(grid);
      return;
    }
    if (activeTab === "colors") {
      const fillPills = el("div", { className: "ps-box-pill-group" }, [
        el("button", {
          className: draft.bodyBgMode === "gradient" ? "ps-box-pill ps-active" : "ps-box-pill",
          text: "Gradient",
          attrs: { type: "button", "data-ps-box-bg-mode": "gradient" },
          onClick: () => {
            draft.bodyBgMode = "gradient";
            syncPreviewStyle();
            renderPanel();
          }
        }),
        el("button", {
          className: draft.bodyBgMode === "solid" ? "ps-box-pill ps-active" : "ps-box-pill",
          text: "Solid",
          attrs: { type: "button", "data-ps-box-bg-mode": "solid" },
          onClick: () => {
            draft.bodyBgMode = "solid";
            syncPreviewStyle();
            renderPanel();
          }
        })
      ]);
      panelContainer.appendChild(el("div", { className: "ps-header" }, [
        el("span", { className: "ps-row" }, [el("strong", { text: "Body Fill:" }), fillPills]),
        togglePills("Hide blurred avatar backdrop", "box-hide-avatar-bg", draft.hideAvatarBg, (value) => {
          draft.hideAvatarBg = value;
          syncPreviewStyle();
        })
      ]));
      const colorGrid = el("div", { className: "ps-box-form-grid" }, [
        makeColorPickerRow("Body Color 1", draft.bodyBgColor, "data-ps-box-bg1", (v) => {
          draft.bodyBgColor = v;
        }),
        draft.bodyBgMode === "gradient" ? makeColorPickerRow("Body Color 2", draft.bodyBgColor2, "data-ps-box-bg2", (v) => {
          draft.bodyBgColor2 = v;
        }) : null,
        makeColorPickerRow("Body Text", draft.textColor, "data-ps-box-text-color", (v) => {
          draft.textColor = v;
        }),
        makeColorPickerRow("Dialogue Color", draft.dialogueColor, "data-ps-box-dialogue-color", (v) => {
          draft.dialogueColor = v;
        }),
        makeColorPickerRow("Italic / Narration", draft.italicColor, "data-ps-box-italic-color", (v) => {
          draft.italicColor = v;
        }),
        makeColorPickerRow("Nameplate", draft.nameColor, "data-ps-box-name-color", (v) => {
          draft.nameColor = v;
        })
      ]);
      panelContainer.appendChild(colorGrid);
      const dialoguePills = el("div", { className: "ps-box-pill-group" }, DIALOGUE_STYLE_LABELS.map((item) => el("button", {
        className: draft.dialogueStyle === item.id ? "ps-box-pill ps-active" : "ps-box-pill",
        text: item.label,
        attrs: { type: "button", "data-ps-box-dialogue-style": item.id },
        onClick: () => {
          draft.dialogueStyle = item.id;
          syncPreviewStyle();
          renderPanel();
        }
      })));
      panelContainer.appendChild(el("div", { className: "ps-row" }, [el("strong", { text: "Dialogue Emphasis:" }), dialoguePills]));
      const sliderGrid = el("div", { className: "ps-box-form-grid" }, [
        makeSliderRow("Body Opacity", draft.bodyBgOpacity, 15, 100, "%", "data-ps-box-opacity", (v) => {
          draft.bodyBgOpacity = v;
        }),
        draft.bodyBgMode === "gradient" ? makeSliderRow("Gradient Angle", draft.bodyBgAngle, 0, 360, "°", "data-ps-box-angle", (v) => {
          draft.bodyBgAngle = v;
        }) : null
      ]);
      panelContainer.appendChild(sliderGrid);
      return;
    }
    if (activeTab === "shape") {
      panelContainer.appendChild(el("div", { className: "ps-row" }, [
        el("strong", { text: "Corner Ratios:" }),
        el("div", { className: "ps-box-pill-group" }, BOX_CORNER_PRESETS.map((cp) => el("button", {
          className: "ps-box-pill",
          text: cp.label,
          attrs: { type: "button", "data-ps-box-corner-preset": cp.id },
          onClick: () => {
            draft.cornerUniform = cp.uniform;
            draft.cornerRadius = cp.radius;
            draft.cornerTL = cp.tl;
            draft.cornerTR = cp.tr;
            draft.cornerBR = cp.br;
            draft.cornerBL = cp.bl;
            syncPreviewStyle();
            renderPanel();
          }
        })))
      ]));
      panelContainer.appendChild(togglePills("Link all four corners", "box-corner-uniform", draft.cornerUniform, (value) => {
        draft.cornerUniform = value;
        if (value)
          draft.cornerRadius = draft.cornerTL;
        syncPreviewStyle();
        renderPanel();
      }));
      if (draft.cornerUniform) {
        panelContainer.appendChild(makeSliderRow("Corner Radius", draft.cornerRadius, 0, 36, "px", "data-ps-box-radius", (v) => {
          draft.cornerRadius = v;
          draft.cornerTL = v;
          draft.cornerTR = v;
          draft.cornerBR = v;
          draft.cornerBL = v;
        }));
      } else {
        panelContainer.appendChild(el("div", { className: "ps-box-form-grid" }, [
          makeSliderRow("Top-Left", draft.cornerTL, 0, 36, "px", "data-ps-box-corner-tl", (v) => {
            draft.cornerTL = v;
          }),
          makeSliderRow("Top-Right", draft.cornerTR, 0, 36, "px", "data-ps-box-corner-tr", (v) => {
            draft.cornerTR = v;
          }),
          makeSliderRow("Bottom-Right", draft.cornerBR, 0, 36, "px", "data-ps-box-corner-br", (v) => {
            draft.cornerBR = v;
          }),
          makeSliderRow("Bottom-Left", draft.cornerBL, 0, 36, "px", "data-ps-box-corner-bl", (v) => {
            draft.cornerBL = v;
          })
        ]));
      }
      panelContainer.appendChild(el("div", { className: "ps-row" }, [
        el("strong", { text: "Padding:" }),
        el("div", { className: "ps-box-pill-group" }, PADDING_LABELS.map((p) => el("button", {
          className: draft.paddingSize === p.id ? "ps-box-pill ps-active" : "ps-box-pill",
          text: p.label,
          attrs: { type: "button", "data-ps-box-padding": p.id },
          onClick: () => {
            draft.paddingSize = p.id;
            syncPreviewStyle();
            renderPanel();
          }
        })))
      ]));
      panelContainer.appendChild(el("div", { className: "ps-col" }, [
        el("strong", { text: "Frame Style:" }),
        el("div", { className: "ps-box-pill-group" }, FRAME_LABELS.map((fr) => el("button", {
          className: draft.frameStyle === fr.id ? "ps-box-pill ps-active" : "ps-box-pill",
          text: fr.label,
          attrs: { type: "button", "data-ps-box-frame": fr.id },
          onClick: () => {
            draft.frameStyle = fr.id;
            syncPreviewStyle();
            renderPanel();
          }
        })))
      ]));
      panelContainer.appendChild(el("div", { className: "ps-box-form-grid" }, [
        makeColorPickerRow("Frame Color", draft.frameColor, "data-ps-box-frame-color", (v) => {
          draft.frameColor = v;
        }),
        makeColorPickerRow("Accent / Glow", draft.frameAccentColor, "data-ps-box-frame-accent", (v) => {
          draft.frameAccentColor = v;
        }),
        makeSliderRow("Border Width", draft.borderWidth, 1, 5, "px", "data-ps-box-border-width", (v) => {
          draft.borderWidth = v;
        })
      ]));
      panelContainer.appendChild(el("div", { className: "ps-row" }, [
        el("strong", { text: "Shadow:" }),
        el("div", { className: "ps-box-pill-group" }, SHADOW_LABELS.map((sh) => el("button", {
          className: draft.shadowIntensity === sh.id ? "ps-box-pill ps-active" : "ps-box-pill",
          text: sh.label,
          attrs: { type: "button", "data-ps-box-shadow": sh.id },
          onClick: () => {
            draft.shadowIntensity = sh.id;
            syncPreviewStyle();
            renderPanel();
          }
        })))
      ]));
      return;
    }
    if (activeTab === "icons") {
      panelContainer.appendChild(el("strong", { text: "Pre-Made Decorative Icons" }));
      const iconGrid = el("div", { className: "ps-box-icon-grid" }, BOX_DECO_ICONS.map((icon) => {
        const isActive = draft.decoIcon === icon.id;
        return el("button", {
          className: isActive ? "ps-box-icon-btn ps-active" : "ps-box-icon-btn",
          attrs: { type: "button", "data-ps-box-icon": icon.id },
          onClick: () => {
            draft.decoIcon = icon.id;
            syncPreviewStyle();
            renderPanel();
          }
        }, [
          svgIcon(renderBoxDecoIconSvg(icon.id, icon.id === "none" ? "currentColor" : draft.decoColor, 20)),
          el("span", { text: icon.label })
        ]);
      }));
      panelContainer.appendChild(iconGrid);
      panelContainer.appendChild(el("div", { className: "ps-col" }, [
        el("strong", { text: "Placement:" }),
        el("div", { className: "ps-box-pill-group" }, PLACEMENT_LABELS.map((pl) => el("button", {
          className: draft.decoPlacement === pl.id ? "ps-box-pill ps-active" : "ps-box-pill",
          text: pl.label,
          attrs: { type: "button", "data-ps-box-icon-placement": pl.id },
          onClick: () => {
            draft.decoPlacement = pl.id;
            syncPreviewStyle();
            renderPanel();
          }
        })))
      ]));
      panelContainer.appendChild(el("div", { className: "ps-box-form-grid" }, [
        makeColorPickerRow("Icon Color", draft.decoColor, "data-ps-box-icon-color", (v) => {
          draft.decoColor = v;
        }),
        makeSliderRow("Icon Size", draft.decoSize, 16, 44, "px", "data-ps-box-icon-size", (v) => {
          draft.decoSize = v;
        }),
        makeSliderRow("Icon Opacity", draft.decoOpacity, 10, 100, "%", "data-ps-box-icon-opacity", (v) => {
          draft.decoOpacity = v;
        })
      ]));
      return;
    }
    panelContainer.appendChild(el("div", { className: "ps-col" }, [
      el("strong", { text: "Avatar Position:" }),
      el("div", { className: "ps-box-pill-group" }, AVATAR_POS_LABELS.map((ap) => el("button", {
        className: draft.avatarPosition === ap.id ? "ps-box-pill ps-active" : "ps-box-pill",
        text: ap.label,
        attrs: { type: "button", "data-ps-box-avatar-pos": ap.id },
        onClick: () => {
          draft.avatarPosition = ap.id;
          syncPreviewStyle();
          renderPanel();
        }
      })))
    ]));
    panelContainer.appendChild(el("div", { className: "ps-col" }, [
      el("strong", { text: "Avatar Shape:" }),
      el("div", { className: "ps-box-pill-group" }, AVATAR_SHAPE_LABELS.map((sh) => el("button", {
        className: draft.avatarShape === sh.id ? "ps-box-pill ps-active" : "ps-box-pill",
        text: sh.label,
        attrs: { type: "button", "data-ps-box-avatar-shape": sh.id },
        onClick: () => {
          draft.avatarShape = sh.id;
          syncPreviewStyle();
          renderPanel();
        }
      })))
    ]));
    panelContainer.appendChild(el("div", { className: "ps-col" }, [
      el("strong", { text: "Avatar Frame Ring:" }),
      el("div", { className: "ps-box-pill-group" }, AVATAR_RING_LABELS.map((rg) => el("button", {
        className: draft.avatarRing === rg.id ? "ps-box-pill ps-active" : "ps-box-pill",
        text: rg.label,
        attrs: { type: "button", "data-ps-box-avatar-ring": rg.id },
        onClick: () => {
          draft.avatarRing = rg.id;
          syncPreviewStyle();
          renderPanel();
        }
      })))
    ]));
  }
  const modalContent = el("div", { className: "ps-box-modal" }, [
    el("div", { className: "ps-box-preview-stage" }, [
      el("div", { className: "ps-header" }, [
        el("span", { className: "ps-row" }, [
          svgIcon(BOX_STUDIO_ICON_SVG),
          el("strong", { text: `Live Preview — ${opts.persona.name}` })
        ]),
        el("span", { className: "ps-subtitle", text: "Applies only to this persona's user messages" })
      ]),
      previewBubble
    ]),
    tabsContainer,
    panelContainer,
    el("div", { className: "ps-box-footer" }, [
      el("button", {
        className: "ps-btn",
        text: "Copy to Custom CSS",
        attrs: { type: "button", "data-ps-box-to-css": "true" },
        onClick: () => {
          const clean = sanitizeBoxBuilderConfig(draft);
          const compiled = compileBoxBuilderCss(clean);
          opts.onConvertToCss(clean, compiled);
          close();
        }
      }),
      el("div", { className: "ps-row" }, [
        el("button", {
          className: "ps-btn",
          text: "Cancel",
          attrs: { type: "button", "data-ps-box-cancel": "true" },
          onClick: () => close()
        }),
        el("button", {
          className: "ps-btn ps-btn-primary",
          text: "Save & Apply Box",
          attrs: { type: "button", "data-ps-box-save": "true" },
          onClick: () => {
            opts.onSave(sanitizeBoxBuilderConfig(draft));
            close();
          }
        })
      ])
    ])
  ]);
  root.appendChild(modalContent);
  renderTabs();
  renderPanel();
  syncPreviewStyle();
  return { close };
}

// src/frontend/regex-editor.ts
var FLAGS = [
  ["g", "Global"],
  ["i", "Ignore case"],
  ["m", "Multiline"],
  ["s", "Dot matches newlines"],
  ["u", "Unicode"],
  ["v", "Unicode sets"],
  ["d", "Match indices"],
  ["y", "Sticky"]
];
var PLACEMENTS = [
  ["user_input", "User"],
  ["ai_output", "AI"],
  ["world_info", "WI"],
  ["reasoning", "CoT"],
  ["memory", "Memory"]
];
var TARGETS = [["prompt", "Prompt"], ["response", "Response"], ["display", "Display"]];
function regexDraft(rule) {
  return {
    id: rule?.id,
    name: rule?.name ?? "New Script",
    folder: rule?.folder ?? "",
    findRegex: rule?.findRegex ?? "",
    replaceString: rule?.replaceString ?? "",
    flags: rule?.flags ?? "gi",
    placement: new Set(rule?.placement ?? ["ai_output"]),
    targets: new Set([rule?.target ?? "response"].flat()),
    disabled: rule?.disabled ?? false,
    runOnEdit: rule?.runOnEdit ?? false,
    macros: rule?.substituteMacros ?? "none",
    description: rule?.description ?? "",
    min: String(rule?.minDepth ?? ""),
    max: String(rule?.maxDepth ?? ""),
    trim: rule?.trimStrings.join(`
`) ?? "",
    expanded: false
  };
}
function mountRegexEditor(ctx, card, draft, folders, save, cancel) {
  const ui = ctx.components;
  const handles = [];
  function mount(handle) {
    handles.push(handle);
    return handle;
  }
  const slot = (parent, key, className = "") => {
    const div = el("div", { className, attrs: { "data-ps-rx": key } });
    parent.appendChild(div);
    return div;
  };
  const field = (parent, key, label, hint) => {
    const group = el("div", { className: "ps-rx-field" }, [
      el("div", { className: "ps-rx-label" }, [label, hint ? el("span", { text: hint }) : null])
    ]);
    parent.appendChild(group);
    return slot(group, key);
  };
  const title = el("strong", { text: draft.name });
  const header = el("div", { className: "ps-row ps-rx-header" }, [svgIcon(REGEX_ICON_SVG), title]);
  card.appendChild(header);
  const badges = slot(header, "targets", "ps-row");
  const showTargets = () => {
    badges.replaceChildren(...TARGETS.filter(([value]) => draft.targets.has(value)).map(([value, label]) => el("span", { className: "ps-rx-badge", text: label[0], attrs: { title: label, "data-target": value } })));
  };
  showTargets();
  mount(ui.mountSwitch(slot(header, "enabled"), {
    checked: !draft.disabled,
    ariaLabel: "Enable script",
    onChange: (enabled) => {
      draft.disabled = !enabled;
    }
  }));
  mount(ui.mountTextInput(field(card, "name", "Name"), {
    value: draft.name,
    ariaLabel: "Name",
    onChange: (name) => {
      draft.name = name;
      title.textContent = name || "New Script";
    }
  }));
  const folder = mount(ui.mountFolderDropdown(field(card, "folder", "Folder"), {
    value: draft.folder,
    folders,
    placeholder: "No folder",
    onChange: (name) => {
      draft.folder = name;
    },
    onCreateFolder: (name) => {
      const value = name.trim();
      if (!value)
        return;
      if (!folders.includes(value))
        folders.push(value);
      draft.folder = value;
      folder.update({ folders: [...folders], value });
    }
  }));
  const find = field(card, "find", "Find", "Regex pattern · Use (parentheses) to capture groups");
  mount(ui.mountTextArea(find, {
    value: draft.findRegex,
    rows: 2,
    ariaLabel: "Find",
    placeholder: "e.g. \\(OOC:.*?\\) or <tag>(.*?)</tag>",
    onChange: (value) => {
      draft.findRegex = value;
    }
  }));
  const replace = field(card, "replace", "Replace with", "Supports capture groups and HTML");
  const tokens = el("div", { className: "ps-row ps-rx-tokens" });
  replace.before(tokens);
  const replacement = mount(ui.mountTextArea(replace, {
    value: draft.replaceString,
    rows: 2,
    ariaLabel: "Replace with",
    placeholder: "Leave empty to delete matches, or use $1, $& and HTML",
    onChange: (value) => {
      draft.replaceString = value;
    }
  }));
  for (const token of ["$&", "$1", "$2", '""', "<b>", "<i>", "<span>", "<mark>", "<del>"]) {
    const tag = token.startsWith("<") ? token.slice(1, -1) : "";
    const button = el("button", {
      className: tag ? "ps-rx-token ps-rx-tag" : "ps-rx-token",
      text: token,
      attrs: { type: "button", title: token === '""' ? "Clear replacement" : tag ? "Wrap selection or $1" : "Insert " + token },
      onClick: () => {
        const area = replace.querySelector("textarea");
        const value = draft.replaceString;
        const start = area?.selectionStart ?? value.length;
        const end = area?.selectionEnd ?? start;
        const insert = tag ? (tag === "span" ? '<span class="">' : token) + (value.slice(start, end) || "$1") + "</" + tag + ">" : token;
        draft.replaceString = token === '""' ? "" : value.slice(0, start) + insert + value.slice(end);
        replacement.update({ value: draft.replaceString });
        replacement.focus();
        const caret = Math.min(start + insert.length, draft.replaceString.length);
        area?.ownerDocument.defaultView?.requestAnimationFrame?.(() => {
          if (area.isConnected)
            area.setSelectionRange(caret, caret);
        });
      }
    });
    button.addEventListener("mousedown", (ev) => ev.preventDefault());
    tokens.appendChild(button);
  }
  const pair = slot(card, "choices", "ps-setting-pair");
  const flags = field(pair, "flags", "Flags");
  flags.className = "ps-rx-flags";
  const flagControls = new Map;
  for (const [flag, hint] of FLAGS) {
    const target = slot(flags, flag);
    target.title = hint;
    flagControls.set(flag, mount(ui.mountCheckbox(target, {
      label: flag,
      checked: draft.flags.includes(flag),
      onChange: (checked) => {
        const next = new Set(draft.flags);
        if (checked && (flag === "u" || flag === "v")) {
          const other = flag === "u" ? "v" : "u";
          next.delete(other);
          flagControls.get(other)?.update({ checked: false });
        }
        if (checked)
          next.add(flag);
        else
          next.delete(flag);
        draft.flags = FLAGS.map(([key]) => key).filter((key) => next.has(key)).join("");
      }
    })));
  }
  function checks(parent, options, values) {
    parent.className = "ps-row ps-rx-checks";
    for (const [value, label] of options) {
      mount(ui.mountCheckbox(slot(parent, value), {
        label,
        checked: values.has(value),
        onChange: (checked) => {
          if (checked)
            values.add(value);
          else
            values.delete(value);
          showTargets();
        }
      }));
    }
  }
  checks(field(pair, "placement", "Applies to"), PLACEMENTS, draft.placement);
  const more = el("details", { className: "ps-rx-more" }, [el("summary", { text: "All options…" })]);
  card.appendChild(more);
  more.open = draft.expanded;
  more.addEventListener("toggle", () => {
    draft.expanded = more.open;
  });
  checks(field(more, "target", "Target"), TARGETS, draft.targets);
  const depths = slot(more, "depth", "ps-setting-pair");
  for (const key of ["min", "max"]) {
    const label = key === "min" ? "Minimum depth" : "Maximum depth";
    const input = el("input", {
      className: "ps-input",
      attrs: { type: "number", min: "0", placeholder: "No limit", "aria-label": label, value: draft[key] },
      onInput: () => {
        draft[key] = input.value;
      }
    });
    field(depths, key, label).appendChild(input);
  }
  const macros = el("select", {
    className: "ps-select",
    attrs: { "aria-label": "Macro substitution" },
    onChange: () => {
      draft.macros = macros.value;
    }
  }, ["none", "find", "raw", "escaped", "after"].map((value) => el("option", { text: value[0].toUpperCase() + value.slice(1), attrs: { value } })));
  macros.value = draft.macros;
  field(more, "macros", "Macro substitution").appendChild(macros);
  mount(ui.mountCheckbox(slot(more, "run-on-edit"), {
    checked: draft.runOnEdit,
    label: "Run on edit",
    onChange: (value) => {
      draft.runOnEdit = value;
    }
  }));
  mount(ui.mountTextArea(field(more, "trim", "Trim strings", "One per line"), {
    value: draft.trim,
    rows: 2,
    ariaLabel: "Trim strings",
    onChange: (value) => {
      draft.trim = value;
    }
  }));
  mount(ui.mountTextInput(field(more, "description", "Description"), {
    value: draft.description,
    ariaLabel: "Description",
    onChange: (value) => {
      draft.description = value;
    }
  }));
  const error = el("div", { attrs: { role: "alert" } });
  const submit = () => {
    if (!draft.name.trim())
      return "Enter a script name.";
    if (!draft.findRegex.trim())
      return "Enter a pattern in Find.";
    if (!draft.placement.size)
      return "Choose at least one option under Applies to.";
    if (!draft.targets.size)
      return "Choose at least one target under All options.";
    try {
      new RegExp(draft.findRegex, draft.flags);
    } catch (e) {
      return e instanceof Error ? e.message : "Invalid regular expression.";
    }
    const minDepth = draft.min === "" ? null : Number(draft.min);
    const maxDepth = draft.max === "" ? null : Number(draft.max);
    if ([minDepth, maxDepth].some((n) => n !== null && (!Number.isInteger(n) || n < 0)) || minDepth !== null && maxDepth !== null && minDepth > maxDepth) {
      return "Check the depth range under All options.";
    }
    const targets = [...draft.targets];
    save({
      id: draft.id,
      name: draft.name.trim(),
      folder: draft.folder,
      findRegex: draft.findRegex,
      replaceString: draft.replaceString,
      flags: draft.flags,
      placement: [...draft.placement],
      target: targets.length === 1 ? targets[0] : targets,
      minDepth,
      maxDepth,
      trimStrings: draft.trim.split(/\r?\n/).filter(Boolean),
      runOnEdit: draft.runOnEdit,
      substituteMacros: draft.macros,
      disabled: draft.disabled,
      description: draft.description
    });
    return "";
  };
  card.append(error, el("div", { className: "ps-row ps-rx-actions" }, [
    el("button", { text: "Cancel", className: "ps-btn ps-btn-sm", attrs: { type: "button", "data-ps-cancel-regex": "true" }, onClick: cancel }),
    el("button", {
      text: draft.id ? "Save changes" : "Save script",
      className: "ps-btn ps-btn-primary",
      attrs: { type: "button", "data-ps-add-regex": "true" },
      onClick: () => {
        error.textContent = submit();
      }
    })
  ]));
  return () => {
    for (const handle of handles)
      handle.destroy();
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
  let removeTabPreviewStyle = null;
  let activeBoxModal = null;
  const styleDrafts = new Map;
  const regexDrafts = new Map;
  const pendingRegexSaves = new Map;
  let activeRegexDraft = null;
  const finishRegexEdit = (personaId, draft) => {
    const drafts = regexDrafts.get(personaId);
    const key = draft.id ?? "";
    if (drafts?.get(key) === draft)
      drafts.delete(key);
    if (activeRegexDraft === draft)
      activeRegexDraft = null;
  };
  let destroyEditor = null;
  const pendingStyleSaves = new Map;
  let captureStyleDraft = null;
  let saveSequence = 0;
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
    activeRegexDraft = null;
    callbacks.send({
      type: "ps:refresh",
      activeChatId: ctx.getActiveChat()?.chatId ?? null
    });
  }));
  const editorRoots = new Map;
  const editorRenderedPersona = new WeakMap;
  const editorActionMounts = new Map;
  function cleanupPersonaEditorActions(root) {
    const existing = editorActionMounts.get(root);
    if (existing) {
      existing.group.remove();
      editorActionMounts.delete(root);
    }
  }
  function syncPersonaEditorActions(root, personaId) {
    const editorEl = root.closest('[class*="editor" i]');
    const actionsEl = editorEl?.querySelector(':scope > [class*="actions" i]') ?? editorEl?.querySelector('[class*="actions" i]') ?? null;
    if (!actionsEl) {
      cleanupPersonaEditorActions(root);
      return;
    }
    const existing = editorActionMounts.get(root);
    if (existing && existing.actionsEl === actionsEl && existing.personaId === personaId && existing.group.isConnected) {
      return;
    }
    cleanupPersonaEditorActions(root);
    const exportBtn = el("button", {
      className: "ps-editor-action-btn",
      attrs: {
        type: "button",
        title: "Export Persona / Convert to Character Card",
        "aria-label": "Export Persona",
        "data-ps-editor-export": personaId
      },
      onClick: (ev) => {
        ev.stopPropagation();
        const snap = callbacks.getSnapshot();
        const persona = snap?.personas.find((p) => p.id === personaId);
        if (persona)
          callbacks.openExportModal(persona);
      }
    }, [svgIcon(EXPORT_ICON_SVG)]);
    const importBtn = el("button", {
      className: "ps-editor-action-btn",
      attrs: {
        type: "button",
        title: "Import Persona or Character Card",
        "aria-label": "Import Persona or Character Card",
        "data-ps-editor-import": personaId
      },
      onClick: (ev) => {
        ev.stopPropagation();
        callbacks.openImportModal();
      }
    }, [svgIcon(IMPORT_ICON_SVG)]);
    const group = el("span", {
      className: "ps-editor-action-group",
      attrs: {
        "data-spindle-ext": EXTENSION_ID,
        "data-ps-editor-actions": personaId
      }
    }, [exportBtn, importBtn]);
    actionsEl.appendChild(group);
    editorActionMounts.set(root, { group, personaId, actionsEl });
  }
  function renderPersonaEditorIcons(root, personaId) {
    syncPersonaEditorActions(root, personaId);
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
        cleanupPersonaEditorActions(root);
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
    if (removeTabPreviewStyle) {
      removeTabPreviewStyle();
      removeTabPreviewStyle = null;
    }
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
        onClick: () => callbacks.uploads.pick("gallery", persona.id)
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
    section.appendChild(callbacks.uploads.status("gallery", persona.id));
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
        ...editableThumbnail(item, persona.id, callbacks),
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
    const inheritance = avatarInheritanceControl(snapshot, persona.id, chatId, callbacks.send);
    if (inheritance)
      section.appendChild(inheritance);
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
        ...editableThumbnail(alt, persona.id, callbacks, { alternate: true }),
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
    const portrait = cfg.displayMode !== "avatar_only" && cfg.portraitVisible;
    const avatar = cfg.displayMode === "portrait_only" ? "off" : cfg.useAsAvatar ? "live" : "stamp";
    const configCard = el("div", { className: "ps-card" }, [
      el("div", { className: "ps-row" }, [el("label", { text: "Detection mode" }), modeSelect]),
      pillGroup("Use expressions as avatar", "expr-avatar", [
        ["off", "Off"],
        ["stamp", "Per message"],
        ["live", "Live"]
      ], avatar, (value) => {
        callbacks.send({
          type: "ps:expr:update_config",
          personaId: persona.id,
          patch: {
            useAsAvatar: value === "live",
            displayMode: value === "off" ? "portrait_only" : portrait ? "both" : "avatar_only",
            portraitVisible: portrait
          }
        });
      }),
      el("span", { className: "ps-subtitle", text: avatar === "live" ? "Use the current expression on this persona’s messages in this chat." : avatar === "stamp" ? "Each message keeps the expression it was sent with." : "Keep your base or alternate avatar." }),
      togglePills("Floating portrait", "studio-toggle-portrait", portrait, (value) => {
        callbacks.send({
          type: "ps:expr:update_config",
          personaId: persona.id,
          patch: { portraitVisible: value, displayMode: avatar === "off" ? "portrait_only" : value ? "both" : "avatar_only" }
        });
      })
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
    if (portrait) {
      const uiBanner = buildPermissionBanner(snapshot, "ui_panels", "Floating Persona Portrait panel");
      if (uiBanner)
        configCard.appendChild(uiBanner);
    }
    section.appendChild(configCard);
    section.appendChild(el("div", { className: "ps-row" }, [
      el("button", {
        className: "ps-btn ps-btn-primary",
        text: "+ Upload Expressions (Batch)",
        attrs: { type: "button", "data-ps-upload-exprs": "true" },
        onClick: () => callbacks.uploads.pick("expressions", persona.id)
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
    section.appendChild(callbacks.uploads.status("expressions", persona.id));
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
        ...editableThumbnail(expr, persona.id, callbacks),
        el("div", { className: "ps-row" }, [
          chatId && avatar === "live" ? liveExpressionButton(chatId, persona.id, expr.label, snapshot.store.chats[chatId]?.activeExpressionByPersona[persona.id] === expr.label, callbacks.send) : null,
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
  function renderRegexesTab(snapshot, persona, data, container) {
    const chatId = ctx.getActiveChat()?.chatId ?? snapshot.activeChatId;
    const section = el("div", { className: "ps-col", attrs: { "data-ps-tab-content": "regexes" } });
    const permBanner = buildPermissionBanner(snapshot, "regex_scripts", "Syncing persona regexes");
    if (permBanner)
      section.appendChild(permBanner);
    section.appendChild(el("div", { className: "ps-header" }, [
      el("span", {
        className: "ps-subtitle",
        text: `${snapshot.syncedRegexCount} scripts synced to this chat`
      }),
      el("button", {
        className: "ps-btn ps-btn-sm",
        text: "Sync Now",
        attrs: { type: "button" },
        onClick: () => callbacks.send({ type: "ps:regex:sync_now", activeChatId: chatId })
      })
    ]));
    container.appendChild(section);
    const drafts = regexDrafts.get(persona.id) ?? new Map;
    const draft = activeRegexDraft;
    if (draft && drafts.get(draft.id ?? "") === draft) {
      const editor = el("div", { className: "ps-card ps-rx-editor" });
      section.appendChild(editor);
      const folders = [...new Set([
        ...data.regexRules.map((rule) => rule.folder ?? ""),
        ...snapshot.libraryRegexes.map((rule) => rule.folder),
        draft.folder
      ].filter(Boolean))].sort();
      destroyEditor = mountRegexEditor(ctx, editor, draft, folders, (rule) => {
        pendingRegexSaves.set(persona.id, draft);
        callbacks.send({ type: "ps:regex:upsert", personaId: persona.id, activeChatId: chatId, rule });
      }, () => {
        finishRegexEdit(persona.id, draft);
        render(callbacks.getSnapshot(), null);
      });
      return;
    }
    const openEditor = (rule) => {
      const key = rule?.id ?? "";
      activeRegexDraft = drafts.get(key) ?? regexDraft(rule);
      drafts.set(key, activeRegexDraft);
      regexDrafts.set(persona.id, drafts);
      render(callbacks.getSnapshot(), null);
      drawerHandle.root.querySelector(".ps-rx-editor")?.scrollIntoView?.({ block: "nearest" });
    };
    section.appendChild(el("button", {
      className: "ps-btn ps-btn-primary",
      text: drafts.has("") ? "Resume new regex" : "+ New regex",
      attrs: { type: "button", "data-ps-new-regex": "true" },
      onClick: () => openEditor()
    }));
    const importable = snapshot.libraryRegexes.filter((r) => !r.managedByPersonaStudio);
    if (importable.length > 0) {
      const importSel = el("select", { className: "ps-select ps-rx-library", attrs: { "aria-label": "Import from library" } }, importable.map((r) => el("option", {
        text: `${r.name} [${r.scope}/${r.target}]`,
        attrs: { value: r.id }
      })));
      section.appendChild(el("details", {}, [
        el("summary", { className: "ps-subtitle", text: "Import from library" }),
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
      return;
    }
    for (const rule of data.regexRules) {
      section.appendChild(el("div", { className: "ps-card", attrs: { "data-ps-regex-rule": rule.id } }, [
        el("div", { className: "ps-header" }, [
          el("strong", { text: `${rule.disabled ? "[OFF] " : ""}${rule.name}` }),
          el("div", { className: "ps-row" }, [
            el("button", {
              className: "ps-btn ps-btn-sm",
              text: "Edit",
              attrs: { type: "button", "data-ps-edit-regex": rule.id },
              onClick: () => openEditor(rule)
            }),
            el("button", {
              className: rule.disabled ? "ps-btn ps-btn-sm" : "ps-btn ps-btn-sm ps-btn-primary",
              text: rule.disabled ? "Enable" : "Disable",
              attrs: { type: "button" },
              onClick: () => {
                const edit = drafts.get(rule.id);
                if (edit)
                  edit.disabled = !rule.disabled;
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
                drafts.delete(rule.id);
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
  }
  function renderStyleTab(snapshot, persona, data) {
    clearPreviewSignature();
    const cfg = { ...data.messageStyle, ...styleDrafts.get(persona.id) };
    let currentMode = cfg.styleMode;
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
    let enabled = cfg.enabled;
    let forceImportant = cfg.forceImportant;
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
    const readForm = () => ({
      enabled,
      forceImportant,
      styleMode: currentMode,
      css: cssTextarea.value,
      signatureHtml: sigTextarea.value,
      signaturePosition: posSelect.value
    });
    const unsaved = el("span", { className: "ps-subtitle", text: "Unsaved changes", attrs: { role: "status" } });
    const capture = () => {
      const draft = readForm();
      const submitted = pendingStyleSaves.get(persona.id)?.form;
      for (const key of Object.keys(draft)) {
        if (draft[key] === data.messageStyle[key] && (!submitted || draft[key] === submitted[key])) {
          delete draft[key];
        }
      }
      unsaved.hidden = Object.keys(draft).length === 0;
      if (unsaved.hidden)
        styleDrafts.delete(persona.id);
      else
        styleDrafts.set(persona.id, draft);
    };
    captureStyleDraft = capture;
    section.addEventListener("input", capture);
    section.addEventListener("change", capture);
    capture();
    const switchMode = (mode) => {
      if (currentMode === mode)
        return;
      currentMode = mode;
      render(callbacks.getSnapshot(), lastNotice);
    };
    const saveStyle = (overrides = {}) => {
      const form = readForm();
      const id = `${Date.now()}-${++saveSequence}`;
      pendingStyleSaves.set(persona.id, { id, form });
      callbacks.send({
        type: "ps:style:update",
        personaId: persona.id,
        styleSaveId: id,
        patch: { ...form, ...overrides }
      });
    };
    const launchBoxStudio = () => {
      activeBoxModal?.close();
      activeBoxModal = openBoxStudioModal(ctx, {
        persona,
        styleConfig: { ...cfg, ...readForm() },
        activeExpressionLabel: data.expressions[0]?.label ?? null,
        onSave: (boxBuilder) => saveStyle({ enabled: true, styleMode: "box_studio", boxBuilder }),
        onConvertToCss: (boxBuilder, css) => saveStyle({ enabled: true, styleMode: "custom_css", css, boxBuilder }),
        onClosed: () => {
          activeBoxModal = null;
        }
      });
    };
    const modeSwitch = el("div", { className: "ps-mode-switch" }, [
      el("button", {
        className: currentMode === "box_studio" ? "ps-mode-btn ps-active" : "ps-mode-btn",
        attrs: { type: "button", "data-ps-style-mode": "box_studio" },
        onClick: () => switchMode("box_studio")
      }, [svgIcon(BOX_STUDIO_ICON_SVG), "Build Your Own Box"]),
      el("button", {
        className: currentMode === "custom_css" ? "ps-mode-btn ps-active" : "ps-mode-btn",
        attrs: { type: "button", "data-ps-style-mode": "custom_css" },
        onClick: () => switchMode("custom_css")
      }, [svgIcon(STYLE_ICON_SVG), "Custom CSS Override"])
    ]);
    const boxMeta = cfg.boxBuilder;
    const presetInfo = BOX_STUDIO_PRESETS.find((p) => p.id === boxMeta.presetId);
    const boxSummaryCard = el("div", { className: "ps-box-summary" }, [
      el("div", { className: "ps-header" }, [
        el("span", { className: "ps-row" }, [
          el("span", { className: "ps-swatch-pair" }, [
            el("span", {
              className: "ps-swatch-dot",
              attrs: { style: `background:${boxMeta.bodyBgColor}` }
            }),
            el("span", {
              className: "ps-swatch-dot",
              attrs: { style: `background:${boxMeta.dialogueColor}` }
            }),
            el("span", {
              className: "ps-swatch-dot",
              attrs: { style: `background:${boxMeta.frameColor}` }
            })
          ]),
          el("strong", { text: presetInfo ? `Box: ${presetInfo.name}` : "Custom Box Build" })
        ]),
        boxMeta.decoIcon !== "none" ? el("span", { className: "ps-badge" }, [
          svgIcon(renderBoxDecoIconSvg(boxMeta.decoIcon, boxMeta.decoColor, 13)),
          boxMeta.decoIcon
        ]) : null
      ]),
      el("span", {
        className: "ps-subtitle",
        text: `Frame: ${boxMeta.frameStyle.replace(/_/g, " ")} · Avatar: ${boxMeta.avatarPosition.replace(/_/g, " ")} · Corners: ${boxMeta.cornerUniform ? `${boxMeta.cornerRadius}px` : "custom ratio"}`
      }),
      el("div", { className: "ps-row" }, [
        el("button", {
          className: "ps-btn ps-btn-primary",
          attrs: { type: "button", "data-ps-open-box-studio": "true" },
          onClick: launchBoxStudio
        }, [svgIcon(BOX_STUDIO_ICON_SVG), "Open Box Studio"]),
        el("button", {
          className: "ps-btn ps-btn-sm",
          text: "Copy to Custom CSS",
          attrs: { type: "button", "data-ps-style-edit-compiled": "true" },
          onClick: () => saveStyle({ styleMode: "custom_css", css: compileBoxBuilderCss(cfg.boxBuilder) })
        })
      ])
    ]);
    const editorChildren = [
      el("div", { className: "ps-setting-pair" }, [
        togglePills("Custom message style", "style-enabled", enabled, (value) => {
          enabled = value;
          capture();
        }),
        togglePills("Override Lumithemes (!important)", "style-important", forceImportant, (value) => {
          forceImportant = value;
          capture();
        })
      ]),
      modeSwitch
    ];
    if (currentMode === "box_studio") {
      editorChildren.push(boxSummaryCard);
    } else {
      editorChildren.push(el("div", { className: "ps-header" }, [
        el("label", { text: "Custom CSS (automatically scoped ONLY to this persona's user messages):" }),
        el("button", {
          className: "ps-btn ps-btn-sm",
          attrs: { type: "button", "data-ps-open-box-studio": "true" },
          onClick: launchBoxStudio
        }, [svgIcon(BOX_STUDIO_ICON_SVG), "Open Box Studio"])
      ]), cssTextarea);
    }
    editorChildren.push(el("div", { className: "ps-row" }, [
      el("label", { text: "Forum Signature Position:" }),
      posSelect
    ]), el("label", {
      text: "HTML Signature (sanitized with DOMPurify; supports {{persona_name}}, {{persona_title}}, {{expression}}):"
    }), sigTextarea, el("div", { className: "ps-row" }, [
      el("button", {
        className: "ps-btn ps-btn-primary",
        text: "Save Style & Signature",
        attrs: { type: "button", "data-ps-save-style": "true" },
        onClick: () => saveStyle()
      }),
      unsaved
    ]));
    section.appendChild(el("div", { className: "ps-card" }, editorChildren));
    const effectiveRawCss = resolveEffectivePersonaRawCss(cfg);
    const scopedPreview = scopeCssToPersonaUserMessages(effectiveRawCss, persona.id, {
      forceImportant: cfg.forceImportant,
      messageId: "ps-preview"
    });
    if (scopedPreview.css && !snapshot.store.globalStyleKillSwitch) {
      removeTabPreviewStyle = ctx.dom.addStyle(scopedPreview.css);
    }
    const previewSigContainer = el("div", { className: "ps-col" });
    if (cfg.signatureHtml.trim() && !snapshot.store.globalStyleKillSwitch) {
      const renderedSig = renderSignatureHtml(cfg.signatureHtml, {
        personaName: persona.name,
        personaTitle: persona.title,
        expression: data.expressions[0]?.label ?? "neutral"
      });
      if (renderedSig.trim()) {
        previewSignatureInjected = ctx.dom.inject(previewSigContainer, `<div class="ps-sig-slot">${renderedSig}</div>`, "beforeend");
      }
    }
    const previewAvatar = el("div", { className: "ps-preview-avatar" }, [
      persona.imageId ? el("img", { attrs: { src: imageUrlFromId(persona.imageId), alt: persona.name } }) : el("span", { text: (persona.name[0] || "P").toUpperCase() })
    ]);
    const previewBody = el("div", { className: "message-body" }, [
      el("div", {}, [
        el("em", {
          className: "ps-preview-italic",
          text: `*${persona.name} adjusts the collar and steps forward.*`
        })
      ]),
      el("div", {}, [
        el("q", {
          className: "ps-preview-dialogue",
          text: '"Ready when you are — let the scene begin!"'
        })
      ])
    ]);
    const previewInnerKids = [
      el("div", { className: "ps-preview-header" }, [
        el("div", { className: "ps-preview-header-left" }, [
          el("div", { className: "ps-preview-meta" }, [
            el("span", { className: "ps-preview-name", text: persona.name }),
            el("span", { className: "ps-preview-time", text: "#1 · User Message Preview" })
          ])
        ])
      ])
    ];
    if (cfg.signaturePosition === "message_body_before") {
      previewInnerKids.push(previewSigContainer, previewBody);
    } else {
      previewInnerKids.push(previewBody, previewSigContainer);
    }
    section.appendChild(el("div", { className: "ps-card" }, [
      el("strong", {
        text: currentMode === "box_studio" ? "Live Preview — Box Studio (User Message Only)" : "Live Preview (User Message Only)"
      }),
      el("div", {
        className: "ps-preview-bubble",
        attrs: {
          "data-message-id": "ps-preview",
          "data-part": "user",
          "data-persona-studio-persona": persona.id
        }
      }, [previewAvatar, el("div", { className: "ps-preview-inner" }, previewInnerKids)]),
      scopedPreview.warnings.length > 0 ? el("div", {
        className: "ps-banner-warn",
        text: `CSS sanitizer notice: ${scopedPreview.warnings.join(" ")}`
      }) : null
    ]));
    return section;
  }
  function render(snapshot, statusNotice, save) {
    destroyEditor?.();
    destroyEditor = null;
    captureStyleDraft?.();
    captureStyleDraft = null;
    let savedPersonaId;
    if (save) {
      for (const [personaId, pending] of pendingStyleSaves) {
        if (pending.id !== save.id)
          continue;
        pendingStyleSaves.delete(personaId);
        if (!save.ok)
          break;
        savedPersonaId = personaId;
        const draft = styleDrafts.get(personaId);
        if (!draft)
          break;
        for (const key of Object.keys(draft)) {
          if (draft[key] === pending.form[key])
            delete draft[key];
        }
        if (!Object.keys(draft).length)
          styleDrafts.delete(personaId);
        break;
      }
    }
    if (statusNotice !== undefined)
      lastNotice = save?.ok ? null : statusNotice;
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
        activeRegexDraft = null;
        render(callbacks.getSnapshot(), lastNotice);
      }
    }, snapshot.personas.map((p) => el("option", {
      text: `${p.name}${p.id === snapshot.activePersonaId ? " (Active)" : ""}`,
      attrs: { value: p.id }
    })));
    if (persona)
      personaSelect.value = persona.id;
    const headerActions = el("div", { className: "ps-row" }, [
      snapshot.personas.length > 0 ? personaSelect : null,
      persona ? el("button", {
        className: "ps-btn ps-btn-icon",
        attrs: {
          type: "button",
          title: "Export Persona / Convert to Character Card",
          "aria-label": "Export Persona",
          "data-ps-drawer-export": persona.id
        },
        onClick: () => callbacks.openExportModal(persona)
      }, [svgIcon(EXPORT_ICON_SVG)]) : null,
      el("button", {
        className: "ps-btn ps-btn-icon",
        attrs: {
          type: "button",
          title: "Import Persona or Character Card",
          "aria-label": "Import Persona or Character Card",
          "data-ps-drawer-import": "true"
        },
        onClick: () => callbacks.openImportModal()
      }, [svgIcon(IMPORT_ICON_SVG)])
    ]);
    container.appendChild(el("div", { className: "ps-header" }, [
      el("h2", { className: "ps-title" }, [
        svgIcon(STUDIO_ICON_SVG),
        el("span", { text: "Persona Studio" })
      ]),
      headerActions
    ]));
    if (savedPersonaId && savedPersonaId === persona?.id && statusNotice && !styleDrafts.has(savedPersonaId)) {
      const receipt = el("div", { className: "ps-badge", text: statusNotice });
      container.appendChild(receipt);
      container.addEventListener("input", () => receipt.remove(), { once: true });
    } else if (lastNotice) {
      container.appendChild(el("div", { className: "ps-badge", text: lastNotice }));
    }
    const personasPermBanner = buildPermissionBanner(snapshot, "personas", "Persona Studio");
    if (personasPermBanner) {
      container.appendChild(personasPermBanner);
    }
    if (!persona) {
      container.appendChild(el("div", {
        className: "ps-empty",
        text: "No personas found yet. Create a persona in Lumiverse's Personas tab first, or import one above."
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
        activeRegexDraft = null;
        render(callbacks.getSnapshot(), lastNotice);
      }
    }, [svgIcon(t.iconSvg)])));
    container.appendChild(tabBar);
    const pData = snapshot.store.personas[persona.id] ?? createEmptyPersonaData();
    root.appendChild(container);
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
        renderRegexesTab(snapshot, persona, pData, container);
        break;
      case "style":
        container.appendChild(renderStyleTab(snapshot, persona, pData));
        break;
    }
    for (const [eRoot, pId] of [...editorRoots]) {
      renderPersonaEditorIcons(eRoot, pId);
    }
  }
  function focusPersonaTab(personaId, tab) {
    selectedPersonaId = personaId;
    activeTab = tab;
    activeRegexDraft = null;
    drawerHandle.activate();
    render(callbacks.getSnapshot(), lastNotice);
  }
  function destroy() {
    destroyEditor?.();
    regexDrafts.clear();
    pendingRegexSaves.clear();
    captureStyleDraft = null;
    styleDrafts.clear();
    pendingStyleSaves.clear();
    activeBoxModal?.close();
    activeBoxModal = null;
    clearPreviewSignature();
    for (const root of [...editorActionMounts.keys()]) {
      cleanupPersonaEditorActions(root);
    }
    for (const dispose of disposers.splice(0)) {
      dispose();
    }
    editorRoots.clear();
    drawerHandle.destroy();
  }
  return {
    render,
    regexSaved: (personaId) => {
      const draft = pendingRegexSaves.get(personaId);
      if (draft)
        finishRegexEdit(personaId, draft);
      pendingRegexSaves.delete(personaId);
    },
    focusPersonaTab,
    destroy
  };
}

// src/frontend/image-uploads.ts
function createImageUploads(ctx) {
  let pending = null;
  let stopped = false;
  let busy = false;
  let sequence = 0;
  let status = "";
  let destination;
  let owner;
  const outputs = new Map;
  function report(message) {
    status = message;
    for (const [node, target] of outputs) {
      if (!node.isConnected)
        outputs.delete(node);
      else
        node.textContent = target.kind === destination && target.persona === owner ? status : "";
    }
  }
  function transfer(part) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish("No response from Lumiverse."), 60000);
      function finish(error) {
        clearTimeout(timer);
        pending = null;
        if (error)
          reject(new Error(error));
        else
          resolve();
      }
      pending = { id: part.transferId, index: part.index, finish };
      try {
        ctx.sendToBackend(part);
      } catch (err) {
        finish(String(err));
      }
    });
  }
  async function pick(kind, personaId) {
    if (stopped)
      return;
    if (busy) {
      for (const [node, target] of outputs) {
        if (target.kind === kind && target.persona === personaId)
          node.textContent = "An upload is already in progress.";
      }
      return;
    }
    busy = true;
    destination = kind;
    owner = personaId;
    report("");
    try {
      const files = await ctx.uploads.pickFile({ accept: ["image/*"], multiple: true });
      if (!files.length || stopped)
        return;
      const failed = [];
      let saved = 0;
      for (const [i, file] of files.entries()) {
        if (stopped)
          return;
        report(`Uploading ${i + 1} of ${files.length} · ${file.name}`);
        try {
          if (!file.bytes.length)
            throw new Error("Empty file.");
          const url = uint8ArrayToDataUrl(file.bytes, file.mimeType);
          const transferId = `${Date.now()}-${++sequence}`;
          for (let offset = 0;offset < url.length; offset += UPLOAD_PART_CHARS) {
            if (stopped)
              return;
            await transfer({
              type: "ps:upload:part",
              transferId,
              personaId,
              destination: kind,
              filename: file.name,
              data: url.slice(offset, offset + UPLOAD_PART_CHARS),
              index: offset / UPLOAD_PART_CHARS,
              last: offset + UPLOAD_PART_CHARS >= url.length
            });
          }
          saved++;
        } catch (err) {
          failed.push(`${file.name} (${err instanceof Error ? err.message : String(err)})`);
        }
      }
      if (stopped)
        return;
      report(`Uploaded ${saved} of ${files.length}.` + (failed.length ? " Failed: " + failed.join(", ") : ""));
      ctx.sendToBackend({ type: "ps:refresh", activeChatId: ctx.getActiveChat()?.chatId ?? null });
    } catch (err) {
      if (!stopped)
        report(`Upload failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      busy = false;
    }
  }
  return {
    pick,
    status(kind, persona) {
      for (const node2 of outputs.keys())
        if (!node2.isConnected)
          outputs.delete(node2);
      const node = el("div", {
        className: "ps-upload-status",
        attrs: { role: "status" },
        text: kind === destination && persona === owner ? status : ""
      });
      outputs.set(node, { kind, persona });
      return node;
    },
    acknowledge(message) {
      if (pending?.id === message.transferId && pending.index === message.index)
        pending.finish(message.error);
    },
    destroy() {
      stopped = true;
      pending?.finish("Extension closed.");
      outputs.clear();
    }
  };
}

// src/frontend.ts
function setup(ctx) {
  let latestSnapshot = null;
  const modelsByConnection = new Map;
  const disposers = [];
  const removeBaseStyle = ctx.dom.addStyle(PERSONA_STUDIO_CSS);
  disposers.push(removeBaseStyle);
  const send = (msg) => {
    ctx.sendToBackend(msg);
  };
  let studioPanel = null;
  const uploads = createImageUploads(ctx);
  disposers.push(uploads.destroy);
  const portability = createPortabilityController(ctx, {
    getSnapshot: () => latestSnapshot,
    send
  });
  const addonFoldersEnhancer = createAddonFoldersEnhancer(ctx, {
    getSnapshot: () => latestSnapshot,
    send,
    openStudio: (personaId, tab) => {
      studioPanel?.focusPersonaTab(personaId, tab);
    }
  });
  const chatIntegration = createChatIntegration(ctx, {
    uploads,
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
    uploads,
    getSnapshot: () => latestSnapshot,
    getModelsForConnection: (connectionId) => modelsByConnection.get(connectionId) ?? [],
    send,
    openGalleryModal: (personaId) => {
      chatIntegration.openGalleryAndAvatarModal(personaId);
    },
    openExportModal: (persona) => {
      portability.openExportModal(persona);
    },
    openImportModal: () => {
      portability.openImportModal();
    }
  });
  const applySnapshot = (snapshot, notice, styleSaveId) => {
    latestSnapshot = snapshot;
    chatIntegration.syncFromSnapshot(snapshot);
    studioPanel?.render(snapshot, notice, styleSaveId ? { id: styleSaveId, ok: true } : undefined);
    addonFoldersEnhancer.syncFromSnapshot(snapshot);
    portability.handleSnapshotNotice(notice);
  };
  disposers.push(ctx.onBackendMessage((raw) => {
    if (!isBackendMessage(raw))
      return;
    switch (raw.type) {
      case "ps:upload:ack":
        uploads.acknowledge(raw);
        break;
      case "ps:export:start":
        portability.handleExportStart(raw);
        break;
      case "ps:export:part":
        portability.handleExportPart(raw);
        break;
      case "ps:import:ack":
        portability.handleImportAck(raw);
        break;
      case "ps:characters":
        portability.handleCharactersList(raw.characters);
        break;
      case "ps:snapshot":
        if (raw.regexSavedFor)
          studioPanel?.regexSaved(raw.regexSavedFor);
        applySnapshot(raw.snapshot, raw.notice, raw.styleSaveId);
        break;
      case "ps:models":
        modelsByConnection.set(raw.connectionId, raw.models);
        if (latestSnapshot) {
          studioPanel?.render(latestSnapshot);
        }
        break;
      case "ps:toast":
        if (latestSnapshot) {
          studioPanel?.render(latestSnapshot, raw.message);
        }
        break;
      case "ps:error":
        portability.handleError(raw.action, raw.message);
        if (latestSnapshot) {
          studioPanel?.render(latestSnapshot, `Error (${raw.action}): ${raw.message}`, raw.styleSaveId ? { id: raw.styleSaveId, ok: false } : undefined);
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
    portability.destroy();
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
