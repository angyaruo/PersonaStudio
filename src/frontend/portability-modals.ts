import type {
  SpindleFrontendContext,
  SpindleModalHandle,
} from "lumiverse-spindle-types";
import {
  parseImportedPersonaFile,
  type CardFieldImportMode,
  type DescriptionAddonsMode,
  type ParsedImportFile,
  type PersonaExportFormat,
} from "../shared/persona-portability";
import {
  JSON_TRANSFER_PART_CHARS,
  type CharacterSummaryForImport,
  type FrontendToBackendMessage,
  type PersonaExportPartMsg,
  type PersonaExportStartMsg,
  type PersonaImportAck,
  type PersonaStudioSnapshot,
  type PersonaSummary,
} from "../shared/types";
import { el, pillGroup, svgIcon, togglePills } from "./helpers";
import {
  CHARACTER_CARD_ICON_SVG,
  EXPORT_ICON_SVG,
  IMPORT_ICON_SVG,
} from "./styles";

export interface PortabilityControllerOptions {
  getSnapshot: () => PersonaStudioSnapshot | null;
  send: (msg: FrontendToBackendMessage) => void;
}

export interface PortabilityController {
  openExportModal: (persona: PersonaSummary) => void;
  openImportModal: () => void;
  handleExportStart: (msg: PersonaExportStartMsg) => void;
  handleExportPart: (msg: PersonaExportPartMsg) => void;
  handleImportAck: (msg: PersonaImportAck) => void;
  handleCharactersList: (characters: CharacterSummaryForImport[]) => void;
  handleSnapshotNotice: (notice?: string) => void;
  handleError: (action: string, message: string) => void;
  destroy: () => void;
}

interface PendingExport {
  exportId: string;
  filename: string;
  mimeType: string;
  totalParts: number;
  byteLength: number;
  summary: string;
  pieces: string[];
}

