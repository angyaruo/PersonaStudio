import type {
  SpindleFrontendContext,
  SpindleModalHandle,
} from "lumiverse-spindle-types";
import {
  BOX_CORNER_PRESETS,
  BOX_DECO_ICONS,
  BOX_STUDIO_PRESETS,
  compileBoxBuilderCss,
  getBoxPresetById,
  renderBoxDecoIconSvg,
  sanitizeBoxBuilderConfig,
} from "../shared/box-studio";
import {
  renderSignatureHtml,
  scopeCssToPersonaUserMessages,
} from "../shared/css-scoper";
import {
  imageUrlFromId,
  type BoxAvatarPosition,
  type BoxAvatarRing,
  type BoxAvatarShape,
  type BoxBuilderConfig,
  type BoxDecoPlacement,
  type BoxDialogueStyle,
  type BoxFrameStyle,
  type BoxPaddingSize,
  type BoxShadowIntensity,
  type PersonaMessageStyleConfig,
  type PersonaSummary,
} from "../shared/types";
import { el, svgIcon } from "./helpers";
import { BOX_STUDIO_ICON_SVG } from "./styles";

type BoxModalTabId = "presets" | "colors" | "shape" | "icons" | "avatar";

export interface BoxStudioModalOptions {
  persona: PersonaSummary;
  styleConfig: PersonaMessageStyleConfig;
  activeExpressionLabel: string | null;
  onSave: (boxBuilder: BoxBuilderConfig) => void;
  onConvertToCss: (boxBuilder: BoxBuilderConfig, compiledCss: string) => void;
  onClosed?: () => void;
}

export interface BoxStudioModalController {
  close: () => void;
}

const PREVIEW_MESSAGE_ID = "ps-box-studio-preview";

const FRAME_LABELS: Array<{ id: BoxFrameStyle; label: string }> = [
  { id: "none", label: "None" },
  { id: "solid", label: "Solid" },
  { id: "double_ornate", label: "Double Ornate" },
  { id: "dashed_stitch", label: "Dashed Stitch" },
  { id: "neon_glow", label: "Neon Glow" },
  { id: "retro_bevel", label: "Retro Bevel" },
  { id: "ribbon_accent", label: "Ribbon Bar" },
  { id: "lace_scallop", label: "Lace Scallop" },
];

const SHADOW_LABELS: Array<{ id: BoxShadowIntensity; label: string }> = [
  { id: "none", label: "None" },
  { id: "soft", label: "Soft" },
  { id: "dramatic", label: "Dramatic" },
  { id: "neon", label: "Neon Glow" },
];

const PLACEMENT_LABELS: Array<{ id: BoxDecoPlacement; label: string }> = [
  { id: "top_right", label: "Top Right" },
  { id: "top_left", label: "Top Left" },
  { id: "bottom_right", label: "Bottom Right" },
  { id: "bottom_left", label: "Bottom Left" },
  { id: "top_corners", label: "Top Corners" },
  { id: "all_corners", label: "All 4 Corners" },
  { id: "watermark", label: "Watermark" },
];

const AVATAR_POS_LABELS: Array<{ id: BoxAvatarPosition; label: string }> = [
  { id: "default", label: "Theme Default" },
  { id: "right", label: "Right" },
  { id: "left", label: "Left" },
  { id: "top_center", label: "Top Center" },
  { id: "hidden", label: "Hidden" },
];

const AVATAR_SHAPE_LABELS: Array<{ id: BoxAvatarShape; label: string }> = [
  { id: "default", label: "Default" },
  { id: "circle", label: "Circle" },
  { id: "rounded", label: "Rounded" },
  { id: "square", label: "Square" },
  { id: "arch", label: "Arch" },
];

const AVATAR_RING_LABELS: Array<{ id: BoxAvatarRing; label: string }> = [
  { id: "none", label: "None" },
  { id: "frame_match", label: "Match Frame" },
  { id: "double_ring", label: "Double Ring" },
];

const DIALOGUE_STYLE_LABELS: Array<{ id: BoxDialogueStyle; label: string }> = [
  { id: "normal", label: "Normal" },
  { id: "bold", label: "Bold" },
  { id: "glow", label: "Glow" },
  { id: "pill_tint", label: "Tinted Pill" },
];

