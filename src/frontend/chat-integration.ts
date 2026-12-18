import type {
  SpindleFloatWidgetHandle,
  SpindleFrontendContext,
  SpindleInputBarActionHandle,
  SpindleModalHandle,
} from "lumiverse-spindle-types";
import { resolveEffectivePersonaRawCss } from "../shared/box-studio";
import type { ImageUploads } from "./image-uploads";
import { editableThumbnail } from "./rename-image";
import { addPortraitCorners, initialPortraitSize } from "./portrait-resize";
import {
  renderSignatureHtml,
  scopeCssToPersonaUserMessages,
} from "../shared/css-scoper";
import {
  imageUrlFromId,
  resolveEffectiveAltAvatar,
  resolveEffectiveExpression,
  type FrontendToBackendMessage,
  type PersonaStudioSnapshot,
  type PersonaSummary,
  type SignaturePosition,
} from "../shared/types";
import {
  avatarInheritanceControl,
  extractPersonaIdFromAvatarUrl,
  liveExpressionButton,
  el,
  registerHostDomDecorator,
  registerHostIntent,
  resolvePersonaIdFromPreviewDetail,
  svgIcon,
  uint8ArrayToDataUrl,
} from "./helpers";
import {
  AVATAR_SWAP_ICON_SVG,
  EXPRESSION_ICON_SVG,
  GALLERY_STACK_ICON_SVG,
  STAR_FILLED_ICON_SVG,
  STAR_ICON_SVG,
  UPLOAD_ICON_SVG,
} from "./styles";

export type StudioTabId =
  | "gallery"
  | "avatars"
  | "expressions"
  | "folders"
  | "regexes"
  | "style";

export interface ChatIntegrationCallbacks {
  uploads: ImageUploads;
  getSnapshot: () => PersonaStudioSnapshot | null;
  send: (msg: FrontendToBackendMessage) => void;
  openStudio: (personaId: string, tab: StudioTabId) => void;
  onComposerMounted?: (anchorOrRoot: Element | null) => void;
}

export interface ChatIntegrationController {
  syncFromSnapshot: (snapshot: PersonaStudioSnapshot | null) => void;
  openGalleryAndAvatarModal: (personaId: string) => void;
  openQuickComposerModal: () => void;
  destroy: () => void;
}

const SIGNATURE_MOUNTS: SignaturePosition[] = [
  "message_body_before",
  "message_body_after",
  "message_footer",
];

function getActiveChatId(ctx: SpindleFrontendContext, snapshot: PersonaStudioSnapshot | null): string | null {
  return ctx.getActiveChat()?.chatId ?? snapshot?.activeChatId ?? null;
}

function findPersonaSummary(
  snapshot: PersonaStudioSnapshot | null,
  personaId: string | null,
): PersonaSummary | null {
  if (!snapshot || !personaId) return null;
  return snapshot.personas.find((p) => p.id === personaId) ?? null;
}

