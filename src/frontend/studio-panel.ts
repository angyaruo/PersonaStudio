import type {
  SpindleDrawerTabHandle,
  SpindleFrontendContext,
} from "lumiverse-spindle-types";
import {
  BOX_STUDIO_PRESETS,
  compileBoxBuilderCss,
  renderBoxDecoIconSvg,
  resolveEffectivePersonaRawCss,
} from "../shared/box-studio";
import {
  renderSignatureHtml,
  scopeCssToPersonaUserMessages,
} from "../shared/css-scoper";
import {
  EXTENSION_ID,
  createEmptyPersonaData,
  imageUrlFromId,
  makeAddonAssignmentKey,
  resolveEffectiveAltAvatar,
  type FrontendToBackendMessage,
  type PersonaMessageStyleConfig,
  type PersonaRegexRule,
  type PersonaStudioData,
  type PersonaStudioSnapshot,
  type PersonaStyleMode,
  type PersonaSummary,
  type SignaturePosition,
} from "../shared/types";
import { openBoxStudioModal, type BoxStudioModalController } from "./box-studio-modal";
import { mountRegexEditor, regexDraft } from "./regex-editor";
import type { ImageUploads } from "./image-uploads";
import { editableThumbnail } from "./rename-image";
import type { StudioTabId } from "./chat-integration";
import {
  avatarInheritanceControl,
  el,
  extractPersonaIdFromEditorScope,
  pillGroup,
  liveExpressionButton,
  togglePills,
  registerHostDomDecorator,
  svgIcon,
  uint8ArrayToDataUrl,
} from "./helpers";
import {
  AVATAR_SWAP_ICON_SVG,
  BOX_STUDIO_ICON_SVG,
  CHEVRON_RIGHT_ICON_SVG,
  EXPORT_ICON_SVG,
  EXPRESSION_ICON_SVG,
  FOLDER_ICON_SVG,
  FOLDER_PLUS_ICON_SVG,
  GALLERY_STACK_ICON_SVG,
  IMPORT_ICON_SVG,
  POWER_ICON_SVG,
  REGEX_ICON_SVG,
  STUDIO_ICON_SVG,
  STYLE_ICON_SVG,
  TRASH_ICON_SVG,
  WAND_ICON_SVG,
} from "./styles";

export interface StudioPanelCallbacks {
  uploads: ImageUploads;
  getSnapshot: () => PersonaStudioSnapshot | null;
  getModelsForConnection: (connectionId: string) => Array<{ id: string; label: string }>;
  send: (msg: FrontendToBackendMessage) => void;
  openGalleryModal: (personaId: string) => void;
  openExportModal: (persona: PersonaSummary) => void;
  openImportModal: () => void;
}

export interface StudioPanelController {
  regexSaved: (personaId: string) => void;
  render: (snapshot: PersonaStudioSnapshot | null, statusNotice?: string | null, save?: StyleSaveResult) => void;
  focusPersonaTab: (personaId: string, tab: StudioTabId) => void;
  destroy: () => void;
}

type StyleForm = Omit<PersonaMessageStyleConfig, "boxBuilder">;
type StyleSaveResult = { id: string; ok: boolean };

const STUDIO_TABS: Array<{ id: StudioTabId; label: string; iconSvg: string }> = [
  { id: "gallery", label: "Gallery", iconSvg: GALLERY_STACK_ICON_SVG },
  { id: "avatars", label: "Alt Avatars", iconSvg: AVATAR_SWAP_ICON_SVG },
  { id: "expressions", label: "Expressions", iconSvg: EXPRESSION_ICON_SVG },
  { id: "folders", label: "Add-on Folders", iconSvg: FOLDER_ICON_SVG },
  { id: "regexes", label: "Regexes", iconSvg: REGEX_ICON_SVG },
  { id: "style", label: "Custom CSS & Sig", iconSvg: STYLE_ICON_SVG },
];

