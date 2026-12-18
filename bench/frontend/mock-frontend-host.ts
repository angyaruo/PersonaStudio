import { resolve } from "node:path";
import createDOMPurify from "dompurify";
import { JSDOM, type DOMWindow } from "jsdom";
import {
  SPINDLE_HOST_CAPABILITIES,
  type SpindleAppMountHandle,
  type SpindleAppMountOptions,
  type SpindleCharacterEditorTabHandle,
  type SpindleCharacterEditorTabOptions,
  type SpindleComponentsHelper,
  type SpindleConfirmOptions,
  type SpindleConfirmResult,
  type SpindleContextMenuOptions,
  type SpindleContextMenuResult,
  type SpindleDockEdge,
  type SpindleDockPanelHandle,
  type SpindleDockPanelOptions,
  type SpindleDOMHelper,
  type SpindleDrawerTabHandle,
  type SpindleDrawerTabOptions,
  type SpindleFloatWidgetHandle,
  type SpindleFloatWidgetOptions,
  type SpindleFrontendContext,
  type SpindleFrontendModule,
  type SpindleFrontendWidgetTarget,
  type SpindleHostDescriptorV1,
  type SpindleHostLocale,
  type SpindleInputBarActionHandle,
  type SpindleInputBarActionOptions,
  type SpindleManifest,
  type SpindleModalHandle,
  type SpindleModalOptions,
  type SpindleMountPoint,
  type SpindlePresetEditorTabHandle,
  type SpindlePresetEditorTabOptions,
  type SpindleSandboxFrameHandle,
  type SpindleSandboxFrameOptions,
  type SpindleTabLocation,
  type SpindleTouchScrollMode,
  type SpindleUploadFile,
  type SpindleWidgetFrontendModule,
} from "lumiverse-spindle-types";
import { cloneIpcPayload } from "../backend/serialization";
import { auditExtensionStylesheet, validateCssValue } from "./css-validator";

export const HOST_MOUNT_POINTS = [
  "chat_header_left",
  "chat_header_center",
  "chat_header_right",
  "chat_top_dock",
  "chat_bottom_dock",
  "chat_surface_side",
  "chat_sidebar_left",
  "chat_sidebar_right",
  "chat_stream_before",
  "chat_stream_after",
  "chat_empty_state",
  "chat_composer_above",
  "chat_composer_below",
  "chat_input_tools_left",
  "chat_input_tools_right",
  "chat_actions",
  "chat_toolbar",
  "message_header",
  "message_body_before",
  "message_body_after",
  "message_footer",
  "message_actions",
  "message_edit_actions",
  "message_context_menu",
  "message_swipe_indicators",
  "landing_header",
  "landing_hero",
  "landing_characters",
  "landing_recent_chats",
  "landing_footer",
  "sidebar_top",
  "sidebar_bottom",
  "drawer_tab",
  "drawer_header_actions",
  "drawer_footer",
  "character_editor_tab",
  "character_browser_card_actions",
  "preset_editor_tab",
  "preset_editor_toolbar",
  "persona_editor_tab",
  "world_book_entry_table",
  "world_book_entry_row",
  "world_book_entry_editor",
  "world_book_entry_toolbar",
  "lorebook_workspace",
  "lorebook_half_workspace",
  "loom_builder_toolbar",
  "loom_block_editor_actions",
  "loom_builder_inspector",
  "regex_entry_row",
  "settings_tab",
  "settings_section",
  "settings_card_actions",
  "settings_extensions",
  "modal_header_actions",
  "modal_footer_actions",
  "command_palette_actions",
  "manage_chats_actions",
  "prompt_variables_toolbar",
] as const;

export const LEGACY_HOST_MOUNT_POINTS = [
  "sidebar",
  "chat_column_top",
  "landing_toolbar",
  "landing_main",
  "landing_chats",
] as const;

const CANONICAL_MOUNT_SET = new Set<string>(HOST_MOUNT_POINTS);
const LEGACY_MOUNT_SET = new Set<string>(LEGACY_HOST_MOUNT_POINTS);

const DATA_ATTR = "data-spindle-ext";
const DATA_INJ_ATTR = "data-spindle-inj-id";
const DATA_MSG_ID_ATTR = "data-message-id";
const FORBIDDEN_CREATE_TAGS = new Set(["iframe", "frame", "object", "embed"]);
const FORBIDDEN_SANITIZE_TAGS = ["iframe", "frame", "object", "embed", "form"];
const FORBIDDEN_SANITIZE_ATTRS = [
  "formaction",
  "data-spindle-ext",
  "data-spindle-extension-root",
  "data-spindle-extension-id",
  "data-spindle-ext-id",
];
const EXTENSION_ROOT_ATTR_SET = new Set([
  "data-spindle-ext",
  "data-spindle-extension-root",
  "data-spindle-extension-id",
  "data-spindle-ext-id",
]);

export class SanitizationStripError extends Error {
  readonly removed: Array<{ attribute?: string; element?: string }>;
  constructor(context: string, removed: Array<{ attribute?: string; element?: string }>) {
    super(
      `DOMPurify stripped disallowed markup in ${context}: ${removed
        .map((r) => (r.element ? `<${r.element}>` : `attr:${r.attribute}`))
        .join(", ")}`,
    );
    this.name = "SanitizationStripError";
    this.removed = removed;
  }
}

export class PlacementQuotaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlacementQuotaError";
  }
}

export interface TeardownAuditReport {
  clean: boolean;
  leakedIntervals: number;
  leakedWindowListeners: string[];
  leakedDocumentListeners: string[];
  teardownErrors: string[];
}

export interface HostDomDecoratorMeta {
  mount: string;
  scope: string;
  node: Element;
  root: HTMLElement;
  owner: string;
  generation: number;
  liveAnchorId: string;
}

export interface HostDomDecoratorSpec {
  mount: string;
  priority?: number;
  render: (root: HTMLElement, meta: HostDomDecoratorMeta) => void | (() => void);
  update?: (root: HTMLElement, meta: HostDomDecoratorMeta) => void;
}

export interface HostIntentDetail {
  imageUrl?: string;
  caption?: string;
  source?: string;
  [key: string]: unknown;
}

export type HostIntentHandler = (detail: HostIntentDetail) => boolean;

export interface InitialChatMessageSpec {
  id: string;
  content: string;
  isUser?: boolean;
  personaId?: string;
  avatarUrl?: string;
  displayName?: string;
}

export interface SpindleFrontendBenchOptions {
  manifest: SpindleManifest;
  userId?: string;
  frontendSessionId?: string;
  initialGrantedPermissions?: string[];
  /** Rejects DOMPurify injections/icons that lose nodes/attributes (default: true). */
  strictSanitization?: boolean;
  /** Rejects unknown mount points not in canonical/legacy catalog unless allowlisted (default: false — records warning). */
  strictMountPoints?: boolean;
  /** Checks gated permissions against manifest.permissions (default: true). */
  strictManifestPermissions?: boolean;
  activeChat?: { chatId: string | null; characterId: string | null };
  initialMessages?: InitialChatMessageSpec[];
  mockPickedFiles?: SpindleUploadFile[];
  /** Callback when ctx.sendToBackend() is called. */
  onSendToBackend?: (payload: unknown) => void;
}

export interface SpindleFrontendBench {
  readonly ctx: SpindleFrontendContext;
  readonly window: DOMWindow;
  readonly document: Document;
  readonly userId: string;
  readonly frontendSessionId: string;
  readonly isActive: () => boolean;
  readonly warnings: string[];
  readonly sanitizationStrips: Array<{ context: string; removed: Array<{ attribute?: string; element?: string }> }>;
  readonly drawerTabs: Map<string, { options: SpindleDrawerTabOptions; root: HTMLElement; badge: string | null; active: boolean }>;
  readonly inputBarActions: Map<string, { options: SpindleInputBarActionOptions; triggerClick: () => void }>;
  readonly floatWidgets: Map<string, { options?: SpindleFloatWidgetOptions; handle: SpindleFloatWidgetHandle }>;
  readonly dockPanels: Map<string, { options: SpindleDockPanelOptions; handle: SpindleDockPanelHandle }>;
  readonly appMounts: Map<string, { options?: SpindleAppMountOptions; handle: SpindleAppMountHandle }>;
  readonly openModals: Map<string, { title?: string; root: HTMLElement; close: () => void }>;
  readonly registeredDecorators: Array<{ mount: string; priority: number }>;

  loadFrontendModule(modulePath: string): Promise<void>;
  loadWidgetModule(modulePath: string, target: SpindleFrontendWidgetTarget): Promise<void>;
  unload(): Promise<TeardownAuditReport>;

  deliverBackendMessage(payload: unknown): void;
  emitHostEvent(event: string, payload: unknown): void;
  grantPermission(permission: string): void;
  revokePermission(permission: string): void;
  withGlobals<T>(fn: () => T): T;

  mountHostAnchor(mount: string, scope: string, parentEl?: Element): HTMLElement;
  addChatMessage(msg: InitialChatMessageSpec): HTMLElement;
  replayDecorators(): void;
  dispatchHostIntent(name: string, detail: HostIntentDetail): boolean;
  setNextPickedFiles(files: SpindleUploadFile[]): void;
  setActiveChat(chat: { chatId: string | null; characterId: string | null }): void;
  triggerFloatWidgetDragEnd(widgetId: string, pos: { x: number; y: number }): void;
}

let frontendLoadSeq = 0;

const CLAIMABLE_HOST_INTENTS = new Set(["image-preview"]);