function triggerJsonDownload(filename: string, mimeType: string, jsonText: string): boolean {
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
      } catch {
        // Ignore teardown revoke errors
      }
    }, 1000);
    return true;
  } catch {
    return false;
  }
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function createPortabilityController(
  ctx: SpindleFrontendContext,
  opts: PortabilityControllerOptions,
): PortabilityController {
  let stopped = false;
  let sequence = 0;
  let activeModal: SpindleModalHandle | null = null;
  let activeModalKind: "export" | "import" | null = null;

  // Export chunk accumulation state
  const pendingExports = new Map<string, PendingExport>();
  let lastExportResult: { filename: string; mimeType: string; jsonText: string; summary: string } | null = null;
  let exportStatusText = "";
  let exportStatusError = false;
  let exportBusy = false;
  let exportRerender: (() => void) | null = null;

  // Import chunk sender & UI state
  let pendingImportAck: { id: string; index: number; finish: (ack: PersonaImportAck) => void } | null = null;
  let importStatusText = "";
  let importStatusError = false;
  let importBusy = false;
  let importRerender: (() => void) | null = null;
  let cachedCharacters: CharacterSummaryForImport[] | null = null;
  let charactersLoading = false;
  let charactersError = "";

  function closeActiveModal(): void {
    const prev = activeModal;
    activeModal = null;
    activeModalKind = null;
    exportRerender = null;
    importRerender = null;
    try {
      prev?.dismiss();
    } catch {
      // ignore dismiss errors
    }
  }

  function sendImportPart(msg: Extract<FrontendToBackendMessage, { type: "ps:import:part" }>): Promise<PersonaImportAck> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingImportAck = null;
        reject(new Error("No response from Lumiverse while importing persona file."));
      }, 60_000);
      pendingImportAck = {
        id: msg.transferId,
        index: msg.index,
        finish: (ack) => {
          clearTimeout(timer);
          pendingImportAck = null;
          resolve(ack);
        },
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

  function buildPermBanner(required: string, label: string): HTMLElement | null {
    const snap = opts.getSnapshot();
    if (!snap || snap.grantedPermissions.includes(required)) return null;
    return el("div", { className: "ps-banner-warn" }, [
      el("span", { text: `${label} needs the "${required}" permission. ` }),
      el("button", {
        className: "ps-btn ps-btn-sm ps-btn-primary",
        text: `Request "${required}"`,
        attrs: { type: "button" },
        onClick: async () => {
          await ctx.permissions.request([required]);
          opts.send({ type: "ps:refresh", activeChatId: ctx.getActiveChat()?.chatId ?? null });
        },
      }),
    ]);
  }

  function openExportModal(persona: PersonaSummary): void {
    closeActiveModal();
    let format: PersonaExportFormat = "card_v2";
    let includeAddonsInDescription: DescriptionAddonsMode = "all";
    let includeStudioData = true;
    let includeImages = true;
    let includeGalleryImages = false;
    exportStatusText = "";
    exportStatusError = false;
    exportBusy = false;
    lastExportResult = null;

    const modal = ctx.ui.showModal({
      title: `Export Persona — ${persona.name}`,
      width: 520,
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
      wrap.appendChild(
        el("div", { className: "ps-port-preview" }, [
          el("strong", { text: persona.name }),
          persona.title ? el("span", { className: "ps-subtitle", text: persona.title }) : null,
          el("div", {
            className: "ps-subtitle",
            text:
              `${localAddonCount} local add-on${localAddonCount === 1 ? "" : "s"} · `
              + `${globalAddonCount} global add-on${globalAddonCount === 1 ? "" : "s"} · `
              + `${folderCount} folder${folderCount === 1 ? "" : "s"} · `
              + `${regexCount} regex${regexCount === 1 ? "" : "es"} · `
              + `${exprCount} expression${exprCount === 1 ? "" : "s"} · `
              + `${galleryCount} gallery image${galleryCount === 1 ? "" : "s"}`,
          }),
        ]),
      );

      wrap.appendChild(
        pillGroup(
          "Export Format",
          "export-format",
          [
            ["card_v2", "Character Card v2 + Persona Studio"],
            ["lumiverse_persona", "Lumiverse Persona Export"],
          ],
          format,
          (val) => {
            format = val;
            renderBody();
          },
        ),
      );

      wrap.appendChild(
        el("div", {
          className: "ps-subtitle",
          text:
            format === "card_v2"
              ? "Exports a standard chara_card_v2 JSON: upload it straight into Lumiverse Characters (or SillyTavern) with all add-ons formatted into Description, OR import it back into Persona Studio with everything intact."
              : "Exports a Lumiverse native lumiverse_personas v1 JSON compatible with Persona Manager bulk import and Persona Studio.",
        }),
      );

      if (format === "card_v2") {
        wrap.appendChild(
          pillGroup(
            "Add-ons in Card Description",
            "export-desc-addons",
            [
              ["all", "All Add-ons"],
              ["enabled", "Enabled Only"],
              ["none", "None"],
            ],
            includeAddonsInDescription,
            (val) => {
              includeAddonsInDescription = val;
            },
          ),
        );
      }

      wrap.appendChild(
        el("div", { className: "ps-setting-pair" }, [
          togglePills("Include Studio Data (Folders, Regex, CSS)", "export-studio", includeStudioData, (v) => {
            includeStudioData = v;
          }),
          togglePills("Embed Avatar & Sprites", "export-images", includeImages, (v) => {
            includeImages = v;
            renderBody();
          }),
        ]),
      );

      if (includeImages && galleryCount > 0 && includeStudioData) {
        wrap.appendChild(
          togglePills(`Embed Gallery Images (${galleryCount})`, "export-gallery", includeGalleryImages, (v) => {
            includeGalleryImages = v;
          }),
        );
      }

      if (includeImages) {
        const imgBanner = buildPermBanner("images", "Embedding images");
        if (imgBanner) wrap.appendChild(imgBanner);
      }

      wrap.appendChild(
        el("div", { className: "ps-row" }, [
          el(
            "button",
            {
              className: "ps-btn ps-btn-primary",
              attrs: {
                type: "button",
                "data-ps-export-download-btn": "true",
                ...(exportBusy ? { disabled: "true" } : {}),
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
                    includeStudioData,
                  },
                });
              },
            },
            [svgIcon(EXPORT_ICON_SVG), el("span", { text: exportBusy ? "Exporting..." : "Download JSON" })],
          ),
          lastExportResult
            ? el("button", {
                className: "ps-btn ps-btn-sm",
                text: "Download Again",
                attrs: { type: "button", "data-ps-export-redownload": "true" },
                onClick: () => {
                  if (!lastExportResult) return;
                  triggerJsonDownload(lastExportResult.filename, lastExportResult.mimeType, lastExportResult.jsonText);
                },
              })
            : null,
          lastExportResult
            ? el("button", {
                className: "ps-btn ps-btn-sm",
                text: "Copy JSON",
                attrs: { type: "button", "data-ps-export-copy": "true" },
                onClick: async () => {
                  if (!lastExportResult) return;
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
                },
              })
            : null,
        ]),
      );

      if (exportStatusText) {
        wrap.appendChild(
          el("div", {
            className: exportStatusError ? "ps-banner-warn" : "ps-badge",
            attrs: { role: "status", "data-ps-export-status": "true" },
            text: exportStatusText,
          }),
        );
      }

      // 1-click direct save into Lumiverse Character Library
      const charSection = el("div", { className: "ps-card ps-col" }, [
        el("strong", { text: "Convert Directly to Character Card" }),
        el("span", {
          className: "ps-subtitle",
          text: "Creates a new Character Card in your Lumiverse library with your persona and attached add-ons formatted into Description.",
        }),
        buildPermBanner("characters", "Saving as a character card"),
        el("div", { className: "ps-row" }, [
          el(
            "button",
            {
              className: "ps-btn",
              attrs: {
                type: "button",
                "data-ps-export-to-char-btn": "true",
                ...(exportBusy ? { disabled: "true" } : {}),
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
                  includeAvatar: includeImages,
                });
              },
            },
            [svgIcon(CHARACTER_CARD_ICON_SVG), el("span", { text: "Save to Character Library" })],
          ),
        ]),
      ]);
      wrap.appendChild(charSection);

      modal.root.appendChild(wrap);
    };

    exportRerender = renderBody;
    renderBody();
  }

  function openImportModal(): void {
    closeActiveModal();
    let mode: "file" | "character" = "file";
    let cardFieldMode: CardFieldImportMode = "description";
    let importImages = true;
    let importStudioData = true;
    let switchToImported = false;
    let charSearch = "";
    let pickedFileName = "";
    let pickedJsonText = "";
    let parsedPreview: ParsedImportFile | null = null;
    importStatusText = "";
    importStatusError = false;
    importBusy = false;
    charactersError = "";

    const modal = ctx.ui.showModal({
      title: "Import Persona or Character Card",
      width: 520,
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

      wrap.appendChild(
        pillGroup(
          "Source",
          "import-source",
          [
            ["file", "JSON File"],
            ["character", "Character Library"],
          ],
          mode,
          (val) => {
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
          },
        ),
      );

      const personasPermBanner = buildPermBanner("personas", "Importing personas");
      if (personasPermBanner) wrap.appendChild(personasPermBanner);

      if (mode === "file") {
        wrap.appendChild(
          el("div", { className: "ps-row" }, [
            el(
              "button",
              {
                className: "ps-btn ps-btn-primary",
                attrs: {
                  type: "button",
                  "data-ps-import-pick-btn": "true",
                  ...(importBusy ? { disabled: "true" } : {}),
                },
                onClick: async () => {
                  try {
                    const files = await ctx.uploads.pickFile({
                      accept: [".json", "application/json"],
                      multiple: false,
                    });
                    if (files.length === 0 || stopped) return;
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
                },
              },
              [svgIcon(IMPORT_ICON_SVG), el("span", { text: pickedFileName ? "Choose Different JSON" : "Choose JSON File" })],
            ),
            pickedFileName ? el("span", { className: "ps-subtitle", text: pickedFileName }) : null,
          ]),
        );

        wrap.appendChild(
          el("div", {
            className: "ps-subtitle",
            text: "Supports Persona Studio JSON, Lumiverse Persona exports (with add-ons), and Character Card JSON (v1 / v2 / v3).",
          }),
        );

        if (parsedPreview) {
          const previewCard = el("div", { className: "ps-port-preview ps-col", attrs: { "data-ps-import-preview": parsedPreview.kind } }, [
            el("div", { className: "ps-row" }, [
              el("span", { className: "ps-badge", text: parsedPreview.formatLabel }),
              el("span", {
                className: "ps-subtitle",
                text: `${parsedPreview.entries.length} entr${parsedPreview.entries.length === 1 ? "y" : "ies"}`,
              }),
            ]),
            ...parsedPreview.entries.slice(0, 5).map((entry) => {
              const details: string[] = [];
              if (entry.localAddonCount > 0) details.push(`${entry.localAddonCount} local add-on(s)`);
              if (entry.globalAddonCount > 0) details.push(`${entry.globalAddonCount} global add-on(s)`);
              if (entry.folderCount > 0) details.push(`${entry.folderCount} folder(s)`);
              if (entry.regexCount > 0) details.push(`${entry.regexCount} regex(es)`);
              if (entry.hasStyle) {
                details.push(entry.styleMode === "box_studio" ? "Box Studio style" : "custom CSS / sig");
              }
              if (entry.imageCount > 0) details.push(`${entry.imageCount} image(s)`);
              if (entry.extraCardFields.length > 0) {
                details.push(`card fields: ${entry.extraCardFields.join(", ")}`);
              }
              return el("div", { className: "ps-col", attrs: { style: "gap:2px" } }, [
                el("strong", { text: entry.title ? `${entry.name} — ${entry.title}` : entry.name }),
                details.length > 0
                  ? el("span", { className: "ps-subtitle", text: details.join(" · ") })
                  : null,
              ]);
            }),
            parsedPreview.entries.length > 5
              ? el("span", { className: "ps-subtitle", text: `…and ${parsedPreview.entries.length - 5} more.` })
              : null,
          ]);
          wrap.appendChild(previewCard);

          const hasCardEntries = parsedPreview.entries.some((e) => e.kind === "character_card");
          const hasBundleEntries = parsedPreview.entries.some((e) => e.kind === "bundle");

          if (hasCardEntries) {
            wrap.appendChild(
              pillGroup(
                "Extra Character Card Fields",
                "import-card-mode",
                [
                  ["description", "Merge into Description"],
                  ["addons", "Turn into Local Add-ons"],
                ],
                cardFieldMode,
                (val) => {
                  cardFieldMode = val;
                },
              ),
            );
          }

          if (hasBundleEntries) {
            wrap.appendChild(
              el("div", { className: "ps-setting-pair" }, [
                togglePills("Import Studio Data", "import-studio", importStudioData, (v) => {
                  importStudioData = v;
                }),
                togglePills("Import Embedded Images", "import-images", importImages, (v) => {
                  importImages = v;
                }),
              ]),
            );
          }

          wrap.appendChild(
            togglePills("Switch to Imported Persona", "import-switch", switchToImported, (v) => {
              switchToImported = v;
            }),
          );

          wrap.appendChild(
            el("div", { className: "ps-row" }, [
              el(
                "button",
                {
                  className: "ps-btn ps-btn-primary",
                  attrs: {
                    type: "button",
                    "data-ps-import-confirm-btn": "true",
                    ...(importBusy ? { disabled: "true" } : {}),
                  },
                  onClick: async () => {
                    if (!pickedJsonText || importBusy) return;
                    importBusy = true;
                    importStatusError = false;
                    importStatusText = "Importing persona...";
                    renderBody();
                    try {
                      const transferId = `imp_${Date.now()}_${++sequence}`;
                      const totalParts = Math.max(1, Math.ceil(pickedJsonText.length / JSON_TRANSFER_PART_CHARS));
                      let lastAck: PersonaImportAck | null = null;
                      for (let i = 0; i < totalParts; i += 1) {
                        if (stopped) return;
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
                          switchToImported,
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
                      if (!stopped) renderBody();
                    }
                  },
                },
                [svgIcon(IMPORT_ICON_SVG), el("span", { text: importBusy ? "Importing..." : "Import Persona" })],
              ),
            ]),
          );
        }
      } else {
        // From Character Library tab
        const charsPermBanner = buildPermBanner("characters", "Reading your Character Library");
        if (charsPermBanner) wrap.appendChild(charsPermBanner);
        wrap.appendChild(
          pillGroup(
            "Extra Character Card Fields",
            "import-char-mode",
            [
              ["description", "Merge into Description"],
              ["addons", "Turn into Local Add-ons"],
            ],
            cardFieldMode,
            (val) => {
              cardFieldMode = val;
            },
          ),
        );
        wrap.appendChild(
          el("div", { className: "ps-setting-pair" }, [
            togglePills("Copy Card Avatar", "import-char-avatar", importImages, (v) => {
              importImages = v;
            }),
            togglePills("Switch to Imported Persona", "import-char-switch", switchToImported, (v) => {
              switchToImported = v;
            }),
          ]),
        );

        const searchInput = el("input", {
          className: "ps-input",
          attrs: { type: "text", placeholder: "Search character cards...", value: charSearch },
          onInput: (ev) => {
            charSearch = (ev.target as HTMLInputElement).value;
            renderCharList();
          },
        }) as HTMLInputElement;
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
          const filtered = (cachedCharacters ?? []).filter(
            (c) => !q || c.name.toLowerCase().includes(q) || c.tags.some((t) => t.toLowerCase().includes(q)),
          );
          if (filtered.length === 0) {
            listHost.appendChild(
              el("div", {
                className: "ps-empty",
                text: cachedCharacters ? "No matching character cards found." : "Grant permission or refresh to list characters.",
              }),
            );
            return;
          }
          for (const ch of filtered) {
            listHost.appendChild(
              el("div", { className: "ps-char-row", attrs: { "data-ps-import-char-id": ch.id } }, [
                el("div", { className: "ps-col", attrs: { style: "gap:2px;min-width:0;flex:1" } }, [
                  el("strong", { text: ch.name }),
                  ch.extraFields.length > 0
                    ? el("span", { className: "ps-subtitle", text: `Extra fields: ${ch.extraFields.join(", ")}` })
                    : ch.descriptionPreview
                      ? el("span", { className: "ps-subtitle", text: ch.descriptionPreview })
                      : null,
                ]),
                el(
                  "button",
                  {
                    className: "ps-btn ps-btn-sm ps-btn-primary",
                    text: "Convert",
                    attrs: {
                      type: "button",
                      "data-ps-convert-char-btn": ch.id,
                      ...(importBusy ? { disabled: "true" } : {}),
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
                        switchToImported,
                      });
                    },
                  },
                ),
              ]),
            );
          }
        };

        wrap.appendChild(
          el("div", { className: "ps-row" }, [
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
              },
            }),
          ]),
        );
        renderCharList();
        wrap.appendChild(listHost);
      }

      if (importStatusText) {
        wrap.appendChild(
          el("div", {
            className: importStatusError ? "ps-banner-warn" : "ps-badge",
            attrs: { role: "status", "data-ps-import-status": "true" },
            text: importStatusText,
          }),
        );
      }

      modal.root.appendChild(wrap);
    };

    importRerender = renderBody;
    renderBody();
  }

  function handleExportStart(msg: PersonaExportStartMsg): void {
    pendingExports.set(msg.exportId, {
      exportId: msg.exportId,
      filename: msg.filename,
      mimeType: msg.mimeType,
      totalParts: msg.totalParts,
      byteLength: msg.byteLength,
      summary: msg.summary,
      pieces: [],
    });
    if (activeModalKind === "export") {
      exportStatusError = false;
      exportStatusText = `Downloading ${msg.filename} (${formatByteSize(msg.byteLength)})...`;
      exportRerender?.();
    }
  }

  function handleExportPart(msg: PersonaExportPartMsg): void {
    const entry = pendingExports.get(msg.exportId);
    if (!entry) return;
    entry.pieces[msg.index] = msg.data;
    if (!msg.last) return;
    pendingExports.delete(msg.exportId);

    const jsonText = entry.pieces.join("");
    lastExportResult = {
      filename: entry.filename,
      mimeType: entry.mimeType,
      jsonText,
      summary: entry.summary,
    };
    exportBusy = false;
    const downloaded = triggerJsonDownload(entry.filename, entry.mimeType, jsonText);
    exportStatusError = false;
    exportStatusText = downloaded
      ? `${entry.summary} Saved ${entry.filename}.`
      : `${entry.summary} Click Copy JSON or Download Again to save ${entry.filename}.`;
    exportRerender?.();
  }

  function handleImportAck(msg: PersonaImportAck): void {
    if (pendingImportAck?.id === msg.transferId && pendingImportAck.index === msg.index) {
      pendingImportAck.finish(msg);
    }
  }

  function handleCharactersList(characters: CharacterSummaryForImport[]): void {
    cachedCharacters = characters;
    charactersLoading = false;
    charactersError = "";
    importRerender?.();
  }

  function handleSnapshotNotice(notice?: string): void {
    if (!notice) return;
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

  function handleError(action: string, message: string): void {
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
        error: "Extension closed.",
      });
      closeActiveModal();
    },
  };
}