export function createStudioPanel(
  ctx: SpindleFrontendContext,
  callbacks: StudioPanelCallbacks,
): StudioPanelController {
  let selectedPersonaId: string | null = null;
  let activeTab: StudioTabId = "gallery";
  let lastNotice: string | null = null;
  let folderSearch = "";
  let galleryFavoritesOnly = false;
  let previewSignatureInjected: Element | null = null;
  let removeTabPreviewStyle: (() => void) | null = null;
  let activeBoxModal: BoxStudioModalController | null = null;
  const styleDrafts = new Map<string, Partial<StyleForm>>();
  type RegexDraft = ReturnType<typeof regexDraft>;
  const regexDrafts = new Map<string, Map<string, RegexDraft>>();
  const pendingRegexSaves = new Map<string, RegexDraft>();
  let activeRegexDraft: RegexDraft | null = null;
  const finishRegexEdit = (personaId: string, draft: RegexDraft) => {
    const drafts = regexDrafts.get(personaId);
    const key = draft.id ?? "";
    if (drafts?.get(key) === draft) drafts.delete(key);
    if (activeRegexDraft === draft) activeRegexDraft = null;
  };
  let destroyEditor: (() => void) | null = null;
  const pendingStyleSaves = new Map<string, { id: string; form: StyleForm }>();
  let captureStyleDraft: (() => void) | null = null;
  let saveSequence = 0;
  const disposers: Array<() => void> = [];

  const drawerHandle: SpindleDrawerTabHandle = ctx.ui.registerDrawerTab({
    id: "persona_studio",
    title: "Persona Studio",
    shortName: "Personas+",
    description: "Manage persona galleries, alternate avatars, expressions, add-on folders, regexes, and custom CSS/signatures.",
    keywords: ["persona", "gallery", "avatar", "expression", "regex", "signature", "css"],
    iconSvg: STUDIO_ICON_SVG,
  });

  disposers.push(
    drawerHandle.onActivate(() => {
      activeRegexDraft = null;
      callbacks.send({
        type: "ps:refresh",
        activeChatId: ctx.getActiveChat()?.chatId ?? null,
      });
    }),
  );

  // Mount a compact 3x2 SVG icon pad inside Lumiverse's native PersonaEditor topRow.
  // Keeping it 86px wide preserves full Name & Title input width (no squished inputs!),
  // and caching `renderedPersonaId` avoids DOM rebuilds during MutationObserver updates
  // so desktop mouse clicks NEVER get dropped mid-click.
  const editorRoots = new Map<HTMLElement, string>();
  const editorRenderedPersona = new WeakMap<HTMLElement, string>();
  const editorActionMounts = new Map<
    HTMLElement,
    { group: HTMLElement; personaId: string; actionsEl: Element }
  >();

  function cleanupPersonaEditorActions(root: HTMLElement): void {
    const existing = editorActionMounts.get(root);
    if (existing) {
      existing.group.remove();
      editorActionMounts.delete(root);
    }
  }

  function syncPersonaEditorActions(root: HTMLElement, personaId: string): void {
    const editorEl = root.closest('[class*="editor" i]');
    const actionsEl =
      editorEl?.querySelector(':scope > [class*="actions" i]')
      ?? editorEl?.querySelector('[class*="actions" i]')
      ?? null;
    if (!actionsEl) {
      cleanupPersonaEditorActions(root);
      return;
    }

    const existing = editorActionMounts.get(root);
    if (
      existing
      && existing.actionsEl === actionsEl
      && existing.personaId === personaId
      && existing.group.isConnected
    ) {
      return;
    }
    cleanupPersonaEditorActions(root);

    const exportBtn = el(
      "button",
      {
        className: "ps-editor-action-btn",
        attrs: {
          type: "button",
          title: "Export Persona / Convert to Character Card",
          "aria-label": "Export Persona",
          "data-ps-editor-export": personaId,
        },
        onClick: (ev) => {
          ev.stopPropagation();
          const snap = callbacks.getSnapshot();
          const persona = snap?.personas.find((p) => p.id === personaId);
          if (persona) callbacks.openExportModal(persona);
        },
      },
      [svgIcon(EXPORT_ICON_SVG)],
    );

    const importBtn = el(
      "button",
      {
        className: "ps-editor-action-btn",
        attrs: {
          type: "button",
          title: "Import Persona or Character Card",
          "aria-label": "Import Persona or Character Card",
          "data-ps-editor-import": personaId,
        },
        onClick: (ev) => {
          ev.stopPropagation();
          callbacks.openImportModal();
        },
      },
      [svgIcon(IMPORT_ICON_SVG)],
    );

    const group = el(
      "span",
      {
        className: "ps-editor-action-group",
        attrs: {
          "data-spindle-ext": EXTENSION_ID,
          "data-ps-editor-actions": personaId,
        },
      },
      [exportBtn, importBtn],
    );
    actionsEl.appendChild(group);
    editorActionMounts.set(root, { group, personaId, actionsEl });
  }

  function renderPersonaEditorIcons(root: HTMLElement, personaId: string): void {
    syncPersonaEditorActions(root, personaId);
    if (
      editorRenderedPersona.get(root) === personaId
      && root.querySelector(".ps-editor-icon-grid") !== null
    ) {
      return;
    }
    editorRenderedPersona.set(root, personaId);
    root.innerHTML = "";

    const makeIconBtn = (opts: {
      iconSvg: string;
      title: string;
      primary?: boolean;
      dataAttr: Record<string, string>;
      onClick: () => void;
    }) =>
      el(
        "button",
        {
          className: opts.primary
            ? "ps-editor-icon-btn ps-primary-icon"
            : "ps-editor-icon-btn",
          attrs: {
            type: "button",
            title: opts.title,
            "aria-label": opts.title,
            ...opts.dataAttr,
          },
          onClick: (ev) => {
            ev.stopPropagation();
            opts.onClick();
          },
        },
        [svgIcon(opts.iconSvg)],
      );

    const grid = el(
      "div",
      {
        className: "ps-editor-icon-grid",
        attrs: { "data-ps-editor-persona": personaId },
      },
      [
        makeIconBtn({
          iconSvg: GALLERY_STACK_ICON_SVG,
          title: "Persona Gallery & Avatars",
          primary: true,
          dataAttr: { "data-ps-editor-open-gallery": personaId },
          onClick: () => callbacks.openGalleryModal(personaId),
        }),
        makeIconBtn({
          iconSvg: AVATAR_SWAP_ICON_SVG,
          title: "Alternate Avatars",
          dataAttr: { "data-ps-editor-open-tab": "avatars" },
          onClick: () => focusPersonaTab(personaId, "avatars"),
        }),
        makeIconBtn({
          iconSvg: EXPRESSION_ICON_SVG,
          title: "Persona Expressions",
          dataAttr: { "data-ps-editor-open-tab": "expressions" },
          onClick: () => focusPersonaTab(personaId, "expressions"),
        }),
        makeIconBtn({
          iconSvg: FOLDER_ICON_SVG,
          title: "Add-on Folders",
          dataAttr: { "data-ps-editor-open-tab": "folders" },
          onClick: () => focusPersonaTab(personaId, "folders"),
        }),
        makeIconBtn({
          iconSvg: REGEX_ICON_SVG,
          title: "Persona Regexes",
          dataAttr: { "data-ps-editor-open-tab": "regexes" },
          onClick: () => focusPersonaTab(personaId, "regexes"),
        }),
        makeIconBtn({
          iconSvg: STYLE_ICON_SVG,
          title: "Custom CSS & Signature",
          dataAttr: { "data-ps-editor-open-tab": "style" },
          onClick: () => focusPersonaTab(personaId, "style"),
        }),
      ],
    );
    root.appendChild(grid);
  }

  disposers.push(
    registerHostDomDecorator(ctx, {
      mount: "persona_editor_tab",
      priority: 10,
      render(root, meta) {
        const personaId =
          extractPersonaIdFromEditorScope(meta.scope)
          ?? callbacks.getSnapshot()?.activePersonaId
          ?? "";
        if (!personaId) return;
        editorRoots.set(root, personaId);
        renderPersonaEditorIcons(root, personaId);
        return () => {
          cleanupPersonaEditorActions(root);
          editorRoots.delete(root);
          editorRenderedPersona.delete(root);
        };
      },
      update(root, meta) {
        const personaId =
          extractPersonaIdFromEditorScope(meta.scope)
          ?? editorRoots.get(root)
          ?? callbacks.getSnapshot()?.activePersonaId
          ?? "";
        if (!personaId) return;
        editorRoots.set(root, personaId);
        renderPersonaEditorIcons(root, personaId);
      },
    }),
  );

  function resolveSelectedPersona(snapshot: PersonaStudioSnapshot): PersonaSummary | null {
    if (snapshot.personas.length === 0) return null;
    if (selectedPersonaId) {
      const existing = snapshot.personas.find((p) => p.id === selectedPersonaId);
      if (existing) return existing;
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

  function clearPreviewSignature(): void {
    if (removeTabPreviewStyle) {
      removeTabPreviewStyle();
      removeTabPreviewStyle = null;
    }
    if (previewSignatureInjected) {
      ctx.dom.uninject(previewSignatureInjected);
      previewSignatureInjected = null;
    }
  }

  function buildPermissionBanner(snapshot: PersonaStudioSnapshot, required: string, featureLabel: string): HTMLElement | null {
    if (snapshot.grantedPermissions.includes(required)) return null;
    return el("div", { className: "ps-banner-warn" }, [
      el("span", {
        text: `${featureLabel} needs the "${required}" permission. `,
      }),
      el("button", {
        className: "ps-btn ps-btn-sm ps-btn-primary",
        text: `Request "${required}"`,
        attrs: { type: "button" },
        onClick: async () => {
          await ctx.permissions.request([required]);
          callbacks.send({
            type: "ps:refresh",
            activeChatId: ctx.getActiveChat()?.chatId ?? null,
          });
        },
      }),
    ]);
  }

  // -------------------------------------------------------------------------
  // Tab 1: Dedicated Persona Image Gallery
  // -------------------------------------------------------------------------
  function renderGalleryTab(
    snapshot: PersonaStudioSnapshot,
    persona: PersonaSummary,
    data: PersonaStudioData,
  ): HTMLElement {
    const chatId = ctx.getActiveChat()?.chatId ?? snapshot.activeChatId;
    const section = el("div", { className: "ps-col", attrs: { "data-ps-tab-content": "gallery" } });
    const permBanner = buildPermissionBanner(snapshot, "images", "Uploading gallery images");
    if (permBanner) section.appendChild(permBanner);

    section.appendChild(
      el("div", { className: "ps-row" }, [
        el("button", {
          className: "ps-btn ps-btn-primary",
          text: "+ Upload Gallery Images",
          attrs: { type: "button", "data-ps-upload-gallery": "true" },
          onClick: () => callbacks.uploads.pick("gallery", persona.id),
        }),
        el("button", {
          className: galleryFavoritesOnly ? "ps-btn ps-btn-primary" : "ps-btn",
          text: galleryFavoritesOnly ? "Favorites Only: ON" : "Favorites Only",
          attrs: { type: "button" },
          onClick: () => {
            galleryFavoritesOnly = !galleryFavoritesOnly;
            render(callbacks.getSnapshot(), lastNotice);
          },
        }),
      ]),
    );

    section.appendChild(callbacks.uploads.status("gallery", persona.id));
    const items = galleryFavoritesOnly ? data.gallery.filter((g) => g.favorite) : data.gallery;
    if (items.length === 0) {
      section.appendChild(
        el("div", {
          className: "ps-empty",
          text: "No images in this persona's gallery yet. Upload art, outfits, or portraits here!",
        }),
      );
      return section;
    }

    const grid = el("div", { className: "ps-grid" });
    for (const item of items) {
      grid.appendChild(
        el("div", { className: "ps-thumb-card", attrs: { "data-ps-studio-gallery": item.id } }, [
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
                  activateInChatId: chatId,
                });
              },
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
                  label: item.title,
                });
              },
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
                  patch: { favorite: !item.favorite },
                });
              },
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
                  deleteImageAsset: false,
                });
              },
            }),
          ]),
        ]),
      );
    }
    section.appendChild(grid);
    return section;
  }

  // -------------------------------------------------------------------------
  // Tab 2: Direct Alternate Avatars
  // -------------------------------------------------------------------------
  function renderAvatarsTab(
    snapshot: PersonaStudioSnapshot,
    persona: PersonaSummary,
    data: PersonaStudioData,
  ): HTMLElement {
    const chatId = ctx.getActiveChat()?.chatId ?? snapshot.activeChatId;
    const activeAlt = resolveEffectiveAltAvatar(snapshot.store, persona.id, chatId);
    const section = el("div", { className: "ps-col", attrs: { "data-ps-tab-content": "avatars" } });
    const permBanner = buildPermissionBanner(snapshot, "images", "Uploading alternate avatars");
    if (permBanner) section.appendChild(permBanner);

    const labelInput = el("input", {
      className: "ps-input",
      attrs: { type: "text", placeholder: "Avatar label (e.g. Armor, Casual)" },
    });

    section.appendChild(
      el("div", { className: "ps-row" }, [
        labelInput,
        el("button", {
          className: "ps-btn ps-btn-primary",
          text: "+ Upload Alternate Avatar",
          attrs: { type: "button", "data-ps-upload-avatar": "true" },
          onClick: async () => {
            const files = await ctx.uploads.pickFile({ accept: ["image/*"], multiple: false });
            if (files.length === 0) return;
            const f = files[0];
            callbacks.send({
              type: "ps:avatar:upload",
              personaId: persona.id,
              dataUrl: uint8ArrayToDataUrl(f.bytes, f.mimeType),
              filename: f.name,
              label: labelInput.value.trim() || undefined,
              activateInChatId: chatId,
            });
          },
        }),
      ]),
    );

    const inheritance = avatarInheritanceControl(snapshot, persona.id, chatId, callbacks.send);
    if (inheritance) section.appendChild(inheritance);
    const grid = el("div", { className: "ps-grid" });
    grid.appendChild(
      el("div", { className: !activeAlt ? "ps-thumb-card ps-selected" : "ps-thumb-card" }, [
        el("img", {
          className: "ps-thumb-img",
          attrs: {
            src: persona.imageId
              ? imageUrlFromId(persona.imageId)
              : `/api/v1/personas/${encodeURIComponent(persona.id)}/avatar`,
            alt: "Base Avatar",
          },
        }),
        el("strong", { text: "Base Persona Avatar" }),
        chatId
          ? el("button", {
              className: "ps-btn ps-btn-sm",
              text: "Use in Chat",
              attrs: { type: "button" },
              onClick: () => {
                callbacks.send({
                  type: "ps:avatar:set_chat_active",
                  chatId,
                  personaId: persona.id,
                  avatarId: null,
                });
              },
            })
          : null,
      ]),
    );

    for (const alt of data.altAvatars) {
      const isActive = activeAlt?.id === alt.id;
      const isDefault = data.defaultAltAvatarId === alt.id;
      grid.appendChild(
        el(
          "div",
          {
            className: isActive ? "ps-thumb-card ps-selected" : "ps-thumb-card",
            attrs: { "data-ps-studio-avatar": alt.id },
          },
          [
            ...editableThumbnail(alt, persona.id, callbacks, { alternate: true }),
            el("div", { className: "ps-row" }, [
              chatId
                ? el("button", {
                    className: "ps-btn ps-btn-sm ps-btn-primary",
                    text: isActive ? "Active" : "This Chat",
                    attrs: { type: "button" },
                    onClick: () => {
                      callbacks.send({
                        type: "ps:avatar:set_chat_active",
                        chatId,
                        personaId: persona.id,
                        avatarId: alt.id,
                      });
                    },
                  })
                : null,
              el("button", {
                className: "ps-btn ps-btn-sm",
                text: isDefault ? "Default ★" : "Default",
                attrs: { type: "button" },
                onClick: () => {
                  callbacks.send({
                    type: "ps:avatar:set_default",
                    personaId: persona.id,
                    avatarId: isDefault ? null : alt.id,
                  });
                },
              }),
              el("button", {
                className: "ps-btn ps-btn-sm ps-btn-danger",
                text: "Delete",
                attrs: { type: "button" },
                onClick: () => {
                  callbacks.send({
                    type: "ps:avatar:delete",
                    personaId: persona.id,
                    avatarId: alt.id,
                  });
                },
              }),
            ]),
          ],
        ),
      );
    }
    section.appendChild(grid);
    return section;
  }

  // -------------------------------------------------------------------------
  // Tab 3: Persona Expressions (Manual, Sidecar, Council + Sprite Portrait)
  // -------------------------------------------------------------------------
  function renderExpressionsTab(
    snapshot: PersonaStudioSnapshot,
    persona: PersonaSummary,
    data: PersonaStudioData,
  ): HTMLElement {
    const chatId = ctx.getActiveChat()?.chatId ?? snapshot.activeChatId;
    const cfg = data.expressionConfig;
    const section = el("div", { className: "ps-col", attrs: { "data-ps-tab-content": "expressions" } });

    const imgBanner = buildPermissionBanner(snapshot, "images", "Uploading expression sprites");
    if (imgBanner) section.appendChild(imgBanner);

    // Config card
    const modeSelect = el(
      "select",
      {
        className: "ps-select",
        attrs: { "data-ps-expr-mode": "true" },
        onChange: (ev) => {
          const val = (ev.target as HTMLSelectElement).value as "manual" | "sidecar" | "council";
          callbacks.send({
            type: "ps:expr:update_config",
            personaId: persona.id,
            patch: { mode: val },
          });
        },
      },
      [
        el("option", { text: "Manual (Composer Picker)", attrs: { value: "manual" } }),
        el("option", { text: "Sidecar LLM Auto-Detect", attrs: { value: "sidecar" } }),
        el("option", { text: "Council Tool Auto-Select", attrs: { value: "council" } }),
      ],
    );
    modeSelect.value = cfg.mode;

    const portrait = cfg.displayMode !== "avatar_only" && cfg.portraitVisible;
    const avatar = cfg.displayMode === "portrait_only" ? "off" : cfg.useAsAvatar ? "live" : "stamp";
    const configCard = el("div", { className: "ps-card" }, [
      el("div", { className: "ps-row" }, [el("label", { text: "Detection mode" }), modeSelect]),
      pillGroup("Use expressions as avatar", "expr-avatar", [
        ["off", "Off"], ["stamp", "Per message"], ["live", "Live"],
      ], avatar, value => {
        callbacks.send({
          type: "ps:expr:update_config", personaId: persona.id,
          patch: {
            useAsAvatar: value === "live",
            displayMode: value === "off" ? "portrait_only" : portrait ? "both" : "avatar_only",
            portraitVisible: portrait,
          },
        });
      }),
      el("span", { className: "ps-subtitle", text: avatar === "live"
        ? "Use the current expression on this persona’s messages in this chat."
        : avatar === "stamp" ? "Each message keeps the expression it was sent with."
        : "Keep your base or alternate avatar." }),
      togglePills("Floating portrait", "studio-toggle-portrait", portrait, value => {
        callbacks.send({
          type: "ps:expr:update_config", personaId: persona.id,
          patch: { portraitVisible: value, displayMode: avatar === "off" ? "portrait_only" : value ? "both" : "avatar_only" },
        });
      }),
    ]);

    if (cfg.mode === "sidecar") {
      const genBanner = buildPermissionBanner(snapshot, "generation", "Sidecar auto-detection");
      if (genBanner) configCard.appendChild(genBanner);
      const connSelect = el(
        "select",
        {
          className: "ps-select",
          attrs: { "data-ps-sidecar-conn": "true" },
          onChange: (ev) => {
            const val = (ev.target as HTMLSelectElement).value || null;
            callbacks.send({
              type: "ps:expr:update_config",
              personaId: persona.id,
              patch: { sidecarConnectionId: val, sidecarModel: null },
            });
            if (val) {
              callbacks.send({ type: "ps:expr:list_models", connectionId: val });
            }
          },
        },
        [
          el("option", { text: "(Auto / First Connection)", attrs: { value: "" } }),
          ...snapshot.connections.map((c) =>
            el("option", { text: `${c.name} (${c.model})`, attrs: { value: c.id } }),
          ),
        ],
      );
      connSelect.value = cfg.sidecarConnectionId ?? "";

      const models = cfg.sidecarConnectionId
        ? callbacks.getModelsForConnection(cfg.sidecarConnectionId)
        : [];
      const modelInput = el("input", {
        className: "ps-input",
        attrs: {
          type: "text",
          placeholder: models.length > 0 ? `Model override (e.g. ${models[0].id})` : "Optional model override",
          value: cfg.sidecarModel ?? "",
        },
        onChange: (ev) => {
          const val = (ev.target as HTMLInputElement).value.trim() || null;
          callbacks.send({
            type: "ps:expr:update_config",
            personaId: persona.id,
            patch: { sidecarModel: val },
          });
        },
      });
      configCard.appendChild(
        el("div", { className: "ps-row" }, [
          el("label", { text: "Sidecar Connection:" }),
          connSelect,
          modelInput,
        ]),
      );
    } else if (cfg.mode === "council") {
      const toolsBanner = buildPermissionBanner(snapshot, "tools", "Council tool auto-selection");
      if (toolsBanner) configCard.appendChild(toolsBanner);
      configCard.appendChild(
        el("p", {
          className: "ps-subtitle",
          text: 'Council members can invoke the "Set Persona Expression" tool automatically.',
        }),
      );
    }

    if (portrait) {
      const uiBanner = buildPermissionBanner(snapshot, "ui_panels", "Floating Persona Portrait panel");
      if (uiBanner) configCard.appendChild(uiBanner);
    }

    section.appendChild(configCard);

    // Upload controls
    section.appendChild(
      el("div", { className: "ps-row" }, [
        el("button", {
          className: "ps-btn ps-btn-primary",
          text: "+ Upload Expressions (Batch)",
          attrs: { type: "button", "data-ps-upload-exprs": "true" },
          onClick: () => callbacks.uploads.pick("expressions", persona.id),
        }),
        chatId && data.expressions.length > 0 && snapshot.grantedPermissions.includes("generation")
          ? el("button", {
              className: "ps-btn",
              text: "Detect Now (Sidecar)",
              attrs: { type: "button" },
              onClick: () => {
                callbacks.send({
                  type: "ps:expr:detect_now",
                  chatId,
                  personaId: persona.id,
                });
              },
            })
          : null,
      ]),
    );

    section.appendChild(callbacks.uploads.status("expressions", persona.id));
    if (data.expressions.length === 0) {
      section.appendChild(
        el("div", {
          className: "ps-empty",
          text: "No expression sprites yet. Multi-select PNG/WebP sprites (filenames like happy.png, blush.png become labels automatically!).",
        }),
      );
      return section;
    }

    const grid = el("div", { className: "ps-grid" });
    for (const expr of data.expressions) {
      grid.appendChild(
        el("div", { className: "ps-thumb-card", attrs: { "data-ps-studio-expr": expr.label } }, [
          ...editableThumbnail(expr, persona.id, callbacks),
          el("div", { className: "ps-row" }, [
            chatId && avatar === "live"
              ? liveExpressionButton(chatId, persona.id, expr.label,
                  snapshot.store.chats[chatId]?.activeExpressionByPersona[persona.id] === expr.label, callbacks.send)
              : null,
            chatId
              ? el("button", {
                  className: "ps-btn ps-btn-sm ps-btn-primary",
                  text: "Queue Next",
                  attrs: { type: "button" },
                  onClick: () => {
                    callbacks.send({
                      type: "ps:expr:queue_next",
                      chatId,
                      personaId: persona.id,
                      label: expr.label,
                    });
                  },
                })
              : null,
            el("button", {
              className: "ps-btn ps-btn-sm",
              text: cfg.fallbackLabel === expr.label ? "Fallback ★" : "Fallback",
              attrs: { type: "button" },
              onClick: () => {
                callbacks.send({
                  type: "ps:expr:update_config",
                  personaId: persona.id,
                  patch: { fallbackLabel: cfg.fallbackLabel === expr.label ? null : expr.label },
                });
              },
            }),
            el("button", {
              className: "ps-btn ps-btn-sm ps-btn-danger",
              text: "Delete",
              attrs: { type: "button" },
              onClick: () => {
                callbacks.send({
                  type: "ps:expr:delete",
                  personaId: persona.id,
                  expressionId: expr.id,
                });
              },
            }),
          ]),
        ]),
      );
    }
    section.appendChild(grid);
    return section;
  }

  // -------------------------------------------------------------------------
  // Tab 4: Add-on Folders / Categories (mirrors Lumiverse Connection Folders)
  // -------------------------------------------------------------------------
  function renderFoldersTab(
    snapshot: PersonaStudioSnapshot,
    persona: PersonaSummary,
    data: PersonaStudioData,
  ): HTMLElement {
    const section = el("div", { className: "ps-col", attrs: { "data-ps-tab-content": "folders" } });

    const newFolderName = el("input", {
      className: "ps-input",
      attrs: { type: "text", placeholder: "New folder (e.g. Outfits, Abilities)", style: "flex:1;min-width:120px" },
    });
    const newFolderColor = el("input", {
      className: "ps-input",
      attrs: { type: "color", value: "#8b7cf8", style: "width:34px;padding:2px" },
    });
    const searchInput = el("input", {
      className: "ps-input",
      attrs: { type: "text", placeholder: "Filter add-ons...", value: folderSearch, style: "width:100%" },
      onInput: (ev) => {
        folderSearch = (ev.target as HTMLInputElement).value;
        render(callbacks.getSnapshot(), lastNotice);
      },
    });

    section.appendChild(
      el("div", { className: "ps-row" }, [
        newFolderName,
        newFolderColor,
        el(
          "button",
          {
            className: "ps-btn ps-btn-primary ps-btn-icon",
            attrs: {
              type: "button",
              title: "Create Folder",
              "aria-label": "Create Folder",
              "data-ps-create-folder": "true",
            },
            onClick: () => {
              const name = newFolderName.value.trim();
              if (!name) return;
              callbacks.send({
                type: "ps:folders:create",
                personaId: persona.id,
                name,
                color: newFolderColor.value,
              });
            },
          },
          [svgIcon(FOLDER_PLUS_ICON_SVG)],
        ),
        el(
          "button",
          {
            className: "ps-btn ps-btn-icon",
            attrs: {
              type: "button",
              title: 'Auto-group add-ons by "Prefix : Name"',
              "aria-label": "Auto-group add-ons",
              "data-ps-autogroup-folders": "true",
            },
            onClick: () => {
              callbacks.send({
                type: "ps:folders:auto_group",
                personaId: persona.id,
              });
            },
          },
          [svgIcon(WAND_ICON_SVG)],
        ),
      ]),
    );
    section.appendChild(searchInput);

    // Combine local persona add-ons and attached global add-ons
    interface CombinedAddonRow {
      kind: "local" | "global";
      id: string;
      label: string;
      enabled: boolean;
      folderId: string | null;
    }

    const attachedGlobalMap = new Map(persona.attachedGlobalAddons.map((g) => [g.id, g.enabled]));
    const allAddons: CombinedAddonRow[] = [
      ...persona.localAddons.map((a) => ({
        kind: "local" as const,
        id: a.id,
        label: a.label,
        enabled: a.enabled,
        folderId: data.addonFolderAssignments[makeAddonAssignmentKey("local", a.id)] ?? null,
      })),
      ...snapshot.globalAddons
        .filter((g) => attachedGlobalMap.has(g.id))
        .map((g) => ({
          kind: "global" as const,
          id: g.id,
          label: `${g.label} (Global)`,
          enabled: attachedGlobalMap.get(g.id) ?? false,
          folderId: data.addonFolderAssignments[makeAddonAssignmentKey("global", g.id)] ?? null,
        })),
    ].filter((a) => !folderSearch.trim() || a.label.toLowerCase().includes(folderSearch.toLowerCase()));

    const renderAddonRow = (addon: CombinedAddonRow): HTMLElement => {
      const folderPicker = el(
        "select",
        {
          className: "ps-native-folder-select",
          onChange: (ev) => {
            const nextFolder = (ev.target as HTMLSelectElement).value || null;
            callbacks.send({
              type: "ps:folders:assign",
              personaId: persona.id,
              addonKind: addon.kind,
              addonId: addon.id,
              folderId: nextFolder,
            });
          },
        },
        [
          el("option", { text: "Uncategorized", attrs: { value: "" } }),
          ...data.addonFolders.map((f) => el("option", { text: f.name, attrs: { value: f.id } })),
        ],
      );
      folderPicker.value = addon.folderId ?? "";
      return el("div", { className: "ps-header", attrs: { style: "padding:3px 6px" } }, [
        el("span", { text: `${addon.enabled ? "●" : "○"} ${addon.label}` }),
        folderPicker,
      ]);
    };

    for (const folder of data.addonFolders) {
      const members = allAddons.filter((a) => a.folderId === folder.id);
      const onCount = members.filter((m) => m.enabled).length;
      const allOn = members.length > 0 && onCount === members.length;

      const group = el("div", { className: "ps-folder-group", attrs: { "data-ps-folder-card": folder.id } }, [
        el("div", { className: "ps-folder-header-row" }, [
          el(
            "button",
            {
              className: "ps-folder-accordion-btn",
              attrs: { type: "button" },
              onClick: () => {
                callbacks.send({
                  type: "ps:folders:update",
                  personaId: persona.id,
                  folderId: folder.id,
                  patch: { collapsed: !folder.collapsed },
                });
              },
            },
            [
              svgIcon(
                CHEVRON_RIGHT_ICON_SVG,
                folder.collapsed ? "ps-folder-chevron" : "ps-folder-chevron ps-folder-chevron-open",
              ),
              svgIcon(FOLDER_ICON_SVG, undefined, folder.color),
              el("span", { className: "ps-folder-name", text: folder.name }),
              el("span", { className: "ps-folder-count", text: `${onCount}/${members.length}` }),
            ],
          ),
          el(
            "button",
            {
              className: allOn ? "ps-btn ps-btn-icon ps-btn-primary" : "ps-btn ps-btn-icon",
              attrs: {
                type: "button",
                title: allOn ? "Disable All in Folder" : "Enable All in Folder",
                "aria-label": allOn ? "Disable All in Folder" : "Enable All in Folder",
              },
              onClick: () => {
                callbacks.send({
                  type: "ps:folders:bulk_toggle",
                  personaId: persona.id,
                  folderId: folder.id,
                  enabled: !allOn,
                });
              },
            },
            [svgIcon(POWER_ICON_SVG)],
          ),
          el(
            "button",
            {
              className: "ps-btn ps-btn-icon ps-btn-danger",
              attrs: { type: "button", title: "Delete Folder", "aria-label": "Delete Folder" },
              onClick: () => {
                callbacks.send({
                  type: "ps:folders:delete",
                  personaId: persona.id,
                  folderId: folder.id,
                });
              },
            },
            [svgIcon(TRASH_ICON_SVG)],
          ),
        ]),
      ]);
      if (!folder.collapsed) {
        const listCard = el("div", { className: "ps-card" });
        if (members.length === 0) {
          listCard.appendChild(el("div", { className: "ps-subtitle", text: "No add-ons assigned yet." }));
        } else {
          for (const m of members) listCard.appendChild(renderAddonRow(m));
        }
        group.appendChild(listCard);
      }
      section.appendChild(group);
    }

    const uncategorized = allAddons.filter(
      (a) => !a.folderId || !data.addonFolders.some((f) => f.id === a.folderId),
    );
    const uncatCard = el("div", { className: "ps-card" }, [
      el("div", { className: "ps-header" }, [
        el("span", { className: "ps-folder-name", text: "Uncategorized" }),
        el("span", { className: "ps-folder-count", text: String(uncategorized.length) }),
      ]),
    ]);
    if (uncategorized.length === 0) {
      uncatCard.appendChild(el("div", { className: "ps-subtitle", text: "No uncategorized add-ons." }));
    } else {
      for (const a of uncategorized) uncatCard.appendChild(renderAddonRow(a));
    }
    section.appendChild(uncatCard);
    return section;
  }

  // -------------------------------------------------------------------------
  // Tab 5: Persona-Attached Regexes
  // -------------------------------------------------------------------------
  function renderRegexesTab(
    snapshot: PersonaStudioSnapshot,
    persona: PersonaSummary,
    data: PersonaStudioData,
    container: HTMLElement,
  ): void {
    const chatId = ctx.getActiveChat()?.chatId ?? snapshot.activeChatId;
    const section = el("div", { className: "ps-col", attrs: { "data-ps-tab-content": "regexes" } });
    const permBanner = buildPermissionBanner(snapshot, "regex_scripts", "Syncing persona regexes");
    if (permBanner) section.appendChild(permBanner);

    section.appendChild(
      el("div", { className: "ps-header" }, [
        el("span", {
          className: "ps-subtitle",
          text: `${snapshot.syncedRegexCount} scripts synced to this chat`,
        }),
        el("button", {
          className: "ps-btn ps-btn-sm",
          text: "Sync Now",
          attrs: { type: "button" },
          onClick: () => callbacks.send({ type: "ps:regex:sync_now", activeChatId: chatId }),
        }),
      ]),
    );

    container.appendChild(section);
    const drafts = regexDrafts.get(persona.id) ?? new Map<string, RegexDraft>();
    const draft = activeRegexDraft;
    if (draft && drafts.get(draft.id ?? "") === draft) {
      const editor = el("div", { className: "ps-card ps-rx-editor" });
      section.appendChild(editor);
      const folders = [...new Set([
        ...data.regexRules.map(rule => rule.folder ?? ""),
        ...snapshot.libraryRegexes.map(rule => rule.folder),
        draft.folder,
      ].filter(Boolean))].sort();
      destroyEditor = mountRegexEditor(ctx, editor, draft, folders,
        rule => {
          pendingRegexSaves.set(persona.id, draft);
          callbacks.send({ type: "ps:regex:upsert", personaId: persona.id, activeChatId: chatId, rule });
        },
        () => {
          finishRegexEdit(persona.id, draft);
          render(callbacks.getSnapshot(), null);
        },
      );
      return;
    }

    const openEditor = (rule?: PersonaRegexRule) => {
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
      onClick: () => openEditor(),
    }));

    // Import copy from existing regex library (read-only)
    const importable = snapshot.libraryRegexes.filter((r) => !r.managedByPersonaStudio);
    if (importable.length > 0) {
      const importSel = el(
        "select",
        { className: "ps-select ps-rx-library", attrs: { "aria-label": "Import from library" } },
        importable.map((r) =>
          el("option", {
            text: `${r.name} [${r.scope}/${r.target}]`,
            attrs: { value: r.id },
          }),
        ),
      );
      section.appendChild(
        el("details", {}, [
          el("summary", { className: "ps-subtitle", text: "Import from library" }),
          importSel,
          el("button", {
            className: "ps-btn ps-btn-sm",
            text: "Import Copy",
            attrs: { type: "button" },
            onClick: () => {
              if (!importSel.value) return;
              callbacks.send({
                type: "ps:regex:import_library",
                personaId: persona.id,
                sourceScriptId: importSel.value,
                activeChatId: chatId,
              });
            },
          }),
        ]),
      );
    }

    if (data.regexRules.length === 0) {
      section.appendChild(
        el("div", {
          className: "ps-empty",
          text: "No regex rules attached to this persona yet.",
        }),
      );
      return;
    }

    for (const rule of data.regexRules) {
      section.appendChild(
        el("div", { className: "ps-card", attrs: { "data-ps-regex-rule": rule.id } }, [
          el("div", { className: "ps-header" }, [
            el("strong", { text: `${rule.disabled ? "[OFF] " : ""}${rule.name}` }),
            el("div", { className: "ps-row" }, [
              el("button", {
                className: "ps-btn ps-btn-sm", text: "Edit",
                attrs: { type: "button", "data-ps-edit-regex": rule.id },
                onClick: () => openEditor(rule),
              }),
              el("button", {
                className: rule.disabled ? "ps-btn ps-btn-sm" : "ps-btn ps-btn-sm ps-btn-primary",
                text: rule.disabled ? "Enable" : "Disable",
                attrs: { type: "button" },
                onClick: () => {
                  const edit = drafts.get(rule.id);
                  if (edit) edit.disabled = !rule.disabled;
                  callbacks.send({
                    type: "ps:regex:toggle",
                    personaId: persona.id,
                    ruleId: rule.id,
                    disabled: !rule.disabled,
                    activeChatId: chatId,
                  });
                },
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
                    activeChatId: chatId,
                  });
                },
              }),
            ]),
          ]),
          el("span", {
            className: "ps-subtitle",
            text: `/${rule.findRegex}/${rule.flags} → "${rule.replaceString}" (${rule.target}, ${rule.placement.join("+")})`,
          }),
        ]),
      );
    }
  }

  // -------------------------------------------------------------------------
  // Tab 6: Custom CSS & HTML Forum Signature (User Messages Only)
  // -------------------------------------------------------------------------
  function renderStyleTab(
    snapshot: PersonaStudioSnapshot,
    persona: PersonaSummary,
    data: PersonaStudioData,
  ): HTMLElement {
    clearPreviewSignature();
    const cfg = { ...data.messageStyle, ...styleDrafts.get(persona.id) };
    let currentMode = cfg.styleMode;
    const section = el("div", { className: "ps-col", attrs: { "data-ps-tab-content": "style" } });

    // Global emergency kill-switch
    section.appendChild(
      el(
        "div",
        { className: snapshot.store.globalStyleKillSwitch ? "ps-banner-danger" : "ps-card" },
        [
          el("div", { className: "ps-header" }, [
            el("span", {
              text: snapshot.store.globalStyleKillSwitch
                ? "Emergency Kill-Switch ACTIVE — All persona custom CSS & signatures are paused."
                : "Safety Kill-Switch: Disable all persona custom CSS/HTML instantly if a style breaks layout.",
            }),
            el("button", {
              className: snapshot.store.globalStyleKillSwitch
                ? "ps-btn ps-btn-sm ps-btn-primary"
                : "ps-btn ps-btn-sm ps-btn-danger",
              text: snapshot.store.globalStyleKillSwitch ? "Resume Custom Styles" : "Emergency Disable All",
              attrs: { type: "button", "data-ps-killswitch-btn": "true" },
              onClick: () => {
                callbacks.send({
                  type: "ps:style:set_killswitch",
                  enabled: !snapshot.store.globalStyleKillSwitch,
                });
              },
            }),
          ]),
        ],
      ),
    );

    let enabled = cfg.enabled;
    let forceImportant = cfg.forceImportant;

    const posSelect = el(
      "select",
      { className: "ps-select", attrs: { "data-ps-sig-position": "true" } },
      [
        el("option", { text: "Message Footer (Classic Forum Signature)", attrs: { value: "message_footer" } }),
        el("option", { text: "After Message Body", attrs: { value: "message_body_after" } }),
        el("option", { text: "Before Message Body (Header)", attrs: { value: "message_body_before" } }),
      ],
    );
    posSelect.value = cfg.signaturePosition;

    const cssTextarea = el("textarea", {
      className: "ps-textarea",
      attrs: {
        "data-ps-style-css": "true",
        placeholder: "& { border: 1px solid #a78bfa; }\n.message-body { font-style: italic; }",
      },
    }) as HTMLTextAreaElement;
    cssTextarea.value = cfg.css;

    const sigTextarea = el("textarea", {
      className: "ps-textarea",
      attrs: {
        "data-ps-style-sig": "true",
        placeholder: '<div class="sig"><em>— {{persona_name}} ({{persona_title}})</em></div>',
      },
    }) as HTMLTextAreaElement;
    sigTextarea.value = cfg.signatureHtml;

    const readForm = (): StyleForm => ({
      enabled,
      forceImportant,
      styleMode: currentMode,
      css: cssTextarea.value,
      signatureHtml: sigTextarea.value,
      signaturePosition: posSelect.value as SignaturePosition,
    });

    // Preserve only edited fields so live updates to untouched settings still come through.
    const unsaved = el("span", { className: "ps-subtitle", text: "Unsaved changes", attrs: { role: "status" } });
    const capture = () => {
      const draft: Partial<StyleForm> = readForm();
      const submitted = pendingStyleSaves.get(persona.id)?.form;
      for (const key of Object.keys(draft) as (keyof StyleForm)[]) {
        // Reverting a value while its previous edit is being saved is itself a new edit.
        if (draft[key] === data.messageStyle[key] && (!submitted || draft[key] === submitted[key])) {
          delete draft[key];
        }
      }
      unsaved.hidden = Object.keys(draft).length === 0;
      if (unsaved.hidden) styleDrafts.delete(persona.id);
      else styleDrafts.set(persona.id, draft);
    };
    captureStyleDraft = capture;
    section.addEventListener("input", capture);
    section.addEventListener("change", capture);
    capture();

    const switchMode = (mode: PersonaStyleMode) => {
      if (currentMode === mode) return;
      currentMode = mode;
      render(callbacks.getSnapshot(), lastNotice);
    };

    const saveStyle = (overrides: Partial<PersonaMessageStyleConfig> = {}) => {
      const form = readForm();
      const id = `${Date.now()}-${++saveSequence}`;
      pendingStyleSaves.set(persona.id, { id, form });
      callbacks.send({
        type: "ps:style:update",
        personaId: persona.id,
        styleSaveId: id,
        patch: { ...form, ...overrides },
      });
    };

    const launchBoxStudio = () => {
      activeBoxModal?.close();
      activeBoxModal = openBoxStudioModal(ctx, {
        persona,
        styleConfig: { ...cfg, ...readForm() },
        activeExpressionLabel: data.expressions[0]?.label ?? null,
        onSave: (boxBuilder) => saveStyle({ enabled: true, styleMode: "box_studio", boxBuilder }),
        onConvertToCss: (boxBuilder, css) =>
          saveStyle({ enabled: true, styleMode: "custom_css", css, boxBuilder }),
        onClosed: () => {
          activeBoxModal = null;
        },
      });
    };

    const modeSwitch = el("div", { className: "ps-mode-switch" }, [
      el(
        "button",
        {
          className: currentMode === "box_studio" ? "ps-mode-btn ps-active" : "ps-mode-btn",
          attrs: { type: "button", "data-ps-style-mode": "box_studio" },
          onClick: () => switchMode("box_studio"),
        },
        [svgIcon(BOX_STUDIO_ICON_SVG), "Build Your Own Box"],
      ),
      el(
        "button",
        {
          className: currentMode === "custom_css" ? "ps-mode-btn ps-active" : "ps-mode-btn",
          attrs: { type: "button", "data-ps-style-mode": "custom_css" },
          onClick: () => switchMode("custom_css"),
        },
        [svgIcon(STYLE_ICON_SVG), "Custom CSS Override"],
      ),
    ]);

    const boxMeta = cfg.boxBuilder;
    const presetInfo = BOX_STUDIO_PRESETS.find((p) => p.id === boxMeta.presetId);
    const boxSummaryCard = el("div", { className: "ps-box-summary" }, [
      el("div", { className: "ps-header" }, [
        el("span", { className: "ps-row" }, [
          el("span", { className: "ps-swatch-pair" }, [
            el("span", {
              className: "ps-swatch-dot",
              attrs: { style: `background:${boxMeta.bodyBgColor}` },
            }),
            el("span", {
              className: "ps-swatch-dot",
              attrs: { style: `background:${boxMeta.dialogueColor}` },
            }),
            el("span", {
              className: "ps-swatch-dot",
              attrs: { style: `background:${boxMeta.frameColor}` },
            }),
          ]),
          el("strong", { text: presetInfo ? `Box: ${presetInfo.name}` : "Custom Box Build" }),
        ]),
        boxMeta.decoIcon !== "none"
          ? el("span", { className: "ps-badge" }, [
              svgIcon(renderBoxDecoIconSvg(boxMeta.decoIcon, boxMeta.decoColor, 13)),
              boxMeta.decoIcon,
            ])
          : null,
      ]),
      el("span", {
        className: "ps-subtitle",
        text: `Frame: ${boxMeta.frameStyle.replace(/_/g, " ")} · Avatar: ${boxMeta.avatarPosition.replace(/_/g, " ")} · Corners: ${boxMeta.cornerUniform ? `${boxMeta.cornerRadius}px` : "custom ratio"}`,
      }),
      el("div", { className: "ps-row" }, [
        el(
          "button",
          {
            className: "ps-btn ps-btn-primary",
            attrs: { type: "button", "data-ps-open-box-studio": "true" },
            onClick: launchBoxStudio,
          },
          [svgIcon(BOX_STUDIO_ICON_SVG), "Open Box Studio"],
        ),
        el("button", {
          className: "ps-btn ps-btn-sm",
          text: "Copy to Custom CSS",
          attrs: { type: "button", "data-ps-style-edit-compiled": "true" },
          onClick: () => saveStyle({ styleMode: "custom_css", css: compileBoxBuilderCss(cfg.boxBuilder) }),
        }),
      ]),
    ]);

    const editorChildren: Array<HTMLElement | string | null> = [
      el("div", { className: "ps-setting-pair" }, [
        togglePills("Custom message style", "style-enabled", enabled, value => { enabled = value; capture(); }),
        togglePills("Override Lumithemes (!important)", "style-important", forceImportant, value => { forceImportant = value; capture(); }),
      ]),
      modeSwitch,
    ];

    if (currentMode === "box_studio") {
      editorChildren.push(boxSummaryCard);
    } else {
      editorChildren.push(
        el("div", { className: "ps-header" }, [
          el("label", { text: "Custom CSS (automatically scoped ONLY to this persona's user messages):" }),
          el(
            "button",
            {
              className: "ps-btn ps-btn-sm",
              attrs: { type: "button", "data-ps-open-box-studio": "true" },
              onClick: launchBoxStudio,
            },
            [svgIcon(BOX_STUDIO_ICON_SVG), "Open Box Studio"],
          ),
        ]),
        cssTextarea,
      );
    }

    editorChildren.push(
      el("div", { className: "ps-row" }, [
        el("label", { text: "Forum Signature Position:" }),
        posSelect,
      ]),
      el("label", {
        text: "HTML Signature (sanitized with DOMPurify; supports {{persona_name}}, {{persona_title}}, {{expression}}):",
      }),
      sigTextarea,
      el("div", { className: "ps-row" }, [
        el("button", {
          className: "ps-btn ps-btn-primary",
          text: "Save Style & Signature",
          attrs: { type: "button", "data-ps-save-style": "true" },
          onClick: () => saveStyle(),
        }),
        unsaved,
      ]),
    );

    section.appendChild(el("div", { className: "ps-card" }, editorChildren));

    // Live preview card (renders both Custom CSS and Box Studio modes)
    const effectiveRawCss = resolveEffectivePersonaRawCss(cfg);
    const scopedPreview = scopeCssToPersonaUserMessages(effectiveRawCss, persona.id, {
      forceImportant: cfg.forceImportant,
      messageId: "ps-preview",
    });
    if (scopedPreview.css && !snapshot.store.globalStyleKillSwitch) {
      removeTabPreviewStyle = ctx.dom.addStyle(scopedPreview.css);
    }

    const previewSigContainer = el("div", { className: "ps-col" });
    if (cfg.signatureHtml.trim() && !snapshot.store.globalStyleKillSwitch) {
      const renderedSig = renderSignatureHtml(cfg.signatureHtml, {
        personaName: persona.name,
        personaTitle: persona.title,
        expression: data.expressions[0]?.label ?? "neutral",
      });
      if (renderedSig.trim()) {
        previewSignatureInjected = ctx.dom.inject(
          previewSigContainer,
          `<div class="ps-sig-slot">${renderedSig}</div>`,
          "beforeend",
        );
      }
    }

    const previewAvatar = el("div", { className: "ps-preview-avatar" }, [
      persona.imageId
        ? el("img", { attrs: { src: imageUrlFromId(persona.imageId), alt: persona.name } })
        : el("span", { text: (persona.name[0] || "P").toUpperCase() }),
    ]);

    const previewBody = el("div", { className: "message-body" }, [
      el("div", {}, [
        el("em", {
          className: "ps-preview-italic",
          text: `*${persona.name} adjusts the collar and steps forward.*`,
        }),
      ]),
      el("div", {}, [
        el("q", {
          className: "ps-preview-dialogue",
          text: '"Ready when you are — let the scene begin!"',
        }),
      ]),
    ]);

    const previewInnerKids: HTMLElement[] = [
      el("div", { className: "ps-preview-header" }, [
        el("div", { className: "ps-preview-header-left" }, [
          el("div", { className: "ps-preview-meta" }, [
            el("span", { className: "ps-preview-name", text: persona.name }),
            el("span", { className: "ps-preview-time", text: "#1 · User Message Preview" }),
          ]),
        ]),
      ]),
    ];
    if (cfg.signaturePosition === "message_body_before") {
      previewInnerKids.push(previewSigContainer, previewBody);
    } else {
      previewInnerKids.push(previewBody, previewSigContainer);
    }

    section.appendChild(
      el("div", { className: "ps-card" }, [
        el("strong", {
          text:
            currentMode === "box_studio"
              ? "Live Preview — Box Studio (User Message Only)"
              : "Live Preview (User Message Only)",
        }),
        el(
          "div",
          {
            className: "ps-preview-bubble",
            attrs: {
              "data-message-id": "ps-preview",
              "data-part": "user",
              "data-persona-studio-persona": persona.id,
            },
          },
          [previewAvatar, el("div", { className: "ps-preview-inner" }, previewInnerKids)],
        ),
        scopedPreview.warnings.length > 0
          ? el("div", {
              className: "ps-banner-warn",
              text: `CSS sanitizer notice: ${scopedPreview.warnings.join(" ")}`,
            })
          : null,
      ]),
    );

    return section;
  }

  // -------------------------------------------------------------------------
  // Main Drawer Render
  // -------------------------------------------------------------------------
  function render(snapshot: PersonaStudioSnapshot | null, statusNotice?: string | null, save?: StyleSaveResult): void {
    destroyEditor?.();
    destroyEditor = null;
    captureStyleDraft?.();
    captureStyleDraft = null;
    // A refresh or failed save must never discard edits. Keep typing done after Save, too.
    let savedPersonaId: string | undefined;
    if (save) {
      for (const [personaId, pending] of pendingStyleSaves) {
        if (pending.id !== save.id) continue;
        pendingStyleSaves.delete(personaId);
        if (!save.ok) break;
        savedPersonaId = personaId;
        const draft = styleDrafts.get(personaId);
        if (!draft) break;
        for (const key of Object.keys(draft) as (keyof StyleForm)[]) {
          if (draft[key] === pending.form[key]) delete draft[key];
        }
        if (!Object.keys(draft).length) styleDrafts.delete(personaId);
        break;
      }
    }
    if (statusNotice !== undefined) lastNotice = save?.ok ? null : statusNotice;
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

    // Header + Persona Selector
    const personaSelect = el(
      "select",
      {
        className: "ps-select",
        attrs: { "data-ps-persona-selector": "true" },
        onChange: (ev) => {
          selectedPersonaId = (ev.target as HTMLSelectElement).value || null;
          activeRegexDraft = null;
          render(callbacks.getSnapshot(), lastNotice);
        },
      },
      snapshot.personas.map((p) =>
        el("option", {
          text: `${p.name}${p.id === snapshot.activePersonaId ? " (Active)" : ""}`,
          attrs: { value: p.id },
        }),
      ),
    );
    if (persona) personaSelect.value = persona.id;

    const headerActions = el("div", { className: "ps-row" }, [
      snapshot.personas.length > 0 ? personaSelect : null,
      persona
        ? el(
            "button",
            {
              className: "ps-btn ps-btn-icon",
              attrs: {
                type: "button",
                title: "Export Persona / Convert to Character Card",
                "aria-label": "Export Persona",
                "data-ps-drawer-export": persona.id,
              },
              onClick: () => callbacks.openExportModal(persona),
            },
            [svgIcon(EXPORT_ICON_SVG)],
          )
        : null,
      el(
        "button",
        {
          className: "ps-btn ps-btn-icon",
          attrs: {
            type: "button",
            title: "Import Persona or Character Card",
            "aria-label": "Import Persona or Character Card",
            "data-ps-drawer-import": "true",
          },
          onClick: () => callbacks.openImportModal(),
        },
        [svgIcon(IMPORT_ICON_SVG)],
      ),
    ]);

    container.appendChild(
      el("div", { className: "ps-header" }, [
        el("h2", { className: "ps-title" }, [
          svgIcon(STUDIO_ICON_SVG),
          el("span", { text: "Persona Studio" }),
        ]),
        headerActions,
      ]),
    );

    if (savedPersonaId && savedPersonaId === persona?.id && statusNotice && !styleDrafts.has(savedPersonaId)) {
      // A save receipt describes this render only. Don't carry it into the next draft.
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
      container.appendChild(
        el("div", {
          className: "ps-empty",
          text: "No personas found yet. Create a persona in Lumiverse's Personas tab first, or import one above.",
        }),
      );
      root.appendChild(container);
      return;
    }

    // Sleek icon-only tab bar with clear tooltips
    const tabBar = el(
      "div",
      { className: "ps-tabs" },
      STUDIO_TABS.map((t) =>
        el(
          "button",
          {
            className: activeTab === t.id ? "ps-tab-btn ps-active" : "ps-tab-btn",
            attrs: {
              type: "button",
              title: t.label,
              "aria-label": t.label,
              "data-ps-tab": t.id,
            },
            onClick: () => {
              activeTab = t.id;
              activeRegexDraft = null;
              render(callbacks.getSnapshot(), lastNotice);
            },
          },
          [svgIcon(t.iconSvg)],
        ),
      ),
    );
    container.appendChild(tabBar);

    const pData = snapshot.store.personas[persona.id] ?? createEmptyPersonaData();
    // Host components may only mount on attached, extension-owned targets.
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


    // Ensure native PersonaEditor icon grids stay attached (no-op if unchanged)
    for (const [eRoot, pId] of [...editorRoots]) {
      renderPersonaEditorIcons(eRoot, pId);
    }
  }

  function focusPersonaTab(personaId: string, tab: StudioTabId): void {
    selectedPersonaId = personaId;
    activeTab = tab;
    activeRegexDraft = null;
    drawerHandle.activate();
    render(callbacks.getSnapshot(), lastNotice);
  }

  function destroy(): void {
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
    regexSaved: personaId => {
      const draft = pendingRegexSaves.get(personaId);
      if (draft) finishRegexEdit(personaId, draft);
      pendingRegexSaves.delete(personaId);
    },
    focusPersonaTab,
    destroy,
  };
}