const PADDING_LABELS: Array<{ id: BoxPaddingSize; label: string }> = [
  { id: "compact", label: "Compact" },
  { id: "normal", label: "Normal" },
  { id: "cozy", label: "Cozy" },
];

export function openBoxStudioModal(
  ctx: SpindleFrontendContext,
  opts: BoxStudioModalOptions,
): BoxStudioModalController {
  let draft: BoxBuilderConfig = sanitizeBoxBuilderConfig(opts.styleConfig.boxBuilder);
  let activeTab: BoxModalTabId = "presets";
  let removePreviewStyle: (() => void) | null = null;
  let injectedSig: Element | null = null;
  let closed = false;

  const modal: SpindleModalHandle = ctx.ui.showModal({
    title: "Box Studio — Build Your Own Box",
    width: 840,
    maxHeight: 720,
  });

  function clearPreviewResources(): void {
    if (removePreviewStyle) {
      removePreviewStyle();
      removePreviewStyle = null;
    }
    if (injectedSig) {
      ctx.dom.uninject(injectedSig);
      injectedSig = null;
    }
  }

  function close(): void {
    if (closed) return;
    closed = true;
    clearPreviewResources();
    modal.dismiss();
    opts.onClosed?.();
  }

  modal.onDismiss(() => {
    if (closed) return;
    closed = true;
    clearPreviewResources();
    opts.onClosed?.();
  });

  function syncPreviewStyle(): void {
    if (removePreviewStyle) {
      removePreviewStyle();
      removePreviewStyle = null;
    }
    const rawCss = compileBoxBuilderCss(draft);
    const scoped = scopeCssToPersonaUserMessages(rawCss, opts.persona.id, {
      forceImportant: opts.styleConfig.forceImportant,
      messageId: PREVIEW_MESSAGE_ID,
    });
    if (scoped.css) {
      removePreviewStyle = ctx.dom.addStyle(scoped.css);
    }
  }

  function makeColorPickerRow(
    label: string,
    value: string,
    dataAttr: string,
    onUpdate: (hex: string) => void,
  ): HTMLElement {
    const hexLabel = el("span", { className: "ps-subtitle", text: value });
    const input = el("input", {
      attrs: {
        type: "color",
        value,
        [dataAttr]: "true",
      },
      onChange: (ev) => {
        const next = (ev.target as HTMLInputElement).value;
        hexLabel.textContent = next;
        onUpdate(next);
        syncPreviewStyle();
      },
    }) as HTMLInputElement;
    input.addEventListener("input", () => {
      hexLabel.textContent = input.value;
      onUpdate(input.value);
      syncPreviewStyle();
    });
    return el("label", { className: "ps-box-color-field" }, [
      el("span", { text: label }),
      el("span", { className: "ps-row" }, [hexLabel, input]),
    ]);
  }

  function makeSliderRow(
    label: string,
    value: number,
    min: number,
    max: number,
    unit: string,
    dataAttr: string,
    onUpdate: (val: number) => void,
  ): HTMLElement {
    const valBadge = el("span", { className: "ps-subtitle", text: `${value}${unit}` });
    const slider = el("input", {
      attrs: {
        type: "range",
        min: String(min),
        max: String(max),
        value: String(value),
        [dataAttr]: "true",
      },
    }) as HTMLInputElement;
    slider.addEventListener("input", () => {
      const next = Number(slider.value);
      valBadge.textContent = `${next}${unit}`;
      onUpdate(next);
      syncPreviewStyle();
    });
    return el("div", { className: "ps-col" }, [
      el("div", { className: "ps-header" }, [
        el("span", { text: label }),
        valBadge,
      ]),
      el("div", { className: "ps-box-slider-row" }, [slider]),
    ]);
  }

  // Persistent DOM scaffolding inside modal so controls never detach mid-preview
  const root = modal.root;
  root.innerHTML = "";

  const previewAvatarEl = el(
    "div",
    { className: "ps-preview-avatar", attrs: { "data-ps-box-preview-avatar": "true" } },
    [
      opts.persona.imageId
        ? el("img", {
            attrs: {
              src: imageUrlFromId(opts.persona.imageId),
              alt: opts.persona.name,
            },
          })
        : el("span", { text: (opts.persona.name[0] || "P").toUpperCase() }),
    ],
  );

  const sigSlotEl = el("div", { className: "ps-col" });
  const sigHtml = opts.styleConfig.signatureHtml.trim();
  if (sigHtml) {
    const rendered = renderSignatureHtml(sigHtml, {
      personaName: opts.persona.name,
      personaTitle: opts.persona.title,
      expression: opts.activeExpressionLabel ?? "neutral",
    });
    if (rendered.trim()) {
      injectedSig = ctx.dom.inject(sigSlotEl, `<div class="ps-sig-slot">${rendered}</div>`, "beforeend");
    }
  }

  const bodyEl = el("div", { className: "message-body" }, [
    el("div", {}, [
      el("em", {
        className: "ps-preview-italic",
        text: "*She pauses beside the lantern-lit balustrade, tracing the gilded trim.*",
      }),
    ]),
    el("div", {}, [
      el("q", {
        className: "ps-preview-dialogue",
        text: '"Careful — this custom message box might just steal the scene."',
      }),
      " ",
      el("span", { text: "Even inline dialogue & narration adapt live." }),
    ]),
  ]);

  const previewInnerChildren: Array<HTMLElement> = [
    el("div", { className: "ps-preview-header" }, [
      el("div", { className: "ps-preview-header-left" }, [
        el("div", { className: "ps-preview-meta" }, [
          el("span", { className: "ps-preview-name", text: opts.persona.name }),
          el("span", { className: "ps-preview-time", text: "#1 · Preview" }),
        ]),
      ]),
    ]),
  ];

  if (opts.styleConfig.signaturePosition === "message_body_before") {
    previewInnerChildren.push(sigSlotEl, bodyEl);
  } else {
    previewInnerChildren.push(bodyEl, sigSlotEl);
  }

  const previewBubble = el(
    "div",
    {
      className: "ps-preview-bubble",
      attrs: {
        "data-message-id": PREVIEW_MESSAGE_ID,
        "data-part": "user",
        "data-persona-studio-persona": opts.persona.id,
        "data-ps-box-preview": "true",
      },
    },
    [
      previewAvatarEl,
      el("div", { className: "ps-preview-inner" }, previewInnerChildren),
    ],
  );

  const tabsContainer = el("div", { className: "ps-box-subtabs" });
  const panelContainer = el("div", { className: "ps-card" });

  function renderTabs(): void {
    tabsContainer.innerHTML = "";
    const tabs: Array<{ id: BoxModalTabId; label: string }> = [
      { id: "presets", label: "Presets" },
      { id: "colors", label: "Colors" },
      { id: "shape", label: "Shape & Frame" },
      { id: "icons", label: "Icons" },
      { id: "avatar", label: "Avatar" },
    ];
    for (const tab of tabs) {
      tabsContainer.appendChild(
        el("button", {
          className: activeTab === tab.id ? "ps-box-subtab ps-active" : "ps-box-subtab",
          text: tab.label,
          attrs: {
            type: "button",
            "data-ps-box-tab": tab.id,
          },
          onClick: () => {
            activeTab = tab.id;
            renderTabs();
            renderPanel();
          },
        }),
      );
    }
  }

  function renderPanel(): void {
    panelContainer.innerHTML = "";

    if (activeTab === "presets") {
      panelContainer.appendChild(
        el("div", { className: "ps-header" }, [
          el("strong", { text: "Pre-Built Message Bodies" }),
          el("span", { className: "ps-subtitle", text: "Pick a starting box, then customize every detail across the tabs." }),
        ]),
      );
      const grid = el("div", { className: "ps-box-presets-grid" });
      for (const preset of BOX_STUDIO_PRESETS) {
        const isActive = draft.presetId === preset.id;
        grid.appendChild(
          el(
            "button",
            {
              className: isActive ? "ps-box-preset-card ps-active" : "ps-box-preset-card",
              attrs: {
                type: "button",
                "data-ps-box-preset": preset.id,
              },
              onClick: () => {
                const cloned = getBoxPresetById(preset.id);
                if (cloned) {
                  draft = cloned;
                  syncPreviewStyle();
                  renderPanel();
                }
              },
            },
            [
              el("div", { className: "ps-header" }, [
                el("div", { className: "ps-row" }, [
                  el("span", {
                    className: "ps-swatch-pair",
                  }, [
                    el("span", {
                      className: "ps-swatch-dot",
                      attrs: { style: `background:${preset.swatchColors[0]}` },
                    }),
                    el("span", {
                      className: "ps-swatch-dot",
                      attrs: { style: `background:${preset.swatchColors[1]}` },
                    }),
                  ]),
                  el("strong", { text: preset.name }),
                ]),
                preset.config.decoIcon !== "none"
                  ? el("span", { className: "ps-icon" }, [
                      svgIcon(renderBoxDecoIconSvg(preset.config.decoIcon, preset.swatchColors[1], 14)),
                    ])
                  : null,
              ]),
              el("span", { className: "ps-subtitle", text: preset.tagline }),
            ],
          ),
        );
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
          },
        }),
        el("button", {
          className: draft.bodyBgMode === "solid" ? "ps-box-pill ps-active" : "ps-box-pill",
          text: "Solid",
          attrs: { type: "button", "data-ps-box-bg-mode": "solid" },
          onClick: () => {
            draft.bodyBgMode = "solid";
            syncPreviewStyle();
            renderPanel();
          },
        }),
      ]);

      const hideBgCheckbox = el("input", {
        attrs: { type: "checkbox", "data-ps-box-hide-avatar-bg": "true" },
        onChange: () => {
          draft.hideAvatarBg = hideBgCheckbox.checked;
          syncPreviewStyle();
        },
      }) as HTMLInputElement;
      hideBgCheckbox.checked = draft.hideAvatarBg;

      panelContainer.appendChild(
        el("div", { className: "ps-header" }, [
          el("span", { className: "ps-row" }, [el("strong", { text: "Body Fill:" }), fillPills]),
          el("label", { className: "ps-row" }, [hideBgCheckbox, "Hide blurred avatar backdrop"]),
        ]),
      );

      const colorGrid = el("div", { className: "ps-box-form-grid" }, [
        makeColorPickerRow("Body Color 1", draft.bodyBgColor, "data-ps-box-bg1", (v) => {
          draft.bodyBgColor = v;
        }),
        draft.bodyBgMode === "gradient"
          ? makeColorPickerRow("Body Color 2", draft.bodyBgColor2, "data-ps-box-bg2", (v) => {
              draft.bodyBgColor2 = v;
            })
          : null,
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
        }),
      ]);
      panelContainer.appendChild(colorGrid);

      const dialoguePills = el(
        "div",
        { className: "ps-box-pill-group" },
        DIALOGUE_STYLE_LABELS.map((item) =>
          el("button", {
            className: draft.dialogueStyle === item.id ? "ps-box-pill ps-active" : "ps-box-pill",
            text: item.label,
            attrs: { type: "button", "data-ps-box-dialogue-style": item.id },
            onClick: () => {
              draft.dialogueStyle = item.id;
              syncPreviewStyle();
              renderPanel();
            },
          }),
        ),
      );
      panelContainer.appendChild(
        el("div", { className: "ps-row" }, [el("strong", { text: "Dialogue Emphasis:" }), dialoguePills]),
      );

      const sliderGrid = el("div", { className: "ps-box-form-grid" }, [
        makeSliderRow("Body Opacity", draft.bodyBgOpacity, 15, 100, "%", "data-ps-box-opacity", (v) => {
          draft.bodyBgOpacity = v;
        }),
        draft.bodyBgMode === "gradient"
          ? makeSliderRow("Gradient Angle", draft.bodyBgAngle, 0, 360, "°", "data-ps-box-angle", (v) => {
              draft.bodyBgAngle = v;
            })
          : null,
      ]);
      panelContainer.appendChild(sliderGrid);
      return;
    }

    if (activeTab === "shape") {
      // Quick corner presets
      panelContainer.appendChild(
        el("div", { className: "ps-row" }, [
          el("strong", { text: "Corner Ratios:" }),
          el(
            "div",
            { className: "ps-box-pill-group" },
            BOX_CORNER_PRESETS.map((cp) =>
              el("button", {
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
                },
              }),
            ),
          ),
        ]),
      );

      const uniformCheckbox = el("input", {
        attrs: { type: "checkbox", "data-ps-box-corner-uniform": "true" },
        onChange: () => {
          draft.cornerUniform = uniformCheckbox.checked;
          if (draft.cornerUniform) {
            draft.cornerRadius = draft.cornerTL;
          }
          syncPreviewStyle();
          renderPanel();
        },
      }) as HTMLInputElement;
      uniformCheckbox.checked = draft.cornerUniform;

      panelContainer.appendChild(
        el("label", { className: "ps-row" }, [uniformCheckbox, "Link all 4 corners uniformly"]),
      );

      if (draft.cornerUniform) {
        panelContainer.appendChild(
          makeSliderRow("Corner Radius", draft.cornerRadius, 0, 36, "px", "data-ps-box-radius", (v) => {
            draft.cornerRadius = v;
            draft.cornerTL = v;
            draft.cornerTR = v;
            draft.cornerBR = v;
            draft.cornerBL = v;
          }),
        );
      } else {
        panelContainer.appendChild(
          el("div", { className: "ps-box-form-grid" }, [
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
            }),
          ]),
        );
      }

      // Padding
      panelContainer.appendChild(
        el("div", { className: "ps-row" }, [
          el("strong", { text: "Padding:" }),
          el(
            "div",
            { className: "ps-box-pill-group" },
            PADDING_LABELS.map((p) =>
              el("button", {
                className: draft.paddingSize === p.id ? "ps-box-pill ps-active" : "ps-box-pill",
                text: p.label,
                attrs: { type: "button", "data-ps-box-padding": p.id },
                onClick: () => {
                  draft.paddingSize = p.id;
                  syncPreviewStyle();
                  renderPanel();
                },
              }),
            ),
          ),
        ]),
      );

      // Frames
      panelContainer.appendChild(
        el("div", { className: "ps-col" }, [
          el("strong", { text: "Frame Style:" }),
          el(
            "div",
            { className: "ps-box-pill-group" },
            FRAME_LABELS.map((fr) =>
              el("button", {
                className: draft.frameStyle === fr.id ? "ps-box-pill ps-active" : "ps-box-pill",
                text: fr.label,
                attrs: { type: "button", "data-ps-box-frame": fr.id },
                onClick: () => {
                  draft.frameStyle = fr.id;
                  syncPreviewStyle();
                  renderPanel();
                },
              }),
            ),
          ),
        ]),
      );

      panelContainer.appendChild(
        el("div", { className: "ps-box-form-grid" }, [
          makeColorPickerRow("Frame Color", draft.frameColor, "data-ps-box-frame-color", (v) => {
            draft.frameColor = v;
          }),
          makeColorPickerRow("Accent / Glow", draft.frameAccentColor, "data-ps-box-frame-accent", (v) => {
            draft.frameAccentColor = v;
          }),
          makeSliderRow("Border Width", draft.borderWidth, 1, 5, "px", "data-ps-box-border-width", (v) => {
            draft.borderWidth = v;
          }),
        ]),
      );

      panelContainer.appendChild(
        el("div", { className: "ps-row" }, [
          el("strong", { text: "Shadow:" }),
          el(
            "div",
            { className: "ps-box-pill-group" },
            SHADOW_LABELS.map((sh) =>
              el("button", {
                className: draft.shadowIntensity === sh.id ? "ps-box-pill ps-active" : "ps-box-pill",
                text: sh.label,
                attrs: { type: "button", "data-ps-box-shadow": sh.id },
                onClick: () => {
                  draft.shadowIntensity = sh.id;
                  syncPreviewStyle();
                  renderPanel();
                },
              }),
            ),
          ),
        ]),
      );
      return;
    }

    if (activeTab === "icons") {
      panelContainer.appendChild(el("strong", { text: "Pre-Made Decorative Icons" }));
      const iconGrid = el(
        "div",
        { className: "ps-box-icon-grid" },
        BOX_DECO_ICONS.map((icon) => {
          const isActive = draft.decoIcon === icon.id;
          return el(
            "button",
            {
              className: isActive ? "ps-box-icon-btn ps-active" : "ps-box-icon-btn",
              attrs: { type: "button", "data-ps-box-icon": icon.id },
              onClick: () => {
                draft.decoIcon = icon.id;
                syncPreviewStyle();
                renderPanel();
              },
            },
            [
              svgIcon(renderBoxDecoIconSvg(icon.id, icon.id === "none" ? "currentColor" : draft.decoColor, 20)),
              el("span", { text: icon.label }),
            ],
          );
        }),
      );
      panelContainer.appendChild(iconGrid);

      panelContainer.appendChild(
        el("div", { className: "ps-col" }, [
          el("strong", { text: "Placement:" }),
          el(
            "div",
            { className: "ps-box-pill-group" },
            PLACEMENT_LABELS.map((pl) =>
              el("button", {
                className: draft.decoPlacement === pl.id ? "ps-box-pill ps-active" : "ps-box-pill",
                text: pl.label,
                attrs: { type: "button", "data-ps-box-icon-placement": pl.id },
                onClick: () => {
                  draft.decoPlacement = pl.id;
                  syncPreviewStyle();
                  renderPanel();
                },
              }),
            ),
          ),
        ]),
      );

      panelContainer.appendChild(
        el("div", { className: "ps-box-form-grid" }, [
          makeColorPickerRow("Icon Color", draft.decoColor, "data-ps-box-icon-color", (v) => {
            draft.decoColor = v;
          }),
          makeSliderRow("Icon Size", draft.decoSize, 16, 44, "px", "data-ps-box-icon-size", (v) => {
            draft.decoSize = v;
          }),
          makeSliderRow("Icon Opacity", draft.decoOpacity, 10, 100, "%", "data-ps-box-icon-opacity", (v) => {
            draft.decoOpacity = v;
          }),
        ]),
      );
      return;
    }

    // activeTab === "avatar"
    panelContainer.appendChild(
      el("div", { className: "ps-col" }, [
        el("strong", { text: "Avatar Position:" }),
        el(
          "div",
          { className: "ps-box-pill-group" },
          AVATAR_POS_LABELS.map((ap) =>
            el("button", {
              className: draft.avatarPosition === ap.id ? "ps-box-pill ps-active" : "ps-box-pill",
              text: ap.label,
              attrs: { type: "button", "data-ps-box-avatar-pos": ap.id },
              onClick: () => {
                draft.avatarPosition = ap.id;
                syncPreviewStyle();
                renderPanel();
              },
            }),
          ),
        ),
      ]),
    );

    panelContainer.appendChild(
      el("div", { className: "ps-col" }, [
        el("strong", { text: "Avatar Shape:" }),
        el(
          "div",
          { className: "ps-box-pill-group" },
          AVATAR_SHAPE_LABELS.map((sh) =>
            el("button", {
              className: draft.avatarShape === sh.id ? "ps-box-pill ps-active" : "ps-box-pill",
              text: sh.label,
              attrs: { type: "button", "data-ps-box-avatar-shape": sh.id },
              onClick: () => {
                draft.avatarShape = sh.id;
                syncPreviewStyle();
                renderPanel();
              },
            }),
          ),
        ),
      ]),
    );

    panelContainer.appendChild(
      el("div", { className: "ps-col" }, [
        el("strong", { text: "Avatar Frame Ring:" }),
        el(
          "div",
          { className: "ps-box-pill-group" },
          AVATAR_RING_LABELS.map((rg) =>
            el("button", {
              className: draft.avatarRing === rg.id ? "ps-box-pill ps-active" : "ps-box-pill",
              text: rg.label,
              attrs: { type: "button", "data-ps-box-avatar-ring": rg.id },
              onClick: () => {
                draft.avatarRing = rg.id;
                syncPreviewStyle();
                renderPanel();
              },
            }),
          ),
        ),
      ]),
    );
  }

  const modalContent = el("div", { className: "ps-box-modal" }, [
    el("div", { className: "ps-box-preview-stage" }, [
      el("div", { className: "ps-header" }, [
        el("span", { className: "ps-row" }, [
          svgIcon(BOX_STUDIO_ICON_SVG),
          el("strong", { text: `Live Preview — ${opts.persona.name}` }),
        ]),
        el("span", { className: "ps-subtitle", text: "Applies only to this persona's user messages" }),
      ]),
      previewBubble,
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
        },
      }),
      el("div", { className: "ps-row" }, [
        el("button", {
          className: "ps-btn",
          text: "Cancel",
          attrs: { type: "button", "data-ps-box-cancel": "true" },
          onClick: () => close(),
        }),
        el("button", {
          className: "ps-btn ps-btn-primary",
          text: "Save & Apply Box",
          attrs: { type: "button", "data-ps-box-save": "true" },
          onClick: () => {
            opts.onSave(sanitizeBoxBuilderConfig(draft));
            close();
          },
        }),
      ]),
    ]),
  ]);

  root.appendChild(modalContent);
  renderTabs();
  renderPanel();
  syncPreviewStyle();

  return { close };
}