export function createChatIntegration(
  ctx: SpindleFrontendContext,
  callbacks: ChatIntegrationCallbacks,
): ChatIntegrationController {
  const disposers: Array<() => void> = [];
  const headerRoots = new Set<HTMLElement>();
  const headerSignatures = new WeakMap<HTMLElement, string>();
  const signatureRoots = new Map<HTMLElement, SignaturePosition>();
  const signatureFingerprints = new WeakMap<HTMLElement, string>();
  const signatureInjectedByRoot = new Map<HTMLElement, Element>();
  const composerRoots = new Set<HTMLElement>();
  const composerButtonByRoot = new WeakMap<HTMLElement, HTMLButtonElement>();
  const composerSignatures = new WeakMap<HTMLElement, string>();
  let lastCustomCssString = "";

  let removeCustomCssStyle: (() => void) | null = null;
  let floatPortrait: SpindleFloatWidgetHandle | null = null;
  let portraitOwner: string | null = null;
  let floatPortraitDragUnsub: (() => void) | null = null;
  let activeModal: SpindleModalHandle | null = null;
  let activeModalKind:
    | { kind: "gallery-avatar"; personaId: string }
    | { kind: "quick-composer" }
    | null = null;
  let inputActionHandle: SpindleInputBarActionHandle | null = null;

  function closeActiveModal(): void {
    if (activeModal) {
      const m = activeModal;
      activeModal = null;
      activeModalKind = null;
      m.dismiss();
    }
  }

  function destroyFloatPortrait(): void {
    portraitOwner = null;
    if (floatPortraitDragUnsub) {
      floatPortraitDragUnsub();
      floatPortraitDragUnsub = null;
    }
    if (floatPortrait) {
      try {
        floatPortrait.destroy();
      } catch {
        // Host may have already destroyed it on ui_panels revoke
      }
      floatPortrait = null;
    }
  }

  // -------------------------------------------------------------------------
  // 1. Dynamic Scoped User-Message Custom CSS
  // -------------------------------------------------------------------------
  function syncCustomCss(snapshot: PersonaStudioSnapshot | null): void {
    let nextCss = "";
    if (snapshot && !snapshot.store.globalStyleKillSwitch) {
      const blocks: string[] = [];
      for (const [personaId, pData] of Object.entries(snapshot.store.personas)) {
        const styleCfg = pData.messageStyle;
        const effectiveRawCss = resolveEffectivePersonaRawCss(styleCfg);
        if (!styleCfg.enabled || !effectiveRawCss.trim()) continue;
        const scoped = scopeCssToPersonaUserMessages(effectiveRawCss, personaId, {
          forceImportant: styleCfg.forceImportant,
        });
        if (scoped.css) {
          blocks.push(scoped.css);
        }
      }
      nextCss = blocks.join("\n");
    }

    if (nextCss === lastCustomCssString) return;
    lastCustomCssString = nextCss;

    if (removeCustomCssStyle) {
      removeCustomCssStyle();
      removeCustomCssStyle = null;
    }
    if (nextCss) {
      removeCustomCssStyle = ctx.dom.addStyle(nextCss);
    }
  }

  // -------------------------------------------------------------------------
  // 2. Per-User-Message Persona Stamp + Avatar Swap + HTML Forum Signature
  // -------------------------------------------------------------------------
  function resolveMessagePersonaContext(
    bubble: Element,
    snapshot: PersonaStudioSnapshot | null,
  ): {
    messageId: string;
    personaId: string | null;
    persona: PersonaSummary | null;
    expressionLabel: string | null;
    avatarImageId: string | null;
  } | null {
    if (bubble.getAttribute("data-part") !== "user") return null;
    const messageId = bubble.getAttribute("data-message-id") ?? "";
    if (!messageId) return null;

    const chatId = getActiveChatId(ctx, snapshot);
    const chatState = chatId && snapshot ? snapshot.store.chats[chatId] : undefined;
    const stamp = chatState?.messageVisuals[messageId];
    const avatar = bubble.querySelector('[class*="avatar" i] img, img[class*="avatar" i]');
    const original = avatar?.getAttribute("src") ?? "";
    const personaId = snapshot ? stamp?.personaId ?? bubble.getAttribute("data-persona-id")
      ?? extractPersonaIdFromAvatarUrl(original) ?? snapshot.activePersonaId : null;
    const persona = findPersonaSummary(snapshot, personaId);
    const pData = personaId && snapshot ? snapshot.store.personas[personaId] : undefined;

    let avatarImageId: string | null = null;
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
      if (activeAlt) avatarImageId = activeAlt.imageId;
    }

    const expressionLabel = live ? current?.label ?? null : stamp?.expressionLabel ?? current?.label ?? null;

    return {
      messageId,
      personaId,
      persona,
      expressionLabel,
      avatarImageId,
    };
  }

  function applyUserMessageHeader(root: HTMLElement, snapshot: PersonaStudioSnapshot | null): void {
    const bubble = root.closest("[data-message-id]");
    if (!bubble) return;
    if (bubble.getAttribute("data-part") !== "user") return;

    const info = resolveMessagePersonaContext(bubble, snapshot);
    if (!info) return;

    const pData = info.personaId && snapshot ? snapshot.store.personas[info.personaId] : undefined;
    const showBadge =
      Boolean(info.expressionLabel)
      && Boolean(pData)
      && pData?.expressionConfig.displayMode !== "portrait_only";
    const targetSrc = info.avatarImageId ? imageUrlFromId(info.avatarImageId) : null;

    const badgeName = showBadge
      ? pData?.expressions.find(e => e.label === info.expressionLabel)?.displayName ?? info.expressionLabel
      : "";
    const nextSig = `${info.personaId ?? ""}|${targetSrc ?? ""}|${showBadge ? info.expressionLabel : ""}|${badgeName}`;

    if (info.personaId) {
      if (bubble.getAttribute("data-persona-studio-persona") !== info.personaId) {
        bubble.setAttribute("data-persona-studio-persona", info.personaId);
      }
    } else if (bubble.hasAttribute("data-persona-studio-persona")) {
      bubble.removeAttribute("data-persona-studio-persona");
    }

    // LazyImage owns src, its decode lifecycle and its loading indicator. Only
    // change the painted image so a host refresh never restarts that request.
    const replacement = targetSrc ? `url("${targetSrc}")` : "";
    for (const img of Array.from(bubble.querySelectorAll("img"))) {
      if (
        img.closest("[data-spindle-ext]")
        || img.closest(".message-body")
        || img.closest(".ps-sig-slot")
        || img.closest('[class*="markdown" i]')
        || img.closest('[class*="messageText" i]')
        || img.closest('[class*="messageBody" i]')
      ) {
        continue;
      }
      const avatar = img.closest('[class*="avatar" i]');
      const kind = avatar && /avatarBg/i.test(avatar.className) ? "background" : "main";
      if (replacement && (avatar || /\/api\/v1\/personas\//i.test(img.getAttribute("src") ?? ""))) {
        if (img.style.getPropertyValue("--ps-avatar-image") !== replacement) {
          img.style.setProperty("--ps-avatar-image", replacement);
        }
        if (img.dataset.psAvatar !== kind) img.dataset.psAvatar = kind;
      } else if (img.hasAttribute("data-ps-avatar")) {
        img.removeAttribute("data-ps-avatar");
        img.style.removeProperty("--ps-avatar-image");
      }
    }

    // Lumiverse can replace avatar nodes without changing the message or its badge.
    if (headerSignatures.get(root) === nextSig) return;
    headerSignatures.set(root, nextSig);
    // Optional tiny expression label indicator on the user message when expression is stamped
    if (showBadge && info.expressionLabel && badgeName) {
      const existingBadge = root.querySelector("[data-ps-msg-expression]") as HTMLElement | null;
      if (existingBadge) {
        existingBadge.textContent = badgeName;
        existingBadge.setAttribute("data-ps-msg-expression", info.expressionLabel);
      } else {
        root.innerHTML = "";
        root.appendChild(
          el("span", {
            className: "ps-badge",
            text: badgeName,
            attrs: { "data-ps-msg-expression": info.expressionLabel },
          }),
        );
      }
    } else if (root.childNodes.length > 0) {
      root.innerHTML = "";
    }
  }

  function applyUserMessageSignature(
    root: HTMLElement,
    mount: SignaturePosition,
    snapshot: PersonaStudioSnapshot | null,
  ): void {
    const bubble = root.closest("[data-message-id]");
    if (!bubble || bubble.getAttribute("data-part") !== "user") return;

    let rendered = "";
    let personaIdForSlot = "";
    if (snapshot && !snapshot.store.globalStyleKillSwitch) {
      const info = resolveMessagePersonaContext(bubble, snapshot);
      if (info?.personaId) {
        const pData = snapshot.store.personas[info.personaId];
        const styleCfg = pData?.messageStyle;
        if (
          styleCfg
          && styleCfg.enabled
          && styleCfg.signaturePosition === mount
          && styleCfg.signatureHtml.trim()
        ) {
          rendered = renderSignatureHtml(styleCfg.signatureHtml, {
            personaName: info.persona?.name ?? "User",
            personaTitle: info.persona?.title ?? "",
            expression: info.expressionLabel ?? "",
            timestamp: "",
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

    if (!rendered || !personaIdForSlot) return;

    const wrapper = ctx.dom.inject(
      root,
      `<div class="ps-sig-slot" data-ps-signature-persona="${personaIdForSlot}">${rendered}</div>`,
      "beforeend",
    );
    signatureInjectedByRoot.set(root, wrapper);
  }

  // -------------------------------------------------------------------------
  // 3. Composer Expression & Avatar Picker Icon Button (`chat_input_tools_left`)
  // -------------------------------------------------------------------------
  function renderComposerButton(root: HTMLElement, snapshot: PersonaStudioSnapshot | null): void {
    const chatId = getActiveChatId(ctx, snapshot);
    const personaId = snapshot?.activePersonaId ?? null;
    const pData = personaId && snapshot ? snapshot.store.personas[personaId] : undefined;
    const chatState = chatId && snapshot ? snapshot.store.chats[chatId] : undefined;

    const queuedLabel = personaId ? (chatState?.queuedNextExpressionByPersona[personaId] ?? null) : null;
    const activeExpr =
      snapshot && personaId ? resolveEffectiveExpression(snapshot.store, personaId, chatId) : null;
    const queuedExpr =
      queuedLabel && pData
        ? pData.expressions.find((e) => e.label.toLowerCase() === queuedLabel.toLowerCase()) ?? null
        : null;

    const displayExpr = queuedExpr ?? activeExpr;
    const nextSig = `${queuedLabel ?? ""}|${displayExpr?.imageId ?? ""}|${displayExpr?.displayName ?? displayExpr?.label ?? ""}`;

    // Keep the exact same <button> DOM element alive across Lumiverse MutationObserver
    // `update()` ticks so desktop mouse clicks (mousedown -> mouseup -> click) are NEVER dropped!
    let btn = composerButtonByRoot.get(root);
    if (!btn || !root.contains(btn)) {
      root.innerHTML = "";
      btn = el("button", {
        className: "ps-composer-btn",
        attrs: {
          type: "button",
          "data-ps-composer-btn": "true",
          "aria-label": "Persona Expression & Avatar",
        },
        onClick: (ev) => {
          ev.stopPropagation();
          openQuickComposerModal();
        },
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
    const tooltip = queuedLabel
      ? `Next expression: ${queuedExpr?.displayName ?? queuedLabel}`
      : activeExpr
        ? `Persona expression: ${activeExpr.displayName ?? activeExpr.label}`
        : "Persona expression & avatar";
    btn.setAttribute("title", tooltip);
    btn.setAttribute("aria-label", tooltip);
    if (queuedLabel) {
      btn.setAttribute("data-ps-queued-expression", queuedLabel);
    } else {
      btn.removeAttribute("data-ps-queued-expression");
    }

    btn.innerHTML = "";
    if (displayExpr && queuedLabel) {
      btn.appendChild(
        el("img", {
          className: "ps-composer-thumb",
          attrs: { src: imageUrlFromId(displayExpr.imageId), alt: displayExpr.displayName ?? displayExpr.label },
        }),
      );
      btn.appendChild(el("span", { className: "ps-composer-dot" }));
    } else {
      btn.appendChild(svgIcon(EXPRESSION_ICON_SVG));
      if (queuedLabel) {
        btn.appendChild(el("span", { className: "ps-composer-dot" }));
      }
    }
  }

  // -------------------------------------------------------------------------
  // 4. Floating Persona Sprite Portrait (`ui_panels` gated, graceful degrade)
  // -------------------------------------------------------------------------
  function syncFloatPortrait(snapshot: PersonaStudioSnapshot | null): void {
    const canFloat = Boolean(snapshot?.grantedPermissions.includes("ui_panels"));
    const personaId = snapshot?.activePersonaId ?? null;
    const pData = personaId && snapshot ? snapshot.store.personas[personaId] : undefined;
    const chatId = getActiveChatId(ctx, snapshot);

    const shouldShow =
      canFloat
      && Boolean(personaId)
      && Boolean(pData)
      && (pData?.expressions.length ?? 0) > 0
      && pData?.expressionConfig.displayMode !== "avatar_only"
      && pData?.expressionConfig.portraitVisible === true;

    if (!shouldShow || !snapshot || !personaId || !pData) {
      destroyFloatPortrait();
      return;
    }

    if (portraitOwner !== personaId) destroyFloatPortrait();
    if (!floatPortrait) {
      try {
        const size = initialPortraitSize(ctx, pData.expressionConfig.portraitSize);
        floatPortrait = ctx.ui.createFloatWidget({
          ...size,
          chromeless: true,
          initialPosition: pData.expressionConfig.portraitPosition,
          touchScrollMode: "guarded",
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
            patch: { portraitPosition: { x: Math.round(pos.x), y: Math.round(pos.y) } },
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
        if (chatId) callbacks.send({ type: "ps:expr:set_active", chatId, personaId, label: picker.value });
      },
    }, pData.expressions.map(expr =>
      el("option", { text: expr.displayName ?? expr.label, attrs: { value: expr.label } })));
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
              patch: { portraitVisible: false },
            });
          },
        }),
      ]),
      el("img", {
        className: "ps-portrait-img",
        attrs: {
          src: imageUrlFromId(activeExpr.imageId),
          alt: activeExpr.displayName ?? activeExpr.label,
          draggable: "false",
          "data-ps-portrait-label": activeExpr.label,
        },
      }),
      picker,
    ]);
    const previous = root.querySelector(".ps-portrait");
    if (previous) previous.replaceWith(container);
    else root.prepend(container);
  }

  // -------------------------------------------------------------------------
  // 5. Modals: Persona Gallery + Quick Alt-Avatar Switcher & Composer Picker
  // -------------------------------------------------------------------------
  function renderGalleryAndAvatarModalBody(root: HTMLElement, personaId: string): void {
    const snapshot = callbacks.getSnapshot();
    const persona = findPersonaSummary(snapshot, personaId);
    const pData = snapshot?.store.personas[personaId];
    const chatId = getActiveChatId(ctx, snapshot);
    const activeAlt = snapshot ? resolveEffectiveAltAvatar(snapshot.store, personaId, chatId) : null;
    const canUpload = Boolean(snapshot?.grantedPermissions.includes("images"));

    root.innerHTML = "";
    const wrap = el("div", { className: "ps-root", attrs: { "data-ps-modal": "gallery-avatar", "data-persona-id": personaId } });

    // Top bar
    wrap.appendChild(
      el("div", { className: "ps-header" }, [
        el("div", { className: "ps-col" }, [
          el("h3", { className: "ps-title" }, [
            svgIcon(GALLERY_STACK_ICON_SVG),
            el("span", { text: persona?.name ?? "Persona" }),
          ]),
          el("p", {
            className: "ps-subtitle",
            text: activeAlt ? `Active avatar: ${activeAlt.label}` : "Base Persona Avatar",
          }),
        ]),
        el("div", { className: "ps-row" }, [
          el(
            "button",
            {
              className: "ps-btn ps-btn-sm",
              attrs: { type: "button", title: "Open Persona Studio" },
              onClick: () => {
                closeActiveModal();
                callbacks.openStudio(personaId, "gallery");
              },
            },
            [svgIcon(AVATAR_SWAP_ICON_SVG), el("span", { text: "Studio" })],
          ),
        ]),
      ]),
    );

    // Quick Alternate Avatar switcher (direct in-chat switching without creating add-ons!)
    const altSection = el("div", { className: "ps-card" }, [
      el("div", { className: "ps-header" }, [
        el("strong", { className: "ps-title" }, [
          svgIcon(AVATAR_SWAP_ICON_SVG),
          el("span", { text: "Avatars" }),
        ]),
        canUpload
          ? el(
              "button",
              {
                className: "ps-btn ps-btn-sm ps-btn-primary",
                attrs: {
                  type: "button",
                  title: "Upload Alternate Avatar",
                  "data-ps-modal-upload-avatar": "true",
                },
                onClick: async () => {
                  const picked = await ctx.uploads.pickFile({ accept: ["image/*"], multiple: false });
                  if (picked.length === 0) return;
                  const file = picked[0];
                  callbacks.send({
                    type: "ps:avatar:upload",
                    personaId,
                    dataUrl: uint8ArrayToDataUrl(file.bytes, file.mimeType),
                    filename: file.name,
                    activateInChatId: chatId,
                  });
                },
              },
              [svgIcon(UPLOAD_ICON_SVG), el("span", { text: "Upload" })],
            )
          : el("span", { className: "ps-subtitle", text: 'Grant "images" to upload' }),
      ]),
    ]);

    const inheritance = snapshot && avatarInheritanceControl(snapshot, personaId, chatId, callbacks.send);
    if (inheritance) altSection.appendChild(inheritance);
    const altGrid = el("div", { className: "ps-grid" });
    // Base avatar card
    altGrid.appendChild(
      el(
        "div",
        {
          className: !activeAlt ? "ps-thumb-card ps-selected" : "ps-thumb-card",
          attrs: { "data-ps-avatar-card": "base" },
        },
        [
          el("img", {
            className: "ps-thumb-img",
            attrs: {
              src: persona?.imageId
                ? imageUrlFromId(persona.imageId)
                : `/api/v1/personas/${encodeURIComponent(personaId)}/avatar`,
              alt: "Base Avatar",
            },
          }),
          el("span", { text: "Base Avatar" }),
          chatId
            ? el("button", {
                className: "ps-btn ps-btn-sm",
                text: "Use in Chat",
                attrs: { type: "button", "data-ps-use-base-avatar": "true" },
                onClick: () => {
                  callbacks.send({
                    type: "ps:avatar:set_chat_active",
                    chatId,
                    personaId,
                    avatarId: null,
                  });
                },
              })
            : null,
        ],
      ),
    );

    for (const alt of pData?.altAvatars ?? []) {
      const isSelected = activeAlt?.id === alt.id;
      altGrid.appendChild(
        el(
          "div",
          {
            className: isSelected ? "ps-thumb-card ps-selected" : "ps-thumb-card",
            attrs: { "data-ps-avatar-card": alt.id },
          },
          [
            ...editableThumbnail(alt, personaId, callbacks, { alternate: true }),
            el("div", { className: "ps-row" }, [
              chatId
                ? el("button", {
                    className: "ps-btn ps-btn-sm ps-btn-primary",
                    text: "This Chat",
                    attrs: { type: "button", "data-ps-use-chat-avatar": alt.id },
                    onClick: () => {
                      callbacks.send({
                        type: "ps:avatar:set_chat_active",
                        chatId,
                        personaId,
                        avatarId: alt.id,
                      });
                    },
                  })
                : null,
              el("button", {
                className: "ps-btn ps-btn-sm",
                text: pData?.defaultAltAvatarId === alt.id ? "Default" : "Set Default",
                attrs: { type: "button", "data-ps-set-default-avatar": alt.id },
                onClick: () => {
                  callbacks.send({
                    type: "ps:avatar:set_default",
                    personaId,
                    avatarId: pData?.defaultAltAvatarId === alt.id ? null : alt.id,
                  });
                },
              }),
            ]),
          ],
        ),
      );
    }
    altSection.appendChild(altGrid);
    wrap.appendChild(altSection);

    // Dedicated Persona Image Gallery
    const gallerySection = el("div", { className: "ps-card" }, [
      el("div", { className: "ps-header" }, [
        el("strong", { className: "ps-title" }, [
          svgIcon(GALLERY_STACK_ICON_SVG),
          el("span", { text: `Gallery (${pData?.gallery.length ?? 0})` }),
        ]),
        canUpload
          ? el(
              "button",
              {
                className: "ps-btn ps-btn-sm ps-btn-primary",
                attrs: {
                  type: "button",
                  title: "Add Gallery Images",
                  "data-ps-modal-upload-gallery": "true",
                },
                onClick: () => callbacks.uploads.pick("gallery", personaId),
              },
              [svgIcon(UPLOAD_ICON_SVG), el("span", { text: "Add" })],
            )
          : null,
      ]),
    ]);

    gallerySection.appendChild(callbacks.uploads.status("gallery", personaId));
    const galleryItems = pData?.gallery ?? [];
    let selectedGalleryId: string | null = null;
    const lightboxHost = el("div", { className: "ps-col", attrs: { "data-ps-gallery-lightbox": "true" } });

    const renderLightbox = () => {
      lightboxHost.innerHTML = "";
      if (!selectedGalleryId) return;
      const item = galleryItems.find((g) => g.id === selectedGalleryId);
      if (!item) return;
      const titleInput = el("input", {
        className: "ps-input",
        attrs: { type: "text", value: item.title, placeholder: "Title" },
      }) as HTMLInputElement;
      const captionInput = el("input", {
        className: "ps-input",
        attrs: { type: "text", value: item.caption, placeholder: "Caption" },
      }) as HTMLInputElement;

      lightboxHost.appendChild(
        el("div", { className: "ps-card", attrs: { "data-ps-lightbox-item": item.id } }, [
          el("div", { className: "ps-header" }, [
            el("strong", { text: item.title }),
            el("button", {
              className: "ps-btn ps-btn-sm",
              text: "Close",
              attrs: { type: "button" },
              onClick: () => {
                selectedGalleryId = null;
                renderLightbox();
              },
            }),
          ]),
          el("img", {
            attrs: {
              src: imageUrlFromId(item.imageId),
              alt: item.title,
              style: "width:100%;max-height:280px;object-fit:contain;border-radius:8px;background:rgba(0,0,0,0.35)",
            },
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
                  patch: { title: titleInput.value, caption: captionInput.value },
                });
              },
            }),
          ]),
        ]),
      );
    };

    gallerySection.appendChild(lightboxHost);

    if (galleryItems.length === 0) {
      gallerySection.appendChild(
        el("div", { className: "ps-empty", text: "No gallery images yet for this persona." }),
      );
    } else {
      const grid = el("div", { className: "ps-grid" });
      for (const item of galleryItems) {
        grid.appendChild(
          el("div", { className: "ps-thumb-card", attrs: { "data-ps-gallery-item": item.id } }, [
            ...editableThumbnail(item, personaId, callbacks, {
              preview: () => {
                selectedGalleryId = item.id;
                renderLightbox();
              },
            }),
            item.caption ? el("span", { className: "ps-subtitle", text: item.caption }) : null,
            el("div", { className: "ps-row" }, [
              el(
                "button",
                {
                  className: "ps-btn ps-btn-icon",
                  attrs: {
                    type: "button",
                    title: "Use as Chat Avatar",
                    "aria-label": "Use as Chat Avatar",
                    "data-ps-promote-avatar": item.id,
                  },
                  onClick: () => {
                    callbacks.send({
                      type: "ps:gallery:promote_to_avatar",
                      personaId,
                      itemId: item.id,
                      activateInChatId: chatId,
                    });
                  },
                },
                [svgIcon(AVATAR_SWAP_ICON_SVG)],
              ),
              el(
                "button",
                {
                  className: "ps-btn ps-btn-icon",
                  attrs: {
                    type: "button",
                    title: item.favorite ? "Unfavorite" : "Favorite",
                    "aria-label": item.favorite ? "Unfavorite" : "Favorite",
                  },
                  onClick: () => {
                    callbacks.send({
                      type: "ps:gallery:update_item",
                      personaId,
                      itemId: item.id,
                      patch: { favorite: !item.favorite },
                    });
                  },
                },
                [svgIcon(item.favorite ? STAR_FILLED_ICON_SVG : STAR_ICON_SVG)],
              ),
            ]),
          ]),
        );
      }
      gallerySection.appendChild(grid);
    }
    wrap.appendChild(gallerySection);
    root.appendChild(wrap);
  }

  function renderQuickComposerModalBody(root: HTMLElement): void {
    const snapshot = callbacks.getSnapshot();
    const chatId = getActiveChatId(ctx, snapshot);
    const personaId = snapshot?.activePersonaId ?? null;
    const persona = findPersonaSummary(snapshot, personaId);
    const pData = personaId && snapshot ? snapshot.store.personas[personaId] : undefined;
    const chatState = chatId && snapshot ? snapshot.store.chats[chatId] : undefined;
    const queuedLabel = personaId ? (chatState?.queuedNextExpressionByPersona[personaId] ?? null) : null;

    root.innerHTML = "";
    const wrap = el("div", { className: "ps-root", attrs: { "data-ps-modal": "quick-composer" } });

    if (!personaId) {
      wrap.appendChild(
        el("div", { className: "ps-empty", text: "No active persona detected. Open Persona Studio to configure personas." }),
      );
      root.appendChild(wrap);
      return;
    }

    wrap.appendChild(
      el("div", { className: "ps-header" }, [
        el("div", { className: "ps-col" }, [
          el("h3", { className: "ps-title" }, [
            svgIcon(EXPRESSION_ICON_SVG),
            el("span", { text: persona?.name ?? "Persona" }),
          ]),
          el("p", {
            className: "ps-subtitle",
            text: queuedLabel
              ? `Next message: ${pData?.expressions.find(e => e.label === queuedLabel)?.displayName ?? queuedLabel}`
              : `Mode: ${pData?.expressionConfig.mode ?? "manual"}`,
          }),
        ]),
        el(
          "button",
          {
            className: "ps-btn ps-btn-icon",
            attrs: {
              type: "button",
              title: "Open Persona Gallery & Avatars",
              "aria-label": "Open Persona Gallery & Avatars",
            },
            onClick: () => openGalleryAndAvatarModal(personaId),
          },
          [svgIcon(GALLERY_STACK_ICON_SVG)],
        ),
      ]),
    );

    // Mode & Portrait quick controls
    const modeRow = el("div", { className: "ps-row" });
    for (const mode of ["manual", "sidecar", "council"] as const) {
      modeRow.appendChild(
        el("button", {
          className:
            pData?.expressionConfig.mode === mode
              ? "ps-btn ps-btn-sm ps-btn-primary"
              : "ps-btn ps-btn-sm",
          text: mode === "manual" ? "Manual" : mode === "sidecar" ? "Sidecar Auto" : "Council Auto",
          attrs: { type: "button", "data-ps-quick-mode": mode },
          onClick: () => {
            callbacks.send({
              type: "ps:expr:update_config",
              personaId,
              patch: { mode },
            });
          },
        }),
      );
    }
    if (chatId && pData && pData.expressions.length > 0 && snapshot?.grantedPermissions.includes("generation")) {
      modeRow.appendChild(
        el("button", {
          className: "ps-btn ps-btn-sm",
          text: "Detect Now (Sidecar)",
          attrs: { type: "button", "data-ps-detect-now": "true" },
          onClick: () => {
            callbacks.send({
              type: "ps:expr:detect_now",
              chatId,
              personaId,
            });
          },
        }),
      );
    }
    if (pData && snapshot?.grantedPermissions.includes("ui_panels")) {
      modeRow.appendChild(
        el("button", {
          className: "ps-btn ps-btn-sm",
          text: pData.expressionConfig.portraitVisible && pData.expressionConfig.displayMode !== "avatar_only"
            ? "Hide Portrait" : "Show Portrait",
          attrs: { type: "button", "data-ps-toggle-portrait": "true" },
          onClick: () => {
            callbacks.send({
              type: "ps:expr:update_config",
              personaId,
              patch: pData.expressionConfig.displayMode === "avatar_only"
                ? { portraitVisible: true, displayMode: "both" }
                : { portraitVisible: !pData.expressionConfig.portraitVisible },
            });
          },
        }),
      );
    }
    wrap.appendChild(modeRow);

    // Expressions grid
    const expressions = pData?.expressions ?? [];
    if (expressions.length === 0) {
      wrap.appendChild(
        el("div", { className: "ps-empty", text: "No expressions uploaded for this persona yet." }),
      );
      wrap.appendChild(
        el("button", {
          className: "ps-btn ps-btn-primary",
          text: "Upload Expressions in Persona Studio",
          attrs: { type: "button" },
          onClick: () => {
            closeActiveModal();
            callbacks.openStudio(personaId, "expressions");
          },
        }),
      );
    } else {
      const grid = el("div", { className: "ps-grid" });
      if (chatId) {
        grid.appendChild(
          el("div", { className: !queuedLabel ? "ps-thumb-card ps-selected" : "ps-thumb-card" }, [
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
                  label: null,
                });
              },
            }),
          ]),
        );
      }

      for (const expr of expressions) {
        const isQueued = queuedLabel?.toLowerCase() === expr.label.toLowerCase();
        grid.appendChild(
          el(
            "div",
            {
              className: isQueued ? "ps-thumb-card ps-selected" : "ps-thumb-card",
              attrs: { "data-ps-expr-card": expr.label },
            },
            [
              ...editableThumbnail(expr, personaId, callbacks),
              chatId && pData?.expressionConfig.useAsAvatar && pData.expressionConfig.displayMode !== "portrait_only"
                ? liveExpressionButton(chatId, personaId, expr.label,
                    snapshot?.store.chats[chatId]?.activeExpressionByPersona[personaId] === expr.label, callbacks.send)
                : null,
              chatId
                ? el("button", {
                    className: "ps-btn ps-btn-sm ps-btn-primary",
                    text: isQueued ? "Queued" : "Use Next Msg",
                    attrs: { type: "button", "data-ps-queue-expr": expr.label },
                    onClick: () => {
                      callbacks.send({
                        type: "ps:expr:queue_next",
                        chatId,
                        personaId,
                        label: expr.label,
                      });
                    },
                  })
                : null,
            ],
          ),
        );
      }
      wrap.appendChild(grid);
    }

    root.appendChild(wrap);
  }

  function openGalleryAndAvatarModal(personaId: string): void {
    closeActiveModal();
    const modal = ctx.ui.showModal({
      title: "Persona Gallery & Avatars",
      width: 640,
      maxHeight: 620,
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

  function openQuickComposerModal(): void {
    closeActiveModal();
    const modal = ctx.ui.showModal({
      title: "Persona Expressions & Avatars",
      width: 520,
      maxHeight: 560,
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

  // -------------------------------------------------------------------------
  // 6. Wire Decorators, Host Intent (`image-preview`), and Input Bar Action
  // -------------------------------------------------------------------------

  disposers.push(
    registerHostIntent(ctx, "image-preview", (detail) => {
      const snapshot = callbacks.getSnapshot();
      const personaId = resolvePersonaIdFromPreviewDetail(snapshot, detail);
      if (!personaId) return false; // Let Lumiverse handle character avatars normally!
      openGalleryAndAvatarModal(personaId);
      return true;
    }),
  );

  disposers.push(
    registerHostDomDecorator(ctx, {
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
      },
    }),
  );

  for (const mount of SIGNATURE_MOUNTS) {
    disposers.push(
      registerHostDomDecorator(ctx, {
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
        },
      }),
    );
  }

  disposers.push(
    registerHostDomDecorator(ctx, {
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
      },
    }),
  );

  inputActionHandle = ctx.ui.registerInputBarAction({
    id: "persona_studio_quick_picker",
    label: "Persona Expression & Avatar",
    subtitle: "Pick next expression or alternate avatar",
    iconSvg: EXPRESSION_ICON_SVG,
    enabled: true,
  });
  const unsubInputClick = inputActionHandle.onClick(() => {
    openQuickComposerModal();
  });
  disposers.push(unsubInputClick);

  function syncFromSnapshot(snapshot: PersonaStudioSnapshot | null): void {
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

  function destroy(): void {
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
    destroy,
  };
}
