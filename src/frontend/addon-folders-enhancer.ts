import type { SpindleFrontendContext } from "lumiverse-spindle-types";
import {
  EXTENSION_ID,
  GLOBAL_ADDONS_BUCKET_ID,
  makeAddonAssignmentKey,
  type AddonFolder,
  type FrontendToBackendMessage,
  type PersonaStudioSnapshot,
  type PersonaSummary,
} from "../shared/types";
import type { StudioTabId } from "./chat-integration";
import { el, registerHostDomDecorator, svgIcon } from "./helpers";
import {
  CHEVRON_RIGHT_ICON_SVG,
  FOLDER_ICON_SVG,
  FOLDER_PLUS_ICON_SVG,
  POWER_ICON_SVG,
  WAND_ICON_SVG,
} from "./styles";

export interface AddonFoldersEnhancerCallbacks {
  getSnapshot: () => PersonaStudioSnapshot | null;
  send: (msg: FrontendToBackendMessage) => void;
  openStudio: (personaId: string, tab: StudioTabId) => void;
}

export interface AddonFoldersEnhancerController {
  syncFromSnapshot: (snapshot: PersonaStudioSnapshot | null) => void;
  attachComposerHost: (composerAncestor: Element | null) => void;
  destroy: () => void;
}

interface MatchedNativeAddonItem {
  element: HTMLElement;
  kind: "local" | "global";
  id: string;
  label: string;
  enabled: boolean;
  folderId: string | null;
}

function stampExt(node: HTMLElement, role: string): HTMLElement {
  node.setAttribute("data-spindle-ext", EXTENSION_ID);
  node.setAttribute("data-ps-native-role", role);
  return node;
}

function getPersonaBucketData(snapshot: PersonaStudioSnapshot, bucketId: string): {
  folders: AddonFolder[];
  assignments: Record<string, string>;
} {
  const data = snapshot.store.personas[bucketId];
  return {
    folders: [...(data?.addonFolders ?? [])].sort((a, b) => a.sortOrder - b.sortOrder),
    assignments: data?.addonFolderAssignments ?? {},
  };
}

function detectModalKindAndBucket(
  modalEl: Element,
  snapshot: PersonaStudioSnapshot,
): { kind: "persona" | "global"; bucketId: string; persona: PersonaSummary | null } | null {
  const hasPersonaOutlet = modalEl.querySelector('[id^="persona-addon-outlet-"]') !== null;
  const titleEl = modalEl.querySelector('[class*="title" i]');
  const titleText = (titleEl?.textContent ?? "").trim();
  const hasAddonCards = modalEl.querySelector('[class*="addonCard" i]') !== null;
  const hasGlobalIndicator = modalEl.querySelector('[class*="globalIndicator" i]') !== null;

  // Match PersonaAddonsModal (e.g., "Arisu — Add-Ons" or has persona-addon-outlet inputs)
  if (hasPersonaOutlet || /add-?ons/i.test(titleText)) {
    const isGlobalOnly =
      !hasPersonaOutlet
      && (/global\s+add-?ons/i.test(titleText) || (hasGlobalIndicator && !/—|-/.test(titleText)));
    if (isGlobalOnly) {
      return { kind: "global", bucketId: GLOBAL_ADDONS_BUCKET_ID, persona: null };
    }
    // Extract persona name before " — " or " - "
    const strippedName = titleText.replace(/\s*[—–-]\s*add-?ons.*$/i, "").trim();
    const matchedPersona =
      snapshot.personas.find((p) => p.name.trim().toLowerCase() === strippedName.toLowerCase())
      ?? snapshot.personas.find((p) => p.id === snapshot.activePersonaId)
      ?? snapshot.personas[0]
      ?? null;
    if (matchedPersona) {
      return { kind: "persona", bucketId: matchedPersona.id, persona: matchedPersona };
    }
  }

  if (hasAddonCards && hasGlobalIndicator) {
    return { kind: "global", bucketId: GLOBAL_ADDONS_BUCKET_ID, persona: null };
  }
  return null;
}

