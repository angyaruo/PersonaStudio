import type {
  SpindleFloatWidgetHandle,
  SpindleFrontendContext,
  SpindleInputBarActionHandle,
  SpindleModalHandle,
} from "lumiverse-spindle-types";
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
  el,
  registerHostDomDecorator,
  registerHostIntent,
  resolvePersonaIdFromPreviewDetail,
  uint8ArrayToDataUrl,
} from "./helpers";
import { EXPRESSION_ICON_SVG } from "./styles";

export type StudioTabId =
  | "gallery"
  | "avatars"
  | "expressions"
  | "folders"
  | "regexes"
  | "style";

export interface ChatIntegrationCallbacks {
  getSnapshot: () => PersonaStudioSnapshot | null;
  send: (msg: FrontendToBackendMessage) => void;
  openStudio: (personaId: string, tab: StudioTabId) => void;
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
  const signatureRoots = new Map<HTMLElement, SignaturePosition>();
  const signatureInjectedByRoot = new Map<HTMLElement, Element>();
  const composerRoots = new Set<HTMLElement>();

  let removeCustomCssStyle: (() => void) | null = null;
  let floatPortrait: SpindleFloatWidgetHandle | null = null;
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
    if (removeCustomCssStyle) {
      removeCustomCssStyle();
      removeCustomCssStyle = null;
    }
    if (!snapshot || snapshot.store.globalStyleKillSwitch) return;

    const blocks: string[] = [];
    for (const [personaId, pData] of Object.entries(snapshot.store.personas)) {
      const styleCfg = pData.messageStyle;
      if (!styleCfg.enabled || !styleCfg.css.trim()) continue;
      const scoped = scopeCssToPersonaUserMessages(styleCfg.css, personaId, {
        forceImportant: styleCfg.forceImportant,
      });
      if (scoped.css) {
        blocks.push(scoped.css);
      }
    }

    if (blocks.length > 0) {
      removeCustomCssStyle = ctx.dom.addStyle(blocks.join("\n"));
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
    const personaId = stamp?.personaId ?? snapshot?.activePersonaId ?? null;
    const persona = findPersonaSummary(snapshot, personaId);
    const pData = personaId && snapshot ? snapshot.store.personas[personaId] : undefined;

    let avatarImageId: string | null = null;
    const displayMode = pData?.expressionConfig.displayMode ?? "both";
    if (displayMode !== "portrait_only" && stamp?.expressionImageId) {
      avatarImageId = stamp.expressionImageId;
    } else if (stamp?.altAvatarImageId) {
      avatarImageId = stamp.altAvatarImageId;
    } else if (snapshot && personaId) {
      const activeAlt = resolveEffectiveAltAvatar(snapshot.store, personaId, chatId);
      if (activeAlt) avatarImageId = activeAlt.imageId;
    }

    const expressionLabel =
      stamp?.expressionLabel
      ?? (snapshot && personaId
        ? resolveEffectiveExpression(snapshot.store, personaId, chatId)?.label ?? null
        : null);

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

    if (info.personaId) {
      bubble.setAttribute("data-persona-studio-persona", info.personaId);
    } else {
      bubble.removeAttribute("data-persona-studio-persona");
    }

    // Swap main avatar <img> and blurred background <img> (works with both plain classes and
    // Lumiverse's Vite CSS-Module hashed classes like `_avatar_abc12_4` / `_avatarBgImg_def34_9`),
    // while strictly excluding any <img> inside the message text body or extension slots.
    const targetSrc = info.avatarImageId ? imageUrlFromId(info.avatarImageId) : null;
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
      const currentSrc = img.getAttribute("src") ?? "";
      const isAvatarImg =
        img.hasAttribute("data-ps-orig-src")
        || /\/api\/v1\/personas\//i.test(currentSrc)
        || /avatar/i.test(img.className)
        || img.closest('[class*="avatar" i]') !== null;
      if (!isAvatarImg) continue;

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

    // Optional tiny expression label indicator on the user message when expression is stamped
    root.innerHTML = "";
    if (info.expressionLabel && snapshot) {
      const pData = info.personaId ? snapshot.store.personas[info.personaId] : undefined;
      if (pData && pData.expressionConfig.displayMode !== "portrait_only") {
        root.appendChild(
          el("span", {
            className: "ps-badge",
            text: info.expressionLabel,
            attrs: { "data-ps-msg-expression": info.expressionLabel },
          }),
        );
      }
    }
  }