export function createSpindleFrontendBench(options: SpindleFrontendBenchOptions): SpindleFrontendBench {
  const manifest = structuredClone(options.manifest);
  const extensionId = manifest.identifier;
  const userId = options.userId ?? "user-owner";
  const frontendSessionId = options.frontendSessionId ?? `sess-${crypto.randomUUID()}`;
  const strictSanitization = options.strictSanitization ?? true;
  const strictMountPoints = options.strictMountPoints ?? false;
  const strictManifestPermissions = options.strictManifestPermissions ?? true;

  const declaredPermissions = new Set<string>(manifest.permissions ?? []);
  const grantedPermissions = new Set<string>(
    options.initialGrantedPermissions ?? manifest.permissions ?? [],
  );

  let currentActiveChat: { chatId: string | null; characterId: string | null } = options.activeChat ?? {
    chatId: "chat-1",
    characterId: "char-1",
  };
  let nextPickedFiles: SpindleUploadFile[] = [...(options.mockPickedFiles ?? [])];

  const jsdom = new JSDOM("<!doctype html><html><head></head><body></body></html>", {
    url: "https://lumiverse.local/",
  });
  const win = jsdom.window;
  const doc = win.document;
  const purify = createDOMPurify(win as unknown as Parameters<typeof createDOMPurify>[0]);

  function buildMessageBubble(m: InitialChatMessageSpec): HTMLElement {
    const isUser = Boolean(m.isUser);
    const bubble = doc.createElement("div");
    bubble.setAttribute("data-component", "BubbleMessage");
    bubble.setAttribute("data-part", isUser ? "user" : "character");
    bubble.setAttribute(DATA_MSG_ID_ATTR, m.id);

    const avatarUrl =
      m.avatarUrl ??
      (isUser
        ? `/api/v1/personas/${m.personaId ?? "persona-default"}/avatar`
        : `/api/v1/characters/${currentActiveChat.characterId ?? "char-1"}/avatar`);
    const displayName = m.displayName ?? (isUser ? "User" : "Character");

    const avatarBg = doc.createElement("div");
    avatarBg.className = "avatarBg";
    const bgImg = doc.createElement("img");
    bgImg.className = "avatarBgImg";
    bgImg.setAttribute("src", avatarUrl);
    bgImg.setAttribute("alt", "");
    avatarBg.appendChild(bgImg);
    bubble.appendChild(avatarBg);

    const avatarWrap = doc.createElement("div");
    avatarWrap.className = "avatar";
    const avatarImg = doc.createElement("img");
    avatarImg.setAttribute("src", avatarUrl);
    avatarImg.setAttribute("alt", displayName);
    avatarWrap.appendChild(avatarImg);
    bubble.appendChild(avatarWrap);

    const headerAnchor = doc.createElement("span");
    headerAnchor.setAttribute("data-spindle-mount", "message_header");
    headerAnchor.setAttribute("data-spindle-scope", `message:${m.id}:bubble:header`);
    bubble.appendChild(headerAnchor);

    const beforeAnchor = doc.createElement("span");
    beforeAnchor.setAttribute("data-spindle-mount", "message_body_before");
    beforeAnchor.setAttribute("data-spindle-scope", `message:${m.id}:bubble:body-before`);
    bubble.appendChild(beforeAnchor);

    const bodyDiv = doc.createElement("div");
    bodyDiv.className = "message-body";
    bodyDiv.textContent = m.content;
    bubble.appendChild(bodyDiv);

    const afterAnchor = doc.createElement("span");
    afterAnchor.setAttribute("data-spindle-mount", "message_body_after");
    afterAnchor.setAttribute("data-spindle-scope", `message:${m.id}:bubble:body-after`);
    bubble.appendChild(afterAnchor);

    const footerAnchor = doc.createElement("span");
    footerAnchor.setAttribute("data-spindle-mount", "message_footer");
    footerAnchor.setAttribute("data-spindle-scope", `message:${m.id}:bubble:footer`);
    bubble.appendChild(footerAnchor);

    return bubble;
  }

  // Populate standard Lumiverse DOM structure
  const appShell = doc.createElement("div");
  appShell.id = "lumiverse-app";
  const chatStream = doc.createElement("div");
  chatStream.className = "chat-stream";
  const messages: InitialChatMessageSpec[] = [...(options.initialMessages ?? [
    { id: "msg-1", content: "Hello traveler!", isUser: false },
    { id: "msg-2", content: "Hi!", isUser: true },
  ])];
  for (const m of messages) {
    chatStream.appendChild(buildMessageBubble(m));
  }
  appShell.appendChild(chatStream);

  // Realistic Lumiverse InputArea anchors
  const inputArea = doc.createElement("div");
  inputArea.setAttribute("data-component", "InputArea");
  inputArea.className = "input-area";
  const composerChatId = currentActiveChat.chatId ?? "chat-1";
  for (const [mount, suffix] of [
    ["chat_composer_above", "composer-above"],
    ["chat_input_tools_left", "input-tools-left"],
    ["chat_input_tools_right", "input-tools-right"],
    ["chat_composer_below", "composer-below"],
  ] as const) {
    const anchor = doc.createElement("span");
    anchor.setAttribute("data-spindle-mount", mount);
    anchor.setAttribute("data-spindle-scope", `chat:${composerChatId}:${suffix}`);
    inputArea.appendChild(anchor);
  }
  appShell.appendChild(inputArea);
  doc.body.appendChild(appShell);

  // Warm up jsdom's nwsapi selector engine so its one-time internal :hover
  // mouseover/mouseout listeners on document are not misattributed to extensions.
  doc.querySelector("body");

  const warnings: string[] = [];
  const sanitizationStrips: SpindleFrontendBench["sanitizationStrips"] = [];
  const drawerTabs = new Map<string, { options: SpindleDrawerTabOptions; root: HTMLElement; badge: string | null; active: boolean }>();
  const inputBarActions = new Map<string, { options: SpindleInputBarActionOptions; triggerClick: () => void }>();
  const floatWidgets = new Map<string, { options?: SpindleFloatWidgetOptions; handle: SpindleFloatWidgetHandle; triggerDragEnd: (pos: { x: number; y: number }) => void }>();
  const dockPanels = new Map<string, { options: SpindleDockPanelOptions; handle: SpindleDockPanelHandle }>();
  const appMounts = new Map<string, { options?: SpindleAppMountOptions; handle: SpindleAppMountHandle }>();
  const characterEditorTabs = new Map<string, { root: HTMLElement; destroy: () => void }>();
  const presetEditorTabs = new Map<string, { root: HTMLElement; destroy: () => void }>();
  const presetToolbarItems = new Map<string, { destroy: () => void }>();
  const openModals = new Map<string, { title?: string; root: HTMLElement; close: () => void }>();
  const containers = new Map<string, { id: string; side: "left" | "right" | "top" | "bottom"; element: HTMLElement }>();
  const tabLocations = new Map<string, SpindleTabLocation>();

  interface MountedDecoratorInstance {
    anchor: Element;
    root: HTMLElement;
    liveAnchorId: string;
    generation: number;
    cleanup?: () => void;
  }
  interface RegisteredDecoratorEntry {
    id: string;
    spec: HostDomDecoratorSpec;
    priority: number;
    instances: Map<Element, MountedDecoratorInstance>;
  }
  const registeredDecorators: RegisteredDecoratorEntry[] = [];
  const hostIntentHandlers = new Map<string, Array<HostIntentHandler>>();

  const trackedElements = new Set<Element>();
  const trackedStyles: Array<() => void> = [];
  const trackedSandboxDisposers: Array<() => void> = [];
  const teardownCallbacks = new Set<() => void>();
  const backendMessageHandlers = new Set<(payload: unknown) => void>();
  const eventHandlers = new Map<string, Set<(payload: unknown, meta?: unknown) => void>>();
  const tagInterceptors: Array<{ tagName: string; handler: (payload: unknown) => void }> = [];
  const messageWidgets = new Map<string, { root: HTMLElement; destroy: () => void }>();
  const displayResolvers = new Set<() => void>();

  let isContextActive = true;
  let readyCalled = false;
  let readyDeferred = false;
  const queuedStartupMessages: unknown[] = [];
  let loadedModuleTeardown: (() => void | Promise<void>) | undefined;
  let moduleNamedTeardown: (() => void | Promise<void>) | undefined;
  let currentLocale: SpindleHostLocale = "en";
  const localeListeners = new Set<(locale: SpindleHostLocale) => void>();

  // Track leaks during setup/runtime
  const activeIntervals = new Set<unknown>();
  const trackedWinListeners: Array<{ type: string; listener: EventListenerOrEventListenerObject }> = [];
  const trackedDocListeners: Array<{ type: string; listener: EventListenerOrEventListenerObject }> = [];

  const origWinSetInterval = win.setInterval.bind(win);
  const origWinClearInterval = win.clearInterval.bind(win);
  const origWinAddEventListener = win.addEventListener.bind(win);
  const origWinRemoveEventListener = win.removeEventListener.bind(win);
  const origDocAddEventListener = doc.addEventListener.bind(doc);
  const origDocRemoveEventListener = doc.removeEventListener.bind(doc);
  const origGlobalSetInterval = globalThis.setInterval;
  const origGlobalClearInterval = globalThis.clearInterval;

  let extensionExecDepth = 0;

  // Patch win & doc listeners
  (win as unknown as Record<string, unknown>).setInterval = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
    const id = origWinSetInterval(handler, timeout, ...args);
    if (extensionExecDepth > 0) activeIntervals.add(id);
    return id;
  });
  (win as unknown as Record<string, unknown>).clearInterval = ((id?: number) => {
    if (id !== undefined) activeIntervals.delete(id);
    return origWinClearInterval(id);
  });
  (win as unknown as Record<string, unknown>).addEventListener = (
    type: string,
    listener: EventListenerOrEventListenerObject,
    opts?: boolean | AddEventListenerOptions,
  ) => {
    if (extensionExecDepth > 0) trackedWinListeners.push({ type, listener });
    return origWinAddEventListener(type, listener as never, opts as never);
  };
  (win as unknown as Record<string, unknown>).removeEventListener = (
    type: string,
    listener: EventListenerOrEventListenerObject,
    opts?: boolean | EventListenerOptions,
  ) => {
    const idx = trackedWinListeners.findIndex((e) => e.type === type && e.listener === listener);
    if (idx !== -1) trackedWinListeners.splice(idx, 1);
    return origWinRemoveEventListener(type, listener as never, opts as never);
  };
  (doc as unknown as Record<string, unknown>).addEventListener = (
    type: string,
    listener: EventListenerOrEventListenerObject,
    opts?: boolean | AddEventListenerOptions,
  ) => {
    if (extensionExecDepth > 0) trackedDocListeners.push({ type, listener });
    return origDocAddEventListener(type, listener as never, opts as never);
  };
  (doc as unknown as Record<string, unknown>).removeEventListener = (
    type: string,
    listener: EventListenerOrEventListenerObject,
    opts?: boolean | EventListenerOptions,
  ) => {
    const idx = trackedDocListeners.findIndex((e) => e.type === type && e.listener === listener);
    if (idx !== -1) trackedDocListeners.splice(idx, 1);
    return origDocRemoveEventListener(type, listener as never, opts as never);
  };

  const GLOBAL_KEYS = [
    "window",
    "document",
    "HTMLElement",
    "Element",
    "Node",
    "Event",
    "CustomEvent",
    "MutationObserver",
    "setInterval",
    "clearInterval",
  ] as const;

  const NativeMutationObserver = (win as unknown as { MutationObserver: typeof MutationObserver }).MutationObserver;
  class BenchMutationObserver extends NativeMutationObserver {
    constructor(callback: MutationCallback) {
      super((records, obs) => {
        if (!isContextActive) return;
        withGlobals(() => callback(records, obs));
      });
    }
  }

  function pushGlobals() {
    const prev = new Map<string, PropertyDescriptor | undefined>();
    for (const k of GLOBAL_KEYS) {
      prev.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    }

    const replacements: Record<(typeof GLOBAL_KEYS)[number], unknown> = {
      window: win,
      document: doc,
      HTMLElement: (win as unknown as { HTMLElement: unknown }).HTMLElement,
      Element: (win as unknown as { Element: unknown }).Element,
      Node: (win as unknown as { Node: unknown }).Node,
      Event: (win as unknown as { Event: unknown }).Event,
      CustomEvent: (win as unknown as { CustomEvent: unknown }).CustomEvent,
      MutationObserver: BenchMutationObserver,
      setInterval: (...args: Parameters<typeof setInterval>) => {
        const id = origGlobalSetInterval(...args);
        if (extensionExecDepth > 0) activeIntervals.add(id);
        return id;
      },
      clearInterval: (id?: ReturnType<typeof setInterval>) => {
        if (id !== undefined) activeIntervals.delete(id);
        return origGlobalClearInterval(id);
      },
    };

    for (const k of GLOBAL_KEYS) {
      Object.defineProperty(globalThis, k, {
        value: replacements[k],
        writable: true,
        configurable: true,
      });
    }
    extensionExecDepth += 1;

    return () => {
      extensionExecDepth -= 1;
      for (const k of GLOBAL_KEYS) {
        const desc = prev.get(k);
        if (desc) {
          Object.defineProperty(globalThis, k, desc);
        } else {
          delete (globalThis as Record<string, unknown>)[k];
        }
      }
    };
  }

  function withGlobals<T>(fn: () => T): T {
    const pop = pushGlobals();
    try {
      return fn();
    } finally {
      pop();
    }
  }

  async function withGlobalsAsync<T>(fn: () => Promise<T>): Promise<T> {
    const pop = pushGlobals();
    try {
      return await fn();
    } finally {
      pop();
    }
  }

  function assertActive(): void {
    if (!isContextActive) {
      throw new Error(`Extension frontend context "${extensionId}" is no longer active`);
    }
  }

  function requirePermission(perm: string, operation: string): void {
    if (strictManifestPermissions && !declaredPermissions.has(perm)) {
      throw new Error(
        `Frontend operation ${operation} requires permission "${perm}", which is NOT declared in spindle.json.permissions`,
      );
    }
    if (!grantedPermissions.has(perm)) {
      throw new Error(`PERMISSION_DENIED: ${perm} (${operation})`);
    }
  }

  function sanitizeWithAudit(
    html: string,
    context: string,
    extraOpts?: { forbidTags?: string[]; forbidAttrs?: string[] },
  ): DocumentFragment {
    purify.removed = [];
    const fragment = purify.sanitize(html, {
      ADD_ATTR: [DATA_ATTR],
      RETURN_DOM_FRAGMENT: true,
      FORBID_TAGS: extraOpts?.forbidTags ?? FORBIDDEN_SANITIZE_TAGS,
      FORBID_ATTR: extraOpts?.forbidAttrs ?? FORBIDDEN_SANITIZE_ATTRS,
    }) as unknown as DocumentFragment;

    if (Array.isArray(purify.removed) && purify.removed.length > 0) {
      const removedList = purify.removed.map((item) => {
        const anyItem = item as { attribute?: { name?: string }; element?: { tagName?: string; nodeName?: string } };
        return {
          ...(anyItem.element
            ? { element: (anyItem.element.tagName || anyItem.element.nodeName || "node").toLowerCase() }
            : {}),
          ...(anyItem.attribute?.name ? { attribute: anyItem.attribute.name } : {}),
        };
      });
      sanitizationStrips.push({ context, removed: removedList });
      const msg = `DOMPurify stripped markup in ${context}: ${removedList
        .map((r) => (r.element ? `<${r.element}>` : r.attribute))
        .join(", ")}`;
      warnings.push(msg);
      if (strictSanitization) {
        throw new SanitizationStripError(context, removedList);
      }
    }
    return fragment;
  }

  function stampRoot(el: Element): void {
    el.setAttribute(DATA_ATTR, extensionId);
  }

  const domHelper: SpindleDOMHelper & {
    addStyle(css: string, opts?: { scope?: "global" | "root" }): () => void;
  } = {
    inject(target: string | Element, html: string, position?: InsertPosition): Element {
      assertActive();
      const el = typeof target === "string" ? doc.querySelector(target) : target;
      if (!el) throw new Error(`Target not found: ${String(target)}`);
      const fragment = sanitizeWithAudit(html, "ctx.dom.inject");
      const wrapper = doc.createElement("div");
      stampRoot(wrapper);
      wrapper.setAttribute(DATA_INJ_ATTR, crypto.randomUUID());
      wrapper.appendChild(fragment as unknown as Node);
      el.insertAdjacentElement(position ?? "beforeend", wrapper);
      trackedElements.add(wrapper);
      return wrapper;
    },

    uninject(element: Element): void {
      trackedElements.delete(element);
      element.remove();
    },

    addStyle(css: string, opts?: { scope?: "global" | "root" }): () => void {
      assertActive();
      if (opts?.scope === "root" && !/^[a-z][a-z0-9_]*$/.test(extensionId)) {
        throw new Error("SCOPE_IDENTIFIER_INVALID");
      }
      const cssWarnings = auditExtensionStylesheet(css, opts);
      warnings.push(...cssWarnings);
      const style = doc.createElement("style");
      stampRoot(style);
      style.textContent = opts?.scope === "root" ? `@scope ([${DATA_ATTR}="${extensionId}"]) { ${css} }` : css;
      doc.head.appendChild(style);
      const remove = () => {
        style.remove();
        const idx = trackedStyles.indexOf(remove);
        if (idx !== -1) trackedStyles.splice(idx, 1);
      };
      trackedStyles.push(remove);
      return remove;
    },

    createElement<K extends keyof HTMLElementTagNameMap>(
      tag: K,
      attrs?: Record<string, string>,
    ): HTMLElementTagNameMap[K] {
      assertActive();
      if (FORBIDDEN_CREATE_TAGS.has(String(tag).toLowerCase())) {
        throw new Error(
          `Forbidden element tag: ${String(tag)}. Use ctx.dom.createSandboxFrame() for isolated scriptable widgets.`,
        );
      }
      const el = doc.createElement(String(tag)) as unknown as HTMLElementTagNameMap[K];
      stampRoot(el);
      if (attrs) {
        for (const [key, value] of Object.entries(attrs)) {
          if (EXTENSION_ROOT_ATTR_SET.has(key.toLowerCase())) {
            warnings.push(`Ignored reserved attribute "${key}" in ctx.dom.createElement`);
            continue;
          }
          el.setAttribute(key, value);
        }
      }
      trackedElements.add(el);
      return el;
    },

    createSandboxFrame(opts: SpindleSandboxFrameOptions): SpindleSandboxFrameHandle {
      assertActive();
      if (opts.allowEval && !grantedPermissions.has("unsafe_eval")) {
        warnings.push('createSandboxFrame({ allowEval: true }) ignored without "unsafe_eval" permission');
      }
      const iframe = doc.createElement("iframe") as unknown as HTMLIFrameElement;
      iframe.setAttribute("sandbox", "allow-scripts");
      stampRoot(iframe);
      iframe.setAttribute("srcdoc", opts.html);
      trackedElements.add(iframe);

      const frameHandlers = new Set<(payload: unknown) => void>();
      const destroy = () => {
        frameHandlers.clear();
        trackedElements.delete(iframe);
        iframe.remove();
      };
      trackedSandboxDisposers.push(destroy);

      return {
        element: iframe,
        setContent(html: string) {
          assertActive();
          iframe.setAttribute("srcdoc", html);
        },
        postMessage(payload: unknown) {
          assertActive();
          cloneIpcPayload(payload, "sandboxFrame.postMessage");
        },
        onMessage(handler: (payload: unknown) => void) {
          frameHandlers.add(handler);
          return () => frameHandlers.delete(handler);
        },
        destroy,
      };
    },

    query(selector: string): Element | null {
      return doc.querySelector(`[${DATA_ATTR}="${extensionId}"] ${selector}`);
    },

    queryAll(selector: string): Element[] {
      return Array.from(doc.querySelectorAll(`[${DATA_ATTR}="${extensionId}"] ${selector}`));
    },

    getMessageId(target: Element): string | null {
      if (!target || typeof target.closest !== "function") return null;
      const bubble = target.closest(`[${DATA_MSG_ID_ATTR}]`);
      return bubble?.getAttribute(DATA_MSG_ID_ATTR) ?? null;
    },

    findMessageElement(messageId: string): Element | null {
      return doc.querySelector(`[${DATA_MSG_ID_ATTR}="${messageId}"]`);
    },

    listMessageElements(): Array<{ messageId: string; element: Element }> {
      return Array.from(doc.querySelectorAll(`[${DATA_MSG_ID_ATTR}]`)).map((element) => ({
        messageId: element.getAttribute(DATA_MSG_ID_ATTR) || "",
        element,
      }));
    },

    cleanup(): void {
      for (const rm of [...trackedStyles]) rm();
      for (const dispose of [...trackedSandboxDisposers]) dispose();
      for (const el of [...trackedElements]) el.remove();
      trackedElements.clear();
    },
  };

  function destroyPermissionGatedPlacements(perm: string): void {
    if (perm === "ui_panels") {
      for (const [id, item] of [...floatWidgets]) {
        item.handle.destroy();
        floatWidgets.delete(id);
      }
      for (const [id, item] of [...dockPanels]) {
        item.handle.destroy();
        dockPanels.delete(id);
      }
    }
    if (perm === "app_manipulation") {
      for (const [id, item] of [...appMounts]) {
        item.handle.destroy();
        appMounts.delete(id);
      }
    }
    if (perm === "characters") {
      for (const [id, item] of [...characterEditorTabs]) {
        item.destroy();
        characterEditorTabs.delete(id);
      }
    }
    if (perm === "presets") {
      for (const [id, item] of [...presetEditorTabs]) {
        item.destroy();
        presetEditorTabs.delete(id);
      }
      for (const [id, item] of [...presetToolbarItems]) {
        item.destroy();
        presetToolbarItems.delete(id);
      }
    }
  }

  let charEditorExtensions: Record<string, unknown> = {};
  let presetMetadata: Record<string, unknown> = {};
  const presetBlocks: Array<Record<string, unknown>> = [];

  function resolveComponentTarget(target: string | Element | HTMLElement): Element {
    if (typeof target === "string") {
      const found = doc.querySelector(target);
      if (!found) throw new Error(`Component target not found: ${target}`);
      return found;
    }
    return target;
  }

  const componentsHelper: SpindleComponentsHelper = {
    mountTextInput(target, opts) {
      assertActive();
      const input = doc.createElement("input");
      input.type = "text";
      input.value = opts?.value ?? "";
      input.addEventListener("input", () => opts?.onChange?.(input.value));
      if (opts?.placeholder) input.placeholder = opts.placeholder;
      resolveComponentTarget(target).appendChild(input);
      return {
        componentId: crypto.randomUUID(),
        element: input as unknown as HTMLElement,
        getValue: () => input.value,
        focus: () => {},
        blur: () => {},
        update: (next: { value?: string }) => {
          if (next.value !== undefined) input.value = next.value;
        },
        destroy: () => input.remove(),
      } as unknown as ReturnType<SpindleComponentsHelper["mountTextInput"]>;
    },
    mountTextArea(target, opts) {
      assertActive();
      const ta = doc.createElement("textarea");
      ta.value = opts?.value ?? "";
      ta.rows = opts?.rows ?? 4;
      ta.placeholder = opts?.placeholder ?? "";
      ta.addEventListener("input", () => opts?.onChange?.(ta.value));
      resolveComponentTarget(target).appendChild(ta);
      return {
        componentId: crypto.randomUUID(),
        element: ta as unknown as HTMLElement,
        getValue: () => ta.value,
        focus: () => {},
        blur: () => {},
        update: (next: { value?: string }) => {
          if (next.value !== undefined) ta.value = next.value;
        },
        destroy: () => ta.remove(),
      } as unknown as ReturnType<SpindleComponentsHelper["mountTextArea"]>;
    },
    mountNumericInput(target, opts) {
      assertActive();
      const input = doc.createElement("input");
      input.type = "number";
      input.value = String(opts?.value ?? 0);
      resolveComponentTarget(target).appendChild(input);
      return {
        componentId: crypto.randomUUID(),
        element: input as unknown as HTMLElement,
        getValue: () => Number(input.value),
        focus: () => {},
        blur: () => {},
        update: (next: { value?: number }) => {
          if (next.value !== undefined) input.value = String(next.value);
        },
        destroy: () => input.remove(),
      } as unknown as ReturnType<SpindleComponentsHelper["mountNumericInput"]>;
    },
    mountNumberStepper(target, opts) {
      return componentsHelper.mountNumericInput(target, opts) as unknown as ReturnType<SpindleComponentsHelper["mountNumberStepper"]>;
    },
    mountRangeSlider(target, opts) {
      return componentsHelper.mountNumericInput(target, opts) as unknown as ReturnType<SpindleComponentsHelper["mountRangeSlider"]>;
    },
    mountDualRangeSlider(target) {
      assertActive();
      const el = doc.createElement("div");
      resolveComponentTarget(target).appendChild(el);
      return {
        componentId: crypto.randomUUID(),
        element: el as unknown as HTMLElement,
        update: () => {},
        destroy: () => el.remove(),
      } as unknown as ReturnType<SpindleComponentsHelper["mountDualRangeSlider"]>;
    },
    mountCheckbox(target, opts) {
      assertActive();
      const input = doc.createElement("input");
      input.type = "checkbox";
      input.checked = opts?.checked ?? false;
      input.addEventListener("change", () => opts?.onChange?.(input.checked));
      const label = doc.createElement("label");
      label.append(input, opts?.label ?? "");
      resolveComponentTarget(target).appendChild(label);
      return {
        componentId: crypto.randomUUID(),
        element: input as unknown as HTMLElement,
        getValue: () => input.checked,
        update: (next: { checked?: boolean }) => {
          if (next.checked !== undefined) input.checked = next.checked;
        },
        destroy: () => label.remove(),
      } as unknown as ReturnType<SpindleComponentsHelper["mountCheckbox"]>;
    },
    mountSwitch(target, opts) {
      return componentsHelper.mountCheckbox(target, opts) as unknown as ReturnType<SpindleComponentsHelper["mountSwitch"]>;
    },
    mountSelect(target, opts) {
      assertActive();
      const sel = doc.createElement("select");
      for (const o of opts.options ?? []) {
        const opt = doc.createElement("option");
        opt.value = o.value;
        opt.textContent = o.label;
        sel.appendChild(opt);
      }
      if (opts.value) sel.value = opts.value;
      resolveComponentTarget(target).appendChild(sel);
      return {
        componentId: crypto.randomUUID(),
        element: sel as unknown as HTMLElement,
        getValue: () => sel.value,
        update: () => {},
        destroy: () => sel.remove(),
      } as unknown as ReturnType<SpindleComponentsHelper["mountSelect"]>;
    },
    mountMultiSelect(target) {
      assertActive();
      const el = doc.createElement("div");
      resolveComponentTarget(target).appendChild(el);
      return {
        componentId: crypto.randomUUID(),
        element: el as unknown as HTMLElement,
        update: () => {},
        destroy: () => el.remove(),
      } as unknown as ReturnType<SpindleComponentsHelper["mountMultiSelect"]>;
    },
    mountModelCombobox(target) {
      assertActive();
      const el = doc.createElement("div");
      resolveComponentTarget(target).appendChild(el);
      return {
        componentId: crypto.randomUUID(),
        element: el as unknown as HTMLElement,
        update: () => {},
        destroy: () => el.remove(),
      } as unknown as ReturnType<SpindleComponentsHelper["mountModelCombobox"]>;
    },
    mountFolderDropdown(target, opts) {
      assertActive();
      const el = doc.createElement("select");
      const fill = (folders: string[], value: string) => {
        el.replaceChildren();
        for (const name of ["", ...folders]) {
          const option = doc.createElement("option");
          option.value = name;
          option.textContent = name || "No folder";
          el.appendChild(option);
        }
        el.value = value;
      };
      fill(opts.folders ?? [], opts.value ?? "");
      el.addEventListener("change", () => opts.onChange?.(el.value));
      resolveComponentTarget(target).appendChild(el);
      return {
        componentId: crypto.randomUUID(),
        element: el as unknown as HTMLElement,
        getValue: () => el.value,
        update: (next: { folders?: string[]; value?: string }) => fill(next.folders ?? opts.folders ?? [], next.value ?? el.value),
        destroy: () => el.remove(),
      } as unknown as ReturnType<SpindleComponentsHelper["mountFolderDropdown"]>;
    },
    mountBadge(target, opts) {
      assertActive();
      const span = doc.createElement("span");
      span.textContent = opts?.text ?? "";
      resolveComponentTarget(target).appendChild(span);
      return {
        componentId: crypto.randomUUID(),
        element: span as unknown as HTMLElement,
        update: () => {},
        destroy: () => span.remove(),
      } as unknown as ReturnType<SpindleComponentsHelper["mountBadge"]>;
    },
    mountSpinner(target) {
      assertActive();
      const span = doc.createElement("span");
      resolveComponentTarget(target).appendChild(span);
      return {
        componentId: crypto.randomUUID(),
        element: span as unknown as HTMLElement,
        update: () => {},
        destroy: () => span.remove(),
      } as unknown as ReturnType<SpindleComponentsHelper["mountSpinner"]>;
    },
    mountCollapsibleSection(target) {
      assertActive();
      const div = doc.createElement("div");
      const content = doc.createElement("div");
      div.appendChild(content);
      resolveComponentTarget(target).appendChild(div);
      return {
        componentId: crypto.randomUUID(),
        element: div as unknown as HTMLElement,
        contentElement: content as unknown as HTMLElement,
        update: () => {},
        destroy: () => div.remove(),
      } as unknown as ReturnType<SpindleComponentsHelper["mountCollapsibleSection"]>;
    },
    mountPagination(target) {
      assertActive();
      const div = doc.createElement("div");
      resolveComponentTarget(target).appendChild(div);
      return {
        componentId: crypto.randomUUID(),
        element: div as unknown as HTMLElement,
        update: () => {},
        destroy: () => div.remove(),
      } as unknown as ReturnType<SpindleComponentsHelper["mountPagination"]>;
    },
    mountCloseButton(target) {
      assertActive();
      const btn = doc.createElement("button");
      resolveComponentTarget(target).appendChild(btn);
      return {
        componentId: crypto.randomUUID(),
        element: btn as unknown as HTMLElement,
        update: () => {},
        destroy: () => btn.remove(),
      } as unknown as ReturnType<SpindleComponentsHelper["mountCloseButton"]>;
    },
    mountLoomBlockEditor(target) {
      assertActive();
      const div = doc.createElement("div");
      resolveComponentTarget(target).appendChild(div);
      return {
        componentId: crypto.randomUUID(),
        element: div as unknown as HTMLElement,
        update: () => {},
        destroy: () => div.remove(),
      } as unknown as ReturnType<SpindleComponentsHelper["mountLoomBlockEditor"]>;
    },
    mountHostSurface(target, surfaceId) {
      assertActive();
      const div = doc.createElement("div");
      div.setAttribute("data-host-surface", surfaceId);
      resolveComponentTarget(target).appendChild(div);
      return {
        componentId: crypto.randomUUID(),
        element: div as unknown as HTMLElement,
        update: () => {},
        destroy: () => div.remove(),
      } as unknown as ReturnType<SpindleComponentsHelper["mountHostSurface"]>;
    },
    listHostSurfaces() {
      return [];
    },
  };

  const frontendContext: Record<string, unknown> = {
    manifest,
    frontendSessionId,
    host: {
      descriptorVersion: 1,
      lumiverseVersion: "1.4.5",
      capabilities: Object.freeze({
        ...SPINDLE_HOST_CAPABILITIES,
        "frontend-session-origin-v1": 1,
        "composer-v1": 1,
      }),
      extensionInstallationId: `bench_${extensionId}`,
    } satisfies SpindleHostDescriptorV1,
    locale: {
      get: () => currentLocale,
      subscribe: (listener: (locale: SpindleHostLocale) => void) => {
        localeListeners.add(listener);
        return () => localeListeners.delete(listener);
      },
    },
    theme: {
      async setCssVariable(name: string, value: string) {
        requirePermission("app_manipulation", "ctx.theme.setCssVariable");
        const err = validateCssValue(value);
        if (err) throw new Error(`Invalid CSS value for "${name}": ${err}`);
      },
    },
    dom: domHelper,
    events: {
      on(event: string, handler: (payload: unknown, metadata?: unknown) => void) {
        let set = eventHandlers.get(event);
        if (!set) {
          set = new Set();
          eventHandlers.set(event, set);
        }
        set.add(handler);
        return () => set?.delete(handler);
      },
      emit(event: string, payload: unknown) {
        assertActive();
        const cloned = cloneIpcPayload(payload, `ctx.events.emit("${event}")`);
        for (const fn of [...(eventHandlers.get(event) ?? [])]) {
          fn(cloned);
        }
      },
    },
    ui: {
      events: {
        getKeyboardState: () => ({ open: false, height: 0 }),
        onKeyboardChange: () => () => {},
        bindActionHandlers: () => () => {},
      },
      mount(point: SpindleMountPoint): Element {
        assertActive();
        if (!CANONICAL_MOUNT_SET.has(point)) {
          if (LEGACY_MOUNT_SET.has(point)) {
            warnings.push(`Mount point "${point}" is a deprecated legacy alias.`);
          } else {
            const msg = `Mount point "${point}" is not in Lumiverse's 59 canonical HOST_MOUNT_POINTS.`;
            warnings.push(msg);
            if (strictMountPoints) throw new Error(msg);
          }
        }
        const root = doc.createElement("div");
        stampRoot(root);
        root.setAttribute("data-mount-point", point);
        doc.body.appendChild(root);
        trackedElements.add(root);
        return root;
      },
      registerDrawerTab(opts: SpindleDrawerTabOptions): SpindleDrawerTabHandle {
        assertActive();
        if (drawerTabs.size >= 8) {
          throw new PlacementQuotaError(`Extension "${extensionId}" exceeded max 8 drawer tabs`);
        }
        if (opts.iconSvg) sanitizeWithAudit(opts.iconSvg, "drawerTab.iconSvg");
        const tabId = `${extensionId}:${opts.id}`;
        const root = doc.createElement("div") as unknown as HTMLElement;
        stampRoot(root);
        doc.body.appendChild(root);
        trackedElements.add(root);
        const listeners = new Set<() => void>();
        const record = { options: { ...opts }, root, badge: null as string | null, active: false };
        drawerTabs.set(opts.id, record);
        return {
          root,
          tabId,
          setTitle(title: string) {
            assertActive();
            record.options.title = title;
          },
          setShortName(shortName: string) {
            assertActive();
            record.options.shortName = shortName;
          },
          setBadge(text: string | null) {
            assertActive();
            record.badge = text;
          },
          activate() {
            assertActive();
            record.active = true;
            for (const l of [...listeners]) l();
          },
          onActivate(handler: () => void) {
            listeners.add(handler);
            return () => listeners.delete(handler);
          },
          destroy() {
            drawerTabs.delete(opts.id);
            listeners.clear();
            root.remove();
            trackedElements.delete(root);
          },
        };
      },
      registerInputBarAction(opts: SpindleInputBarActionOptions): SpindleInputBarActionHandle {
        assertActive();
        if (inputBarActions.size >= 8) {
          throw new PlacementQuotaError(`Extension "${extensionId}" exceeded max 8 input bar actions`);
        }
        if (opts.iconSvg) sanitizeWithAudit(opts.iconSvg, "inputBarAction.iconSvg");
        const actionId = `${extensionId}:${opts.id}`;
        const clickHandlers = new Set<() => void>();
        const record = {
          options: { ...opts },
          triggerClick: () => {
            for (const h of [...clickHandlers]) h();
          },
        };
        inputBarActions.set(opts.id, record);
        return {
          actionId,
          setLabel(label: string) {
            assertActive();
            record.options.label = label;
          },
          setSubtitle(subtitle?: string) {
            assertActive();
            record.options.subtitle = subtitle;
          },
          setEnabled(enabled: boolean) {
            assertActive();
            record.options.enabled = enabled;
          },
          onClick(handler: () => void) {
            clickHandlers.add(handler);
            return () => clickHandlers.delete(handler);
          },
          destroy() {
            inputBarActions.delete(opts.id);
            clickHandlers.clear();
          },
        };
      },
      createFloatWidget(opts?: SpindleFloatWidgetOptions): SpindleFloatWidgetHandle {
        assertActive();
        requirePermission("ui_panels", "ctx.ui.createFloatWidget");
        if (floatWidgets.size >= 4) {
          throw new PlacementQuotaError(`Extension "${extensionId}" exceeded max 4 float widgets`);
        }
        const widgetId = crypto.randomUUID();
        const root = doc.createElement("div") as unknown as HTMLElement;
        stampRoot(root);
        doc.body.appendChild(root);
        trackedElements.add(root);
        let pos = { ...(opts?.initialPosition ?? { x: 24, y: 24 }) };
        let visible = true;
        let fullscreen = false;
        let touchMode: SpindleTouchScrollMode = opts?.touchScrollMode ?? "guarded";
        const dragListeners = new Set<(p: { x: number; y: number }) => void>();

        const handle: SpindleFloatWidgetHandle = {
          root,
          widgetId,
          moveTo(x: number, y: number) {
            assertActive();
            pos = { x, y };
          },
          getPosition: () => ({ ...pos }),
          setSize(w: number, h: number) {
            assertActive();
            root.style.width = `${w}px`;
            root.style.height = `${h}px`;
          },
          setVisible(v: boolean) {
            assertActive();
            visible = v;
          },
          isVisible: () => visible,
          setFullscreen(fs: boolean) {
            assertActive();
            fullscreen = fs;
          },
          isFullscreen: () => fullscreen,
          setTouchScrollMode(mode: SpindleTouchScrollMode) {
            assertActive();
            touchMode = mode;
          },
          onDragEnd(handler) {
            dragListeners.add(handler);
            return () => dragListeners.delete(handler);
          },
          destroy() {
            floatWidgets.delete(widgetId);
            dragListeners.clear();
            root.remove();
            trackedElements.delete(root);
            void touchMode;
          },
        };
        const triggerDragEnd = (nextPos: { x: number; y: number }) => {
          pos = { ...nextPos };
          withGlobals(() => {
            for (const listener of [...dragListeners]) listener({ ...pos });
          });
        };
        floatWidgets.set(widgetId, { options: opts, handle, triggerDragEnd });
        return handle;
      },
      requestDockPanel(opts: SpindleDockPanelOptions): SpindleDockPanelHandle {
        assertActive();
        requirePermission("ui_panels", "ctx.ui.requestDockPanel");
        const edgeCount = [...dockPanels.values()].filter((p) => p.options.edge === opts.edge).length;
        if (edgeCount >= 2) {
          throw new PlacementQuotaError(
            `Extension "${extensionId}" exceeded max 2 dock panels on edge "${opts.edge}"`,
          );
        }
        const panelId = crypto.randomUUID();
        const root = doc.createElement("div") as unknown as HTMLElement;
        stampRoot(root);
        doc.body.appendChild(root);
        trackedElements.add(root);
        let collapsed = Boolean(opts.startCollapsed);
        let size = opts.size;
        let minSize = opts.minSize ?? 120;
        let maxSize = opts.maxSize ?? 800;
        const visListeners = new Set<(visible: boolean) => void>();

        const handle: SpindleDockPanelHandle = {
          root,
          panelId,
          collapse() {
            assertActive();
            collapsed = true;
            for (const l of [...visListeners]) l(false);
          },
          expand() {
            assertActive();
            collapsed = false;
            for (const l of [...visListeners]) l(true);
          },
          isCollapsed: () => collapsed,
          setTitle(title: string) {
            assertActive();
            opts.title = title;
          },
          setSize(s: number) {
            assertActive();
            size = Math.max(minSize, Math.min(maxSize, s));
            void size;
          },
          setMinSize(s: number) {
            assertActive();
            minSize = s;
          },
          setMaxSize(s: number) {
            assertActive();
            maxSize = s;
          },
          onVisibilityChange(handler) {
            visListeners.add(handler);
            return () => visListeners.delete(handler);
          },
          destroy() {
            dockPanels.delete(panelId);
            visListeners.clear();
            root.remove();
            trackedElements.delete(root);
          },
        };
        dockPanels.set(panelId, { options: { ...opts }, handle });
        return handle;
      },
      mountApp(opts?: SpindleAppMountOptions): SpindleAppMountHandle {
        assertActive();
        requirePermission("app_manipulation", "ctx.ui.mountApp");
        if (appMounts.size >= 2) {
          throw new PlacementQuotaError(`Extension "${extensionId}" exceeded max 2 app mounts`);
        }
        const mountId = crypto.randomUUID();
        const root = doc.createElement("div") as unknown as HTMLElement;
        stampRoot(root);
        if (opts?.className) root.className = opts.className;
        doc.body.appendChild(root);
        trackedElements.add(root);
        const handle: SpindleAppMountHandle = {
          root,
          mountId,
          setVisible(v: boolean) {
            assertActive();
            root.style.display = v ? "" : "none";
          },
          destroy() {
            appMounts.delete(mountId);
            root.remove();
            trackedElements.delete(root);
          },
        };
        appMounts.set(mountId, { options: opts, handle });
        return handle;
      },
      registerCharacterEditorTab(opts: SpindleCharacterEditorTabOptions): SpindleCharacterEditorTabHandle {
        assertActive();
        requirePermission("characters", "ctx.ui.registerCharacterEditorTab");
        if (characterEditorTabs.size >= 8) {
          throw new PlacementQuotaError(`Extension "${extensionId}" exceeded max 8 character editor tabs`);
        }
        const root = doc.createElement("div") as unknown as HTMLElement;
        stampRoot(root);
        trackedElements.add(root);
        const destroy = () => {
          characterEditorTabs.delete(opts.id);
          root.remove();
          trackedElements.delete(root);
        };
        characterEditorTabs.set(opts.id, { root, destroy });
        return {
          root,
          tabId: `${extensionId}:${opts.id}`,
          setTitle: () => {},
          activate: () => {},
          onActivate: () => () => {},
          destroy,
        };
      },
      characterEditor: {
        getState: () => ({ open: false, characterId: null, extensions: structuredClone(charEditorExtensions) }),
        onChange: () => () => {},
        updateExtensions(updater: (ext: Record<string, unknown>) => Record<string, unknown>) {
          requirePermission("characters", "ctx.ui.characterEditor.updateExtensions");
          charEditorExtensions = updater(structuredClone(charEditorExtensions));
        },
        setExtensions(next: Record<string, unknown>) {
          requirePermission("characters", "ctx.ui.characterEditor.setExtensions");
          charEditorExtensions = structuredClone(next);
        },
        async flush() {
          requirePermission("characters", "ctx.ui.characterEditor.flush");
        },
      },
      registerPresetEditorTab(opts: SpindlePresetEditorTabOptions): SpindlePresetEditorTabHandle {
        assertActive();
        requirePermission("presets", "ctx.ui.registerPresetEditorTab");
        const root = doc.createElement("div") as unknown as HTMLElement;
        stampRoot(root);
        trackedElements.add(root);
        const destroy = () => {
          presetEditorTabs.delete(opts.id);
          root.remove();
          trackedElements.delete(root);
        };
        presetEditorTabs.set(opts.id, { root, destroy });
        return {
          root,
          tabId: `${extensionId}:${opts.id}`,
          setTitle: () => {},
          activate: () => {},
          onActivate: () => () => {},
          destroy,
        };
      },
      registerPresetEditorToolbarItem(opts: { id: string }) {
        assertActive();
        requirePermission("presets", "ctx.ui.registerPresetEditorToolbarItem");
        const root = doc.createElement("div") as unknown as HTMLElement;
        stampRoot(root);
        const destroy = () => {
          presetToolbarItems.delete(opts.id);
          root.remove();
        };
        presetToolbarItems.set(opts.id, { destroy });
        return { itemId: `${extensionId}:${opts.id}`, root, destroy };
      },
      presetEditor: {
        get extension() {
          requirePermission("presets", "ctx.ui.presetEditor.extension");
          if (extensionId === "source" || extensionId === "description") {
            throw new Error(`Reserved Loom metadata namespace "${extensionId}" cannot be mutated`);
          }
          return {
            getState: () => ({
              open: true,
              presetId: "preset-1",
              blocks: structuredClone(presetBlocks),
              metadata: structuredClone(presetMetadata),
            }),
            onChange: () => () => {},
            setMetadata(value: Record<string, unknown>) {
              presetMetadata = cloneIpcPayload(value, "presetEditor.setMetadata");
            },
            updateMetadata(updater: (prev: unknown) => Record<string, unknown>) {
              presetMetadata = cloneIpcPayload(updater(structuredClone(presetMetadata)), "presetEditor.updateMetadata");
            },
            activateBuiltinTab: () => {},
            flush: async () => {},
          };
        },
      },
      showContextMenu: async (_opts: SpindleContextMenuOptions): Promise<SpindleContextMenuResult> => {
        assertActive();
        return { selectedKey: null };
      },
      showModal(opts: SpindleModalOptions): SpindleModalHandle {
        assertActive();
        if (openModals.size >= 2) {
          throw new PlacementQuotaError(`Extension "${extensionId}" exceeded max 2 stacked open modals`);
        }
        const modalId = crypto.randomUUID();
        const root = doc.createElement("div") as unknown as HTMLElement;
        stampRoot(root);
        root.setAttribute("data-spindle-modal-id", modalId);
        if (opts?.title) root.setAttribute("data-spindle-modal-title", opts.title);
        doc.body.appendChild(root);
        trackedElements.add(root);
        const dismissListeners = new Set<() => void>();
        let currentTitle = opts?.title;
        let closed = false;
        const close = () => {
          if (closed) return;
          closed = true;
          openModals.delete(modalId);
          for (const cb of [...dismissListeners]) {
            withGlobals(() => cb());
          }
          dismissListeners.clear();
          root.remove();
          trackedElements.delete(root);
        };
        const record = { title: currentTitle, root, close };
        openModals.set(modalId, record);
        return {
          root,
          modalId,
          setTitle(title: string) {
            currentTitle = title;
            record.title = title;
            root.setAttribute("data-spindle-modal-title", title);
          },
          onDismiss(cb: () => void) {
            dismissListeners.add(cb);
            return () => dismissListeners.delete(cb);
          },
          dismiss: close,
          close,
        } as unknown as SpindleModalHandle;
      },
      showConfirm: async (_opts: SpindleConfirmOptions): Promise<SpindleConfirmResult> => {
        assertActive();
        if (openModals.size >= 2) {
          throw new PlacementQuotaError(`Extension "${extensionId}" exceeded max 2 stacked open modals`);
        }
        return { confirmed: true };
      },
      registerDomDecorator(spec: HostDomDecoratorSpec) {
        assertActive();
        if (!CANONICAL_MOUNT_SET.has(spec.mount)) {
          if (LEGACY_MOUNT_SET.has(spec.mount)) {
            warnings.push(`Decorator mount "${spec.mount}" is a deprecated legacy alias.`);
          } else {
            const msg = `Decorator mount "${spec.mount}" is not in Lumiverse's canonical HOST_MOUNT_POINTS.`;
            warnings.push(msg);
            if (strictMountPoints) throw new Error(msg);
          }
        }
        const entry: RegisteredDecoratorEntry = {
          id: crypto.randomUUID(),
          spec,
          priority: spec.priority ?? 0,
          instances: new Map(),
        };
        registeredDecorators.push(entry);
        registeredDecorators.sort((a, b) => a.priority - b.priority);
        syncDecoratorEntry(entry);
        return () => {
          const idx = registeredDecorators.indexOf(entry);
          if (idx !== -1) registeredDecorators.splice(idx, 1);
          teardownDecoratorEntry(entry);
        };
      },
      registerHostIntentHandler(name: string, handler: HostIntentHandler) {
        assertActive();
        if (!CLAIMABLE_HOST_INTENTS.has(name)) {
          throw new Error(`Unsupported host intent "${name}". Claimable intents: ${[...CLAIMABLE_HOST_INTENTS].join(", ")}`);
        }
        let list = hostIntentHandlers.get(name);
        if (!list) {
          list = [];
          hostIntentHandlers.set(name, list);
        }
        list.push(handler);
        return () => {
          const arr = hostIntentHandlers.get(name);
          if (!arr) return;
          const idx = arr.indexOf(handler);
          if (idx !== -1) arr.splice(idx, 1);
        };
      },
      requestTabLocation(tabId: string, location: SpindleTabLocation) {
        assertActive();
        if (!grantedPermissions.has("ui_panels") && !grantedPermissions.has("app_manipulation")) {
          throw new Error(`${"PERMISSION_DENIED:"} ui_panels or app_manipulation (requestTabLocation)`);
        }
        tabLocations.set(tabId, location);
      },
      getTabLocation(tabId: string): SpindleTabLocation {
        return tabLocations.get(tabId) ?? { kind: "main-drawer" };
      },
      getBuiltInTabTitle(tabId: string) {
        return tabId;
      },
      getBuiltInTabRoot(_tabId: string) {
        requirePermission("ui_panels", "ctx.ui.getBuiltInTabRoot");
        return undefined;
      },
      registerSettingsTab(opts: { id: string; title: string }) {
        assertActive();
        const root = doc.createElement("div") as unknown as HTMLElement;
        stampRoot(root);
        trackedElements.add(root);
        return {
          root,
          tabId: `${extensionId}:${opts.id}`,
          setTitle: () => {},
          destroy: () => {
            root.remove();
            trackedElements.delete(root);
          },
        };
      },
    },
    registerDomDecorator(
      opts:
        | HostDomDecoratorSpec
        | { target: string; decorate: (element: Element) => void | (() => void) },
    ) {
      assertActive();
      if ("mount" in opts && typeof opts.render === "function") {
        const dispose = (frontendContext.ui as { registerDomDecorator: (s: HostDomDecoratorSpec) => () => void }).registerDomDecorator(opts);
        return { destroy: dispose };
      }
      const legacy = opts as { target: string; decorate: (element: Element) => void | (() => void) };
      const disposers: Array<() => void> = [];
      for (const el of Array.from(doc.querySelectorAll(legacy.target))) {
        const cleanup = withGlobals(() => legacy.decorate(el));
        if (typeof cleanup === "function") disposers.push(cleanup);
      }
      const destroy = () => {
        for (const fn of disposers.splice(0)) {
          withGlobals(() => fn());
        }
      };
      teardownCallbacks.add(destroy);
      return { destroy };
    },
    components: componentsHelper,
    containers: {
      registerContainer(entry: { id: string; side: "left" | "right" | "top" | "bottom"; element: HTMLElement }) {
        assertActive();
        containers.set(entry.id, entry);
      },
      unregisterContainer(id: string) {
        containers.delete(id);
      },
    },
    uploads: {
      pickFile: async (opts?: { multiple?: boolean; accept?: string[]; maxSizeBytes?: number }) => {
        assertActive();
        const picked = [...nextPickedFiles];
        if (!opts?.multiple && picked.length > 1) {
          return [picked[0]];
        }
        return picked;
      },
    },
    permissions: {
      async getGranted() {
        return [...grantedPermissions];
      },
      async request(perms: string[]) {
        for (const p of perms) {
          if (declaredPermissions.has(p)) grantedPermissions.add(p);
        }
        return [...grantedPermissions];
      },
    },
    getActiveChat() {
      return { ...currentActiveChat };
    },
    ready() {
      readyCalled = true;
      const pending = queuedStartupMessages.splice(0, queuedStartupMessages.length);
      for (const msg of pending) {
        for (const h of [...backendMessageHandlers]) h(msg);
      }
    },
    deferReady() {
      readyDeferred = true;
    },
    sendToBackend(payload: unknown) {
      assertActive();
      const cloned = cloneIpcPayload(payload, "ctx.sendToBackend");
      options.onSendToBackend?.(cloned);
    },
    onBackendMessage(handler: (payload: unknown) => void) {
      backendMessageHandlers.add(handler);
      return () => backendMessageHandlers.delete(handler);
    },
    processes: {
      register: () => () => {},
    },
    messages: {
      registerTagInterceptor(opts: { tagName: string }, handler: (payload: unknown) => void) {
        assertActive();
        const entry = { tagName: opts.tagName, handler };
        tagInterceptors.push(entry);
        return () => {
          const idx = tagInterceptors.indexOf(entry);
          if (idx !== -1) tagInterceptors.splice(idx, 1);
        };
      },
      renderWidget(opts: { messageId: string; widgetId: string }, _handler?: (payload: unknown) => void) {
        assertActive();
        const key = `${opts.messageId}:${opts.widgetId}`;
        const root = doc.createElement("iframe") as unknown as HTMLElement;
        stampRoot(root);
        const destroy = () => {
          messageWidgets.delete(key);
          root.remove();
        };
        messageWidgets.set(key, { root, destroy });
        return destroy;
      },
      removeWidget(messageId: string, widgetId: string) {
        messageWidgets.get(`${messageId}:${widgetId}`)?.destroy();
      },
      getLatestMessageId: () => (messages.length > 0 ? messages[messages.length - 1].id : null),
      getMessageIdAtIndex: (idx: number) => {
        const resolved = idx < 0 ? messages.length + idx : idx;
        return messages[resolved]?.id ?? null;
      },
      listMessageIds: () => messages.map((m) => m.id),
    },
    characters: {
      async get(_characterId: string) {
        return null;
      },
    },
    chats: {
      async updateMessage() {
        requirePermission("chat_mutation", "ctx.chats.updateMessage");
        return {};
      },
      async listRecent() {
        return { items: [], total: 0, limit: 20, offset: 0, hasMore: false };
      },
      async listRecentGrouped() {
        return { items: [], total: 0, limit: 20, offset: 0, hasMore: false };
      },
    },
    display: {
      registerResolver(_fn: unknown) {
        const unreg = () => displayResolvers.delete(unreg);
        displayResolvers.add(unreg);
        return unreg;
      },
      invalidate: () => {},
      setExpression: () => {},
    },
    onTeardown(handler: () => void) {
      teardownCallbacks.add(handler);
      return () => teardownCallbacks.delete(handler);
    },
    connections: {
      list: async () => [],
      getActive: async () => null,
      subscribe: () => () => {},
      models: async () => {
        requirePermission("generation", "ctx.connections.models");
        return [];
      },
      setActive: async () => {
        requirePermission("generation", "ctx.connections.setActive");
      },
      update: async () => {
        requirePermission("generation", "ctx.connections.update");
      },
    },
    worldBooks: {
      list: async () => [],
      entries: async () => [],
    },
    tokens: {
      count: async (text: string) => ({ tokens: Math.ceil(text.length / 4) }),
    },
    files: {
      download: async () => {},
    },
  };

  function syncDecoratorEntry(entry: RegisteredDecoratorEntry): void {
    const anchors = Array.from(doc.querySelectorAll(`[data-spindle-mount="${entry.spec.mount}"]`));
    const anchorSet = new Set(anchors);

    // Tear down detached instances
    for (const [anchor, inst] of [...entry.instances]) {
      if (!anchorSet.has(anchor) || !doc.contains(anchor)) {
        if (inst.cleanup) {
          try {
            withGlobals(() => inst.cleanup!());
          } catch {
            // ignore cleanup errors on detach
          }
        }
        inst.root.remove();
        trackedElements.delete(inst.root);
        entry.instances.delete(anchor);
      }
    }

    for (const anchor of anchors) {
      const scope = anchor.getAttribute("data-spindle-scope") ?? "";
      const existing = entry.instances.get(anchor);
      if (existing) {
        existing.generation += 1;
        const meta: HostDomDecoratorMeta = {
          mount: entry.spec.mount,
          scope,
          node: anchor,
          root: existing.root,
          owner: extensionId,
          generation: existing.generation,
          liveAnchorId: existing.liveAnchorId,
        };
        if (typeof entry.spec.update === "function") {
          withGlobals(() => entry.spec.update!(existing.root, meta));
        } else {
          if (existing.cleanup) {
            withGlobals(() => existing.cleanup!());
            existing.cleanup = undefined;
          }
          existing.root.innerHTML = "";
          const cleanup = withGlobals(() => entry.spec.render(existing.root, meta));
          if (typeof cleanup === "function") existing.cleanup = cleanup;
        }
        continue;
      }

      const root = doc.createElement("span") as unknown as HTMLElement;
      stampRoot(root);
      root.setAttribute("data-spindle-decorator-mount", entry.spec.mount);
      anchor.appendChild(root);
      trackedElements.add(root);
      const liveAnchorId = crypto.randomUUID();
      const meta: HostDomDecoratorMeta = {
        mount: entry.spec.mount,
        scope,
        node: anchor,
        root,
        owner: extensionId,
        generation: 1,
        liveAnchorId,
      };
      const cleanup = withGlobals(() => entry.spec.render(root, meta));
      entry.instances.set(anchor, {
        anchor,
        root,
        liveAnchorId,
        generation: 1,
        cleanup: typeof cleanup === "function" ? cleanup : undefined,
      });
    }
  }

  function teardownDecoratorEntry(entry: RegisteredDecoratorEntry): void {
    for (const [, inst] of [...entry.instances]) {
      if (inst.cleanup) {
        try {
          withGlobals(() => inst.cleanup!());
        } catch {
          // best effort
        }
      }
      inst.root.remove();
      trackedElements.delete(inst.root);
    }
    entry.instances.clear();
  }

  function replayDecorators(): void {
    if (!isContextActive) return;
    for (const entry of [...registeredDecorators]) {
      syncDecoratorEntry(entry);
    }
  }

  async function unload(): Promise<TeardownAuditReport> {
    if (!isContextActive) {
      return {
        clean: true,
        leakedIntervals: 0,
        leakedWindowListeners: [],
        leakedDocumentListeners: [],
        teardownErrors: [],
      };
    }

    const teardownErrors: string[] = [];

    // Mirror frontend-extension-cleanup.ts order:
    // 1. Destroy placements, modals, decorators, host intents
    for (const [id] of [...drawerTabs]) drawerTabs.delete(id);
    for (const [id] of [...inputBarActions]) inputBarActions.delete(id);
    for (const [, w] of [...floatWidgets]) w.handle.destroy();
    for (const [, d] of [...dockPanels]) d.handle.destroy();
    for (const [, m] of [...appMounts]) m.handle.destroy();
    for (const [, c] of [...characterEditorTabs]) c.destroy();
    for (const [, p] of [...presetEditorTabs]) p.destroy();
    for (const [, p] of [...presetToolbarItems]) p.destroy();
    for (const [, w] of [...messageWidgets]) w.destroy();
    for (const [, m] of [...openModals]) m.close();
    for (const entry of [...registeredDecorators]) teardownDecoratorEntry(entry);
    registeredDecorators.length = 0;
    hostIntentHandlers.clear();

    // 2. Run extension teardown + onTeardown hooks
    if (loadedModuleTeardown) {
      try {
        await withGlobals(() => loadedModuleTeardown!());
      } catch (err) {
        teardownErrors.push(err instanceof Error ? err.message : String(err));
      }
      loadedModuleTeardown = undefined;
    }
    if (moduleNamedTeardown) {
      try {
        await withGlobals(() => moduleNamedTeardown!());
      } catch (err) {
        teardownErrors.push(err instanceof Error ? err.message : String(err));
      }
      moduleNamedTeardown = undefined;
    }
    for (const cb of [...teardownCallbacks]) {
      try {
        withGlobals(() => cb());
      } catch (err) {
        teardownErrors.push(err instanceof Error ? err.message : String(err));
      }
    }
    teardownCallbacks.clear();

    // 3. Drain event subscriptions & cleanup DOM + registries
    eventHandlers.clear();
    backendMessageHandlers.clear();
    localeListeners.clear();
    tagInterceptors.length = 0;
    displayResolvers.clear();
    domHelper.cleanup();
    isContextActive = false;

    const leakedIntervals = activeIntervals.size;
    const leakedWindowListeners = trackedWinListeners.map((l) => l.type);
    const leakedDocumentListeners = trackedDocListeners.map((l) => l.type);

    // Clean up leaked timers so Bun test runner doesn't hang
    for (const id of [...activeIntervals]) {
      if (typeof id === "number") {
        origWinClearInterval(id);
      } else {
        origGlobalClearInterval(id as ReturnType<typeof setInterval>);
      }
      activeIntervals.delete(id);
    }

    return {
      clean:
        teardownErrors.length === 0
        && leakedIntervals === 0
        && leakedWindowListeners.length === 0
        && leakedDocumentListeners.length === 0,
      leakedIntervals,
      leakedWindowListeners,
      leakedDocumentListeners,
      teardownErrors,
    };
  }

  return {
    ctx: frontendContext as unknown as SpindleFrontendContext,
    window: win,
    document: doc,
    userId,
    frontendSessionId,
    isActive: () => isContextActive,
    warnings,
    sanitizationStrips,
    drawerTabs,
    inputBarActions,
    floatWidgets,
    dockPanels,
    appMounts,
    openModals,
    get registeredDecorators() {
      return registeredDecorators.map((d) => ({ mount: d.spec.mount, priority: d.priority }));
    },
    withGlobals,

    async loadFrontendModule(modulePath: string) {
      await new Promise<void>((r) => process.nextTick(r));
      isContextActive = true;
      readyCalled = false;
      readyDeferred = false;
      frontendLoadSeq += 1;
      const mod = (await withGlobalsAsync(
        () => import(`${resolve(modulePath)}?spindle_fe=${frontendLoadSeq}`),
      )) as Partial<SpindleFrontendModule>;
      if (typeof mod.setup !== "function") {
        throw new Error(`Frontend module ${modulePath} must export setup(ctx)`);
      }
      moduleNamedTeardown = typeof mod.teardown === "function" ? mod.teardown : undefined;
      const maybeTeardown = await withGlobalsAsync(async () =>
        mod.setup!(frontendContext as unknown as SpindleFrontendContext),
      );
      if (typeof maybeTeardown === "function") {
        loadedModuleTeardown = maybeTeardown;
      }
      if (!readyDeferred && !readyCalled) {
        readyCalled = true;
      }
    },

    async loadWidgetModule(modulePath: string, target: SpindleFrontendWidgetTarget) {
      await new Promise<void>((r) => process.nextTick(r));
      isContextActive = true;
      frontendLoadSeq += 1;
      const mod = (await withGlobalsAsync(
        () => import(`${resolve(modulePath)}?spindle_widget=${frontendLoadSeq}`),
      )) as Partial<SpindleWidgetFrontendModule>;
      if (typeof mod.setupWidget !== "function") {
        throw new Error(`Widget module ${modulePath} must export setupWidget(ctx, target)`);
      }
      moduleNamedTeardown = typeof mod.teardown === "function" ? mod.teardown : undefined;
      const maybeTeardown = await withGlobalsAsync(async () =>
        mod.setupWidget!(frontendContext as unknown as SpindleFrontendContext, target),
      );
      if (typeof maybeTeardown === "function") {
        loadedModuleTeardown = maybeTeardown;
      }
    },

    unload,

    deliverBackendMessage(payload: unknown) {
      if (!isContextActive) return;
      const cloned = cloneIpcPayload(payload, "spindle.sendToFrontend");
      if (readyDeferred && !readyCalled) {
        queuedStartupMessages.push(cloned);
        return;
      }
      withGlobals(() => {
        for (const handler of [...backendMessageHandlers]) {
          handler(cloned);
        }
      });
    },

    emitHostEvent(event: string, payload: unknown) {
      if (!isContextActive) return;
      const cloned = cloneIpcPayload(payload, `hostEvent("${event}")`);
      withGlobals(() => {
        for (const handler of [...(eventHandlers.get(event) ?? [])]) {
          handler(cloned);
        }
      });
    },

    grantPermission(permission: string) {
      if (declaredPermissions.has(permission)) grantedPermissions.add(permission);
    },

    revokePermission(permission: string) {
      grantedPermissions.delete(permission);
      destroyPermissionGatedPlacements(permission);
    },

    mountHostAnchor(mount: string, scope: string, parentEl?: Element): HTMLElement {
      const anchor = doc.createElement("span");
      anchor.setAttribute("data-spindle-mount", mount);
      anchor.setAttribute("data-spindle-scope", scope);
      (parentEl ?? appShell).appendChild(anchor);
      replayDecorators();
      return anchor;
    },

    addChatMessage(msg: InitialChatMessageSpec): HTMLElement {
      messages.push(msg);
      const bubble = buildMessageBubble(msg);
      chatStream.appendChild(bubble);
      replayDecorators();
      return bubble;
    },

    replayDecorators,

    dispatchHostIntent(name: string, detail: HostIntentDetail): boolean {
      if (!isContextActive) return false;
      const handlers = hostIntentHandlers.get(name);
      if (!handlers || handlers.length === 0) return false;
      for (const handler of [...handlers]) {
        const claimed = withGlobals(() => handler(detail));
        if (claimed) return true;
      }
      return false;
    },

    setNextPickedFiles(files: SpindleUploadFile[]): void {
      nextPickedFiles = [...files];
    },

    setActiveChat(chat: { chatId: string | null; characterId: string | null }): void {
      currentActiveChat = { ...chat };
    },

    triggerFloatWidgetDragEnd(widgetId: string, pos: { x: number; y: number }): void {
      floatWidgets.get(widgetId)?.triggerDragEnd(pos);
    },
  };
}