function extractNativeModalCards(
  bodyEl: Element,
  snapshot: PersonaStudioSnapshot,
  modalInfo: { kind: "persona" | "global"; bucketId: string; persona: PersonaSummary | null },
  assignments: Record<string, string>,
): MatchedNativeAddonItem[] {
  const cards = Array.from(bodyEl.children).filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement
      && !child.hasAttribute("data-spindle-ext")
      && /addonCard/i.test(child.className),
  );
  const items: MatchedNativeAddonItem[] = [];
  const usedLocalIds = new Set<string>();
  const usedGlobalIds = new Set<string>();

  const localAddons = modalInfo.persona?.localAddons ?? [];
  const globalByLabel = new Map<string, string[]>();
  for (const g of snapshot.globalAddons) {
    const k = g.label.trim().toLowerCase();
    const list = globalByLabel.get(k) ?? [];
    list.push(g.id);
    globalByLabel.set(k, list);
  }

  for (const card of cards) {
    const isGlobalCard =
      modalInfo.kind === "global" || /addonCardGlobal/i.test(card.className);
    const outletInput = card.querySelector('input[id^="persona-addon-outlet-"]');
    const labelInput = card.querySelector('input[class*="addonLabelInput" i]') as HTMLInputElement | null;
    const globalLabelSpan = card.querySelector('[class*="globalAddonLabel" i]');
    const label = (labelInput?.value ?? globalLabelSpan?.textContent ?? "").trim();

    let addonId: string | null = null;
    const kind: "local" | "global" = isGlobalCard ? "global" : "local";

    if (kind === "local") {
      if (outletInput?.id) {
        addonId = outletInput.id.slice("persona-addon-outlet-".length);
      }
      if (!addonId) {
        const match = localAddons.find(
          (a) => !usedLocalIds.has(a.id) && a.label.trim().toLowerCase() === label.toLowerCase(),
        );
        addonId = match?.id ?? null;
      }
      if (addonId) usedLocalIds.add(addonId);
    } else {
      const candidates = globalByLabel.get(label.toLowerCase()) ?? [];
      addonId = candidates.find((id) => !usedGlobalIds.has(id)) ?? candidates[0] ?? null;
      if (addonId) usedGlobalIds.add(addonId);
    }

    if (!addonId) continue;
    const enabled = !/addonCardDisabled/i.test(card.className);
    const folderId = assignments[makeAddonAssignmentKey(kind, addonId)] ?? null;
    items.push({ element: card, kind, id: addonId, label, enabled, folderId });
  }

  return items;
}

function extractPopoverAddonButtons(
  popoverEl: Element,
  snapshot: PersonaStudioSnapshot,
  persona: PersonaSummary,
  assignments: Record<string, string>,
): MatchedNativeAddonItem[] {
  const buttons = Array.from(popoverEl.children).filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement
      && child.tagName === "BUTTON"
      && !child.hasAttribute("data-spindle-ext")
      && /popRowBtn/i.test(child.className),
  );
  const dividerIdx = Array.from(popoverEl.children).findIndex(
    (c) => /popDivider|quickSetName/i.test((c as HTMLElement).className ?? ""),
  );

  const globalLabelMap = new Map(snapshot.globalAddons.map((g) => [g.id, g.label]));
  const attachedGlobals = persona.attachedGlobalAddons.map((att) => ({
    id: att.id,
    label: (globalLabelMap.get(att.id) ?? "").trim(),
  }));

  const usedLocal = new Set<string>();
  const usedGlobal = new Set<string>();
  const items: MatchedNativeAddonItem[] = [];

  for (const btn of buttons) {
    const childIdx = Array.from(popoverEl.children).indexOf(btn);
    const preferGlobal = dividerIdx !== -1 && childIdx > dividerIdx;
    const textSpans = Array.from(btn.querySelectorAll('[class*="personaMain" i] span'));
    const labelText = (textSpans[textSpans.length - 1]?.textContent ?? btn.textContent ?? "")
      .replace(/\b(ON|OFF)\s*$/i, "")
      .trim();
    const metaText = (btn.querySelector('[class*="popMeta" i]')?.textContent ?? "").trim().toUpperCase();
    const enabled = metaText === "ON" || /popRowBtnActive/i.test(btn.className);

    let kind: "local" | "global" = preferGlobal ? "global" : "local";
    let addonId: string | null = null;

    if (!preferGlobal) {
      const localMatch = persona.localAddons.find(
        (a) => !usedLocal.has(a.id) && a.label.trim().toLowerCase() === labelText.toLowerCase(),
      );
      if (localMatch) {
        addonId = localMatch.id;
        usedLocal.add(localMatch.id);
      }
    }
    if (!addonId) {
      const globalMatch = attachedGlobals.find(
        (g) => !usedGlobal.has(g.id) && g.label.toLowerCase() === labelText.toLowerCase(),
      );
      if (globalMatch) {
        kind = "global";
        addonId = globalMatch.id;
        usedGlobal.add(globalMatch.id);
      }
    }
    if (!addonId && preferGlobal) {
      const localFallback = persona.localAddons.find(
        (a) => !usedLocal.has(a.id) && a.label.trim().toLowerCase() === labelText.toLowerCase(),
      );
      if (localFallback) {
        kind = "local";
        addonId = localFallback.id;
        usedLocal.add(localFallback.id);
      }
    }

    if (!addonId) continue;
    const folderId = assignments[makeAddonAssignmentKey(kind, addonId)] ?? null;
    items.push({ element: btn, kind, id: addonId, label: labelText, enabled, folderId });
  }

  return items;
}