  function applyUserMessageSignature(
    root: HTMLElement,
    mount: SignaturePosition,
    snapshot: PersonaStudioSnapshot | null,
  ): void {
    const prevInjected = signatureInjectedByRoot.get(root);
    if (prevInjected) {
      ctx.dom.uninject(prevInjected);
      signatureInjectedByRoot.delete(root);
    }

    const bubble = root.closest("[data-message-id]");
    if (!bubble || bubble.getAttribute("data-part") !== "user") return;
    if (!snapshot || snapshot.store.globalStyleKillSwitch) return;

    const info = resolveMessagePersonaContext(bubble, snapshot);
    if (!info?.personaId) return;
    const pData = snapshot.store.personas[info.personaId];
    const styleCfg = pData?.messageStyle;
    if (
      !styleCfg
      || !styleCfg.enabled
      || styleCfg.signaturePosition !== mount
      || !styleCfg.signatureHtml.trim()
    ) {
      return;
    }

    const rendered = renderSignatureHtml(styleCfg.signatureHtml, {
      personaName: info.persona?.name ?? "User",
      personaTitle: info.persona?.title ?? "",
      expression: info.expressionLabel ?? "",
      timestamp: "",
    });
    if (!rendered.trim()) return;

    const wrapper = ctx.dom.inject(
      root,
      `<div class="ps-sig-slot" data-ps-signature-persona="${info.personaId}">${rendered}</div>`,
      "beforeend",
    );
    signatureInjectedByRoot.set(root, wrapper);
  }