export function createAddonFoldersEnhancer(
  ctx: SpindleFrontendContext,
  callbacks: AddonFoldersEnhancerCallbacks,
): AddonFoldersEnhancerController {
  const disposers: Array<() => void> = [];

  // Track active native modal anchors (from canonical `modal_header_actions`)
  interface TrackedModalState {
    root: HTMLElement;
    modalEl: Element;
    selectedFilter: string; // "all" | "uncategorized" | folderId
    showCreateRow: boolean;
    lastSignature: string;
    bodyEl: HTMLElement | null;
    touchedCards: Set<HTMLElement>;
    injectedBodyNodes: Set<HTMLElement>;
    injectedCardRows: Set<HTMLElement>;
    bodyObserver: MutationObserver | null;
  }
  const trackedModals = new Map<HTMLElement, TrackedModalState>();

  // Track InputArea native addons popover
  let composerRoot: Element | null = null;
  let composerObserver: MutationObserver | null = null;
  let popoverApplying = false;
  let lastPopoverSig = "";
  let currentPopoverEl: HTMLElement | null = null;
  const popoverTouchedRows = new Set<HTMLElement>();
  const popoverInjectedNodes = new Set<HTMLElement>();
  // Local transient collapse overrides for instant snappy clicks in popover/modals
  const localCollapsedOverrides = new Map<string, boolean>();
  let uncategorizedCollapsed = false;

  function isFolderCollapsed(bucketId: string, folder: AddonFolder): boolean {
    const key = `${bucketId}:${folder.id}`;
    return localCollapsedOverrides.has(key) ? localCollapsedOverrides.get(key)! : folder.collapsed;
  }

  function toggleFolderCollapse(bucketId: string, folderId: string): void {
    const liveFolder = callbacks
      .getSnapshot()
      ?.store.personas[bucketId]?.addonFolders.find((f) => f.id === folderId);
    const current = liveFolder
      ? isFolderCollapsed(bucketId, liveFolder)
      : Boolean(localCollapsedOverrides.get(`${bucketId}:${folderId}`));
    const next = !current;
    localCollapsedOverrides.set(`${bucketId}:${folderId}`, next);
    callbacks.send({
      type: "ps:folders:update",
      personaId: bucketId,
      folderId,
      patch: { collapsed: next },
    });
    refreshAll(callbacks.getSnapshot());
  }

  // -------------------------------------------------------------------------
  // 1. Native Add-Ons Library Modal Enhancer (PersonaAddonsModal & GlobalAddonsLibraryModal)
  // -------------------------------------------------------------------------
  function cleanupModalArtifacts(state: TrackedModalState): void {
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

  function syncNativeModal(state: TrackedModalState, snapshot: PersonaStudioSnapshot | null): void {
    if (!snapshot) return;
    const modalInfo = detectModalKindAndBucket(state.modalEl, snapshot);
    if (!modalInfo) {
      if (state.lastSignature !== "") {
        state.lastSignature = "";
        state.root.innerHTML = "";
        cleanupModalArtifacts(state);
      }
      return;
    }

    const bodyEl = state.modalEl.querySelector('[class*="body" i]') as HTMLElement | null;
    if (!bodyEl) return;
    state.bodyEl = bodyEl;

    // Watch modal body for async add-on load completion (PersonaAddonsModal fetches addons after mount)
    if (!state.bodyObserver && typeof MutationObserver !== "undefined") {
      const obs = new MutationObserver(() => {
        if (popoverApplying) return;
        syncNativeModal(state, callbacks.getSnapshot());
      });
      obs.observe(bodyEl, { childList: true });
      state.bodyObserver = obs;
    }

    const { folders, assignments } = getPersonaBucketData(snapshot, modalInfo.bucketId);
    const validFolderIds = new Set(folders.map((f) => f.id));
    const cards = extractNativeModalCards(bodyEl, snapshot, modalInfo, assignments);

    // Clear stale filter if folder was deleted
    if (
      state.selectedFilter !== "all"
      && state.selectedFilter !== "uncategorized"
      && !validFolderIds.has(state.selectedFilter)
    ) {
      state.selectedFilter = "all";
    }

    const sig = JSON.stringify({
      bucketId: modalInfo.bucketId,
      filter: state.selectedFilter,
      showCreateRow: state.showCreateRow,
      uncatCollapsed: uncategorizedCollapsed,
      folders: folders.map((f) => [f.id, f.name, f.color, isFolderCollapsed(modalInfo.bucketId, f)]),
      cards: cards.map((c) => [c.kind, c.id, c.folderId, c.enabled]),
    });
    if (sig === state.lastSignature) return;
    state.lastSignature = sig;

    popoverApplying = true;
    try {
      // 1. Render Folder Filter & Creation Bar in `modal_header_actions`
      state.root.innerHTML = "";
      const bar = el("div", {
        className: "ps-native-folder-bar",
        attrs: { "data-ps-native-modal-folders": modalInfo.bucketId },
      });

      const countsByFolder = new Map<string, number>();
      let uncatCount = 0;
      for (const c of cards) {
        if (c.folderId && validFolderIds.has(c.folderId)) {
          countsByFolder.set(c.folderId, (countsByFolder.get(c.folderId) ?? 0) + 1);
        } else {
          uncatCount += 1;
        }
      }

      const chips = el("div", { className: "ps-native-folder-chips" }, [
        el(
          "button",
          {
            className: state.selectedFilter === "all" ? "ps-folder-chip ps-active" : "ps-folder-chip",
            attrs: { type: "button", "data-ps-modal-filter": "all" },
            onClick: () => {
              state.selectedFilter = "all";
              syncNativeModal(state, callbacks.getSnapshot());
            },
          },
          [
            svgIcon(FOLDER_ICON_SVG),
            el("span", { text: "All" }),
            el("span", { className: "ps-folder-count", text: String(cards.length) }),
          ],
        ),
        ...folders.map((folder) =>
          el(
            "button",
            {
              className:
                state.selectedFilter === folder.id ? "ps-folder-chip ps-active" : "ps-folder-chip",
              attrs: { type: "button", "data-ps-modal-filter": folder.id },
              onClick: () => {
                state.selectedFilter = folder.id;
                syncNativeModal(state, callbacks.getSnapshot());
              },
            },
            [
              el("span", { className: "ps-folder-dot", attrs: { style: `background:${folder.color}` } }),
              el("span", { text: folder.name }),
              el("span", {
                className: "ps-folder-count",
                text: String(countsByFolder.get(folder.id) ?? 0),
              }),
            ],
          ),
        ),
        folders.length > 0
          ? el(
              "button",
              {
                className:
                  state.selectedFilter === "uncategorized"
                    ? "ps-folder-chip ps-active"
                    : "ps-folder-chip",
                attrs: { type: "button", "data-ps-modal-filter": "uncategorized" },
                onClick: () => {
                  state.selectedFilter = "uncategorized";
                  syncNativeModal(state, callbacks.getSnapshot());
                },
              },
              [
                el("span", { text: "Uncategorized" }),
                el("span", { className: "ps-folder-count", text: String(uncatCount) }),
              ],
            )
          : null,
        el(
          "button",
          {
            className: "ps-btn ps-btn-icon",
            attrs: {
              type: "button",
              title: "Create Add-on Folder",
              "aria-label": "Create Add-on Folder",
              "data-ps-modal-new-folder-btn": "true",
            },
            onClick: () => {
              state.showCreateRow = !state.showCreateRow;
              syncNativeModal(state, callbacks.getSnapshot());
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
              "data-ps-modal-autogroup-btn": "true",
            },
            onClick: () => {
              callbacks.send({ type: "ps:folders:auto_group", personaId: modalInfo.bucketId });
            },
          },
          [svgIcon(WAND_ICON_SVG)],
        ),
      ]);
      bar.appendChild(chips);

      if (state.showCreateRow) {
        const nameInput = el("input", {
          className: "ps-input",
          attrs: {
            type: "text",
            placeholder: "Folder name (e.g. Outfits, Abilities)",
            "data-ps-modal-folder-name": "true",
          },
        }) as HTMLInputElement;
        const colorInput = el("input", {
          className: "ps-input",
          attrs: { type: "color", value: "#8b7cf8" },
        }) as HTMLInputElement;
        bar.appendChild(
          el("div", { className: "ps-row" }, [
            nameInput,
            colorInput,
            el("button", {
              className: "ps-btn ps-btn-sm ps-btn-primary",
              text: "Create",
              attrs: { type: "button", "data-ps-modal-folder-submit": "true" },
              onClick: () => {
                const name = nameInput.value.trim();
                if (!name) return;
                state.showCreateRow = false;
                callbacks.send({
                  type: "ps:folders:create",
                  personaId: modalInfo.bucketId,
                  name,
                  color: colorInput.value,
                });
              },
            }),
          ]),
        );
      }

      state.root.appendChild(bar);
      state.root.style.order = "1";

      // 2. Non-destructively organize `.addonCard` elements in `.body` via CSS flex order + collapsible headers
      cleanupModalArtifacts(state);

      // Place folder bar cleanly right below the modal's title header (`ModalShell` is flex-column)
      const modalHeaderEl = state.modalEl.querySelector(':scope > [class*="header" i]') as HTMLElement | null;
      const modalFooterEl = state.modalEl.querySelector(':scope > [class*="footer" i]') as HTMLElement | null;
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

      // Place our folder bar smoothly right below the modal header visually (order: 0 on header, 1 on bar, 2 on body)
      const hasFolders = folders.length > 0;
      if (hasFolders && cards.length > 0) {
        // Assign base order to non-card native elements so section add buttons stay neatly at the end
        const folderOrderBase = new Map<string, number>();
        folders.forEach((f, idx) => folderOrderBase.set(f.id, 100 + idx * 100));
        const uncatBase = 100 + folders.length * 100;

        // Render collapsible folder accordion headers inside body when showing "All"
        if (state.selectedFilter === "all") {
          for (const folder of folders) {
            const members = cards.filter((c) => c.folderId === folder.id);
            if (members.length === 0) continue;
            const collapsed = isFolderCollapsed(modalInfo.bucketId, folder);
            const activeMembers = members.filter((m) => m.enabled).length;
            const headerRow = stampExt(
              el("div", {
                className: "ps-folder-header-row",
                attrs: {
                  "data-ps-native-folder-header": folder.id,
                  style: `order:${folderOrderBase.get(folder.id)!}`,
                },
              }, [
                el(
                  "button",
                  {
                    className: "ps-folder-accordion-btn",
                    attrs: { type: "button", "data-ps-accordion-toggle": folder.id },
                    onClick: () => toggleFolderCollapse(modalInfo.bucketId, folder.id),
                  },
                  [
                    svgIcon(
                      CHEVRON_RIGHT_ICON_SVG,
                      collapsed ? "ps-folder-chevron" : "ps-folder-chevron ps-folder-chevron-open",
                    ),
                    svgIcon(FOLDER_ICON_SVG, undefined, folder.color),
                    el("span", { className: "ps-folder-name", text: folder.name }),
                    el("span", {
                      className: "ps-folder-count",
                      text: `${activeMembers}/${members.length}`,
                    }),
                  ],
                ),
              ]),
              "modal-folder-header",
            );
            bodyEl.appendChild(headerRow);
            state.injectedBodyNodes.add(headerRow);
          }

          if (uncatCount > 0) {
            const uncatHeader = stampExt(
              el("div", {
                className: "ps-folder-header-row",
                attrs: {
                  "data-ps-native-folder-header": "uncategorized",
                  style: `order:${uncatBase}`,
                },
              }, [
                el(
                  "button",
                  {
                    className: "ps-folder-accordion-btn",
                    attrs: { type: "button", "data-ps-accordion-toggle": "uncategorized" },
                    onClick: () => {
                      uncategorizedCollapsed = !uncategorizedCollapsed;
                      syncNativeModal(state, callbacks.getSnapshot());
                    },
                  },
                  [
                    svgIcon(
                      CHEVRON_RIGHT_ICON_SVG,
                      uncategorizedCollapsed
                        ? "ps-folder-chevron"
                        : "ps-folder-chevron ps-folder-chevron-open",
                    ),
                    svgIcon(FOLDER_ICON_SVG),
                    el("span", { className: "ps-folder-name", text: "Uncategorized" }),
                    el("span", { className: "ps-folder-count", text: String(uncatCount) }),
                  ],
                ),
              ]),
              "modal-folder-header",
            );
            bodyEl.appendChild(uncatHeader);
            state.injectedBodyNodes.add(uncatHeader);
          }
        }

        // Order & hide/show native cards WITHOUT ever reparenting them out of React's `.body`!
        const seqByBucket = new Map<string, number>();
        for (const card of cards) {
          const validFolder = card.folderId && validFolderIds.has(card.folderId)
            ? folders.find((f) => f.id === card.folderId) ?? null
            : null;
          const bucketKey = validFolder ? validFolder.id : "uncategorized";
          const seq = (seqByBucket.get(bucketKey) ?? 0) + 1;
          seqByBucket.set(bucketKey, seq);

          const baseOrder = validFolder ? folderOrderBase.get(validFolder.id)! : uncatBase;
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

        // Push native non-card footer controls (Add button / Attach button) to bottom of flex column
        for (const child of Array.from(bodyEl.children)) {
          if (!(child instanceof HTMLElement)) continue;
          if (child.hasAttribute("data-spindle-ext")) continue;
          if (/addonCard/i.test(child.className)) continue;
          if (/sectionAddRow|sectionDivider/i.test(child.className)) {
            child.style.order = String(uncatBase + 500);
            state.touchedCards.add(child);
          }
        }
      }

      // 3. Attach compact inline Folder selector row on each native `.addonCard` (cleaned up cleanly on unmount)
      if (folders.length > 0) {
        for (const card of cards) {
          const folderSelect = el(
            "select",
            {
              className: "ps-native-folder-select",
              attrs: {
                "aria-label": `Folder for ${card.label || card.id}`,
                "data-ps-card-folder-select": card.id,
              },
              onChange: (ev) => {
                const nextFolderId = (ev.target as HTMLSelectElement).value || null;
                callbacks.send({
                  type: "ps:folders:assign",
                  personaId: modalInfo.bucketId,
                  addonKind: card.kind,
                  addonId: card.id,
                  folderId: nextFolderId,
                });
              },
            },
            [
              el("option", { text: "Uncategorized", attrs: { value: "" } }),
              ...folders.map((f) => el("option", { text: f.name, attrs: { value: f.id } })),
            ],
          ) as HTMLSelectElement;
          folderSelect.value =
            card.folderId && validFolderIds.has(card.folderId) ? card.folderId : "";

          const row = stampExt(
            el("div", { className: "ps-native-card-folder-row" }, [
              svgIcon(FOLDER_ICON_SVG),
              folderSelect,
            ]),
            "card-folder-row",
          );
          card.element.appendChild(row);
          state.injectedCardRows.add(row);
        }
      }
    } finally {
      popoverApplying = false;
    }
  }

  // Register canonical `modal_header_actions` decorator
  disposers.push(
    registerHostDomDecorator(ctx, {
      mount: "modal_header_actions",
      priority: 15,
      render(root) {
        const modalEl = root.parentElement?.parentElement ?? root.parentElement;
        if (!modalEl) return;
        const state: TrackedModalState = {
          root,
          modalEl,
          selectedFilter: "all",
          showCreateRow: false,
          lastSignature: "",
          bodyEl: null,
          touchedCards: new Set(),
          injectedBodyNodes: new Set(),
          injectedCardRows: new Set(),
          bodyObserver: null,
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
        if (!state) return;
        syncNativeModal(state, callbacks.getSnapshot());
      },
    }),
  );

  // -------------------------------------------------------------------------
  // 2. Native Input Box "Persona Add-Ons" Popover Enhancer (Image 2)
  // -------------------------------------------------------------------------
  function cleanupPopoverArtifacts(): void {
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

  function syncInputAddonPopover(snapshot: PersonaStudioSnapshot | null): void {
    if (popoverApplying) return;
    const scopeRoot = composerRoot ?? document.body;
    const headerEl = scopeRoot.querySelector('[class*="addonPopoverHeader" i]') as HTMLElement | null;
    const popoverEl = headerEl?.parentElement as HTMLElement | null;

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
    if (!persona) return;

    const { folders, assignments } = getPersonaBucketData(snapshot, persona.id);
    const validFolderIds = new Set(folders.map((f) => f.id));
    const rows = extractPopoverAddonButtons(popoverEl, snapshot, persona, assignments);

    const sig = JSON.stringify({
      personaId: persona.id,
      uncatCollapsed: uncategorizedCollapsed,
      folders: folders.map((f) => [f.id, f.name, f.color, isFolderCollapsed(persona.id, f)]),
      rows: rows.map((r) => [r.kind, r.id, r.folderId, r.enabled]),
    });
    if (sig === lastPopoverSig) return;
    lastPopoverSig = sig;

    popoverApplying = true;
    try {
      cleanupPopoverArtifacts();
      lastPopoverSig = sig;

      // Pin native popover header & create form at the very top
      headerEl.style.order = "-200";
      popoverTouchedRows.add(headerEl);
      for (const child of Array.from(popoverEl.children)) {
        if (!(child instanceof HTMLElement)) continue;
        if (/addonCreateForm/i.test(child.className)) {
          child.style.order = "-150";
          popoverTouchedRows.add(child);
        }
      }

      // Inject compact Folder / Auto-Group icon actions inside `.addonPopoverHeader`
      const headerTools = stampExt(
        el("span", { className: "ps-row", attrs: { style: "margin-left:auto;margin-right:4px" } }, [
          el(
            "button",
            {
              className: "ps-popover-folder-toggle",
              attrs: {
                type: "button",
                title: 'Auto-group add-ons by "Prefix : Name"',
                "aria-label": "Auto-group add-ons",
                "data-ps-popover-autogroup": "true",
              },
              onClick: (ev) => {
                ev.stopPropagation();
                callbacks.send({ type: "ps:folders:auto_group", personaId: persona.id });
              },
            },
            [svgIcon(WAND_ICON_SVG)],
          ),
          el(
            "button",
            {
              className: "ps-popover-folder-toggle",
              attrs: {
                type: "button",
                title: "Manage Add-on Folders",
                "aria-label": "Manage Add-on Folders",
                "data-ps-popover-manage-folders": "true",
              },
              onClick: (ev) => {
                ev.stopPropagation();
                callbacks.openStudio(persona.id, "folders");
              },
            },
            [svgIcon(FOLDER_ICON_SVG)],
          ),
        ]),
        "popover-header-tools",
      );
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

      // Hide native global-divider when organizing into unified folders so categories stay sleek
      for (const child of Array.from(popoverEl.children)) {
        if (!(child instanceof HTMLElement)) continue;
        if (child.hasAttribute("data-spindle-ext")) continue;
        if (/popDivider|quickSetName/i.test(child.className)) {
          child.style.display = "none";
          popoverTouchedRows.add(child);
        }
      }

      const folderOrderBase = new Map<string, number>();
      folders.forEach((f, idx) => folderOrderBase.set(f.id, 100 + idx * 100));
      const uncatBase = 100 + folders.length * 100;

      // Render collapsible Connection-Folder-style headers in the popover!
      for (const folder of folders) {
        const members = rows.filter((r) => r.folderId === folder.id);
        if (members.length === 0) continue;
        const collapsed = isFolderCollapsed(persona.id, folder);
        const onCount = members.filter((m) => m.enabled).length;
        const allOn = onCount === members.length;

        const folderHeader = stampExt(
          el(
            "div",
            {
              className: "ps-popover-folder-row",
              attrs: {
                "data-ps-popover-folder": folder.id,
                style: `order:${folderOrderBase.get(folder.id)!}`,
              },
            },
            [
              el(
                "button",
                {
                  className: "ps-popover-folder-btn",
                  attrs: { type: "button", "data-ps-popover-folder-toggle": folder.id },
                  onClick: (ev) => {
                    ev.stopPropagation();
                    toggleFolderCollapse(persona.id, folder.id);
                  },
                },
                [
                  svgIcon(
                    CHEVRON_RIGHT_ICON_SVG,
                    collapsed ? "ps-folder-chevron" : "ps-folder-chevron ps-folder-chevron-open",
                  ),
                  svgIcon(FOLDER_ICON_SVG, undefined, folder.color),
                  el("span", { className: "ps-folder-name", text: folder.name }),
                  el("span", { className: "ps-folder-count", text: `${onCount}/${members.length}` }),
                ],
              ),
              el(
                "button",
                {
                  className: onCount > 0 ? "ps-popover-folder-toggle ps-on" : "ps-popover-folder-toggle",
                  attrs: {
                    type: "button",
                    title: allOn ? `Disable all in ${folder.name}` : `Enable all in ${folder.name}`,
                    "aria-label": allOn ? `Disable all in ${folder.name}` : `Enable all in ${folder.name}`,
                    "data-ps-popover-bulk-toggle": folder.id,
                  },
                  onClick: (ev) => {
                    ev.stopPropagation();
                    const targetEnabled = !allOn;
                    // Click native Lumiverse buttons so chat.metadata.persona_addon_states updates natively!
                    for (const m of members) {
                      if (m.enabled !== targetEnabled) {
                        m.element.click();
                      }
                    }
                  },
                },
                [svgIcon(POWER_ICON_SVG)],
              ),
            ],
          ),
          "popover-folder-header",
        );
        popoverEl.appendChild(folderHeader);
        popoverInjectedNodes.add(folderHeader);
      }

      const uncatMembers = rows.filter((r) => !r.folderId || !validFolderIds.has(r.folderId));
      if (uncatMembers.length > 0) {
        const uncatOn = uncatMembers.filter((m) => m.enabled).length;
        const uncatRow = stampExt(
          el(
            "div",
            {
              className: "ps-popover-folder-row",
              attrs: {
                "data-ps-popover-folder": "uncategorized",
                style: `order:${uncatBase}`,
              },
            },
            [
              el(
                "button",
                {
                  className: "ps-popover-folder-btn",
                  attrs: { type: "button", "data-ps-popover-folder-toggle": "uncategorized" },
                  onClick: (ev) => {
                    ev.stopPropagation();
                    uncategorizedCollapsed = !uncategorizedCollapsed;
                    syncInputAddonPopover(callbacks.getSnapshot());
                  },
                },
                [
                  svgIcon(
                    CHEVRON_RIGHT_ICON_SVG,
                    uncategorizedCollapsed
                      ? "ps-folder-chevron"
                      : "ps-folder-chevron ps-folder-chevron-open",
                  ),
                  svgIcon(FOLDER_ICON_SVG),
                  el("span", { className: "ps-folder-name", text: "Uncategorized" }),
                  el("span", {
                    className: "ps-folder-count",
                    text: `${uncatOn}/${uncatMembers.length}`,
                  }),
                ],
              ),
            ],
          ),
          "popover-folder-header",
        );
        popoverEl.appendChild(uncatRow);
        popoverInjectedNodes.add(uncatRow);
      }

      // Apply flex order & collapsed visibility to native `<button>` rows WITHOUT reparenting them!
      const seqByBucket = new Map<string, number>();
      for (const row of rows) {
        const folder =
          row.folderId && validFolderIds.has(row.folderId)
            ? folders.find((f) => f.id === row.folderId) ?? null
            : null;
        const bucketKey = folder ? folder.id : "uncategorized";
        const seq = (seqByBucket.get(bucketKey) ?? 0) + 1;
        seqByBucket.set(bucketKey, seq);

        const baseOrder = folder ? folderOrderBase.get(folder.id)! : uncatBase;
        row.element.style.order = String(baseOrder + seq);
        const collapsed = folder ? isFolderCollapsed(persona.id, folder) : uncategorizedCollapsed;
        row.element.style.display = collapsed ? "none" : "";
        popoverTouchedRows.add(row.element);
      }
    } finally {
      popoverApplying = false;
    }
  }

  function attachComposerHost(composerAncestor: Element | null): void {
    const target =
      composerAncestor?.closest('[data-component="InputArea"]')
      ?? composerAncestor?.closest('[class*="inputArea" i]')
      ?? composerAncestor?.parentElement?.parentElement
      ?? null;
    if (target === composerRoot) {
      syncInputAddonPopover(callbacks.getSnapshot());
      return;
    }
    composerObserver?.disconnect();
    composerObserver = null;
    composerRoot = target;
    if (composerRoot && typeof MutationObserver !== "undefined") {
      composerObserver = new MutationObserver(() => {
        if (popoverApplying) return;
        syncInputAddonPopover(callbacks.getSnapshot());
      });
      composerObserver.observe(composerRoot, { childList: true, subtree: true });
    }
    syncInputAddonPopover(callbacks.getSnapshot());
  }

  function refreshAll(snapshot: PersonaStudioSnapshot | null): void {
    for (const state of trackedModals.values()) {
      syncNativeModal(state, snapshot);
    }
    syncInputAddonPopover(snapshot);
  }

  function syncFromSnapshot(snapshot: PersonaStudioSnapshot | null): void {
    // Reconcile optimistic collapse overrides once backend catches up
    if (snapshot) {
      for (const [key, overrideVal] of [...localCollapsedOverrides]) {
        const [bucketId, folderId] = key.split(":");
        const serverFolder = snapshot.store.personas[bucketId]?.addonFolders.find(
          (f) => f.id === folderId,
        );
        if (!serverFolder || serverFolder.collapsed === overrideVal) {
          localCollapsedOverrides.delete(key);
        }
      }
    }
    refreshAll(snapshot);
  }

  function destroy(): void {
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
    destroy,
  };
}