  // -------------------------------------------------------------------------
  // 3. Composer Expression & Avatar Picker Button (`chat_input_tools_left`)
  // -------------------------------------------------------------------------
  function renderComposerButton(root: HTMLElement, snapshot: PersonaStudioSnapshot | null): void {
    root.innerHTML = "";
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
    const pillText = queuedLabel
      ? `Next: ${queuedLabel}`
      : activeExpr
        ? activeExpr.label
        : "Persona";

    const btn = el(
      "button",
      {
        className: queuedLabel ? "ps-composer-pill ps-has-queue" : "ps-composer-pill",
        attrs: {
          type: "button",
          "data-ps-composer-btn": "true",
          title: "Pick next persona expression or alternate avatar",
        },
        onClick: () => openQuickComposerModal(),
      },
      [
        displayExpr
          ? el("img", {
              className: "ps-composer-thumb",
              attrs: { src: imageUrlFromId(displayExpr.imageId), alt: displayExpr.label },
            })
          : null,
        el("span", { text: pillText }),
      ],
    );
    root.appendChild(btn);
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

    if (!floatPortrait) {
      try {
        floatPortrait = ctx.ui.createFloatWidget({
          initialPosition: pData.expressionConfig.portraitPosition,
          touchScrollMode: "guarded",
        });
        floatPortraitDragUnsub = floatPortrait.onDragEnd((pos) => {
          const latest = callbacks.getSnapshot();
          const pid = latest?.activePersonaId;
          if (!pid) return;
          callbacks.send({
            type: "ps:expr:update_config",
            personaId: pid,
            patch: { portraitPosition: { x: Math.round(pos.x), y: Math.round(pos.y) } },
          });
        });
      } catch {
        destroyFloatPortrait();
        return;
      }
    }

    const activeExpr =
      resolveEffectiveExpression(snapshot.store, personaId, chatId) ?? pData.expressions[0];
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
              patch: { portraitVisible: false },
            });
          },
        }),
      ]),
      el("img", {
        className: "ps-portrait-img",
        attrs: {
          src: imageUrlFromId(activeExpr.imageId),
          alt: activeExpr.label,
          "data-ps-portrait-label": activeExpr.label,
        },
      }),
      el("div", { className: "ps-row" }, [
        el("span", { className: "ps-badge", text: activeExpr.label }),
        el("span", { className: "ps-subtitle", text: pData.expressionConfig.mode }),
      ]),
      el(
        "div",
        { className: "ps-row" },
        pData.expressions.slice(0, 6).map((expr) =>
          el("button", {
            className:
              expr.label === activeExpr.label
                ? "ps-btn ps-btn-sm ps-btn-primary"
                : "ps-btn ps-btn-sm",
            text: expr.label,
            attrs: { type: "button", "data-ps-portrait-expr": expr.label },
            onClick: () => {
              if (!chatId) return;
              callbacks.send({
                type: "ps:expr:set_active",
                chatId,
                personaId,
                label: expr.label,
              });
            },
          }),
        ),
      ),
    ]);
    root.appendChild(container);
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
          el("h3", { className: "ps-title", text: `${persona?.name ?? "Persona"} — Gallery & Avatars` }),
          el("p", {
            className: "ps-subtitle",
            text: activeAlt ? `Active avatar: ${activeAlt.label}` : "Active avatar: Base Persona Avatar",
          }),
        ]),
        el("div", { className: "ps-row" }, [
          el("button", {
            className: "ps-btn ps-btn-sm",
            text: "Open Persona Studio",
            attrs: { type: "button" },
            onClick: () => {
              closeActiveModal();
              callbacks.openStudio(personaId, "gallery");
            },
          }),
        ]),
      ]),
    );

    // Quick Alternate Avatar switcher (direct in-chat switching without creating add-ons!)
    const altSection = el("div", { className: "ps-card" }, [
      el("div", { className: "ps-header" }, [
        el("strong", { text: "Switch Avatar In-Chat" }),
        canUpload
          ? el("button", {
              className: "ps-btn ps-btn-sm ps-btn-primary",
              text: "+ Upload Alt Avatar",
              attrs: { type: "button", "data-ps-modal-upload-avatar": "true" },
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
            })
          : el("span", { className: "ps-subtitle", text: 'Grant "images" to upload' }),
      ]),
    ]);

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
            el("img", {
              className: "ps-thumb-img",
              attrs: { src: imageUrlFromId(alt.imageId), alt: alt.label },
            }),
            el("span", { text: alt.label }),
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
        el("strong", { text: `Persona Gallery (${pData?.gallery.length ?? 0})` }),
        canUpload
          ? el("button", {
              className: "ps-btn ps-btn-sm ps-btn-primary",
              text: "+ Add Images",
              attrs: { type: "button", "data-ps-modal-upload-gallery": "true" },
              onClick: async () => {
                const picked = await ctx.uploads.pickFile({ accept: ["image/*"], multiple: true });
                if (picked.length === 0) return;
                callbacks.send({
                  type: "ps:gallery:upload",
                  personaId,
                  items: picked.map((f) => ({
                    dataUrl: uint8ArrayToDataUrl(f.bytes, f.mimeType),
                    filename: f.name,
                  })),
                });
              },
            })
          : null,
      ]),
    ]);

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
              text: "Close Preview",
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
              text: "Save Info",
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
            el("img", {
              className: "ps-thumb-img",
              attrs: { src: imageUrlFromId(item.imageId), alt: item.title, style: "cursor:pointer" },
              onClick: () => {
                selectedGalleryId = item.id;
                renderLightbox();
              },
            }),
            el("span", { text: item.title }),
            item.caption ? el("span", { className: "ps-subtitle", text: item.caption }) : null,
            el("div", { className: "ps-row" }, [
              el("button", {
                className: "ps-btn ps-btn-sm",
                text: "Use Avatar",
                attrs: { type: "button", "data-ps-promote-avatar": item.id },
                onClick: () => {
                  callbacks.send({
                    type: "ps:gallery:promote_to_avatar",
                    personaId,
                    itemId: item.id,
                    activateInChatId: chatId,
                  });
                },
              }),
              el("button", {
                className: "ps-btn ps-btn-sm",
                text: item.favorite ? "Starred" : "Star",
                attrs: { type: "button" },
                onClick: () => {
                  callbacks.send({
                    type: "ps:gallery:update_item",
                    personaId,
                    itemId: item.id,
                    patch: { favorite: !item.favorite },
                  });
                },
              }),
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
          el("h3", { className: "ps-title", text: `${persona?.name ?? "Persona"} — Next Message Expression` }),
          el("p", {
            className: "ps-subtitle",
            text: queuedLabel
              ? `Queued for next message: ${queuedLabel}`
              : `Mode: ${pData?.expressionConfig.mode ?? "manual"}`,
          }),
        ]),
        el("button", {
          className: "ps-btn ps-btn-sm",
          text: "Gallery & Avatars",
          attrs: { type: "button" },
          onClick: () => openGalleryAndAvatarModal(personaId),
        }),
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
          text: pData.expressionConfig.portraitVisible ? "Hide Portrait" : "Show Portrait",
          attrs: { type: "button", "data-ps-toggle-portrait": "true" },
          onClick: () => {
            callbacks.send({
              type: "ps:expr:update_config",
              personaId,
              patch: { portraitVisible: !pData.expressionConfig.portraitVisible },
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
              el("img", {
                className: "ps-thumb-img",
                attrs: { src: imageUrlFromId(expr.imageId), alt: expr.label },
              }),
              el("span", { text: expr.label }),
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
      render(root) {
        composerRoots.add(root);
        renderComposerButton(root, callbacks.getSnapshot());
        return () => {
          composerRoots.delete(root);
        };
      },
      update(root) {
        renderComposerButton(root, callbacks.getSnapshot());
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
