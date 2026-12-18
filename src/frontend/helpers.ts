import type { SpindleFrontendContext } from "lumiverse-spindle-types";
import type { FrontendToBackendMessage, PersonaStudioSnapshot } from "../shared/types";

export interface HostDomDecoratorMeta {
  mount: string;
  scope: string;
  node: Element;
  root: HTMLElement;
  owner?: string;
  generation?: number;
  liveAnchorId?: string;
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

/**
 * Encodes a binary `Uint8Array` (from `ctx.uploads.pickFile`) into a `data:<mime>;base64,...`
 * URL on the frontend so it can cross JSON IPC cleanly to `spindle.images.uploadFromDataUrl`.
 */
export function uint8ArrayToDataUrl(bytes: Uint8Array, mimeType: string): string {
  const safeMime = (mimeType || "image/png").trim() || "image/png";
  const CHUNK_SIZE = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const slice = bytes.subarray(i, i + CHUNK_SIZE);
    let chunk = "";
    for (let j = 0; j < slice.length; j += 1) {
      chunk += String.fromCharCode(slice[j]);
    }
    parts.push(chunk);
  }
  const binary = parts.join("");
  const base64 = typeof btoa === "function" ? btoa(binary) : "";
  return `data:${safeMime};base64,${base64}`;
}

export interface ElOptions {
  className?: string;
  text?: string;
  attrs?: Record<string, string>;
  onClick?: (ev: Event) => void;
  onChange?: (ev: Event) => void;
  onInput?: (ev: Event) => void;
}

/**
 * Lightweight, DOMPurify-free element builder (uses DOM APIs + addEventListener,
 * never inline event attributes or unsafe innerHTML).
 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  opts?: ElOptions,
  children?: Array<Node | string | null | undefined | false>,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (opts?.className) node.className = opts.className;
  if (opts?.text !== undefined) node.textContent = opts.text;
  if (opts?.attrs) {
    for (const [k, v] of Object.entries(opts.attrs)) {
      node.setAttribute(k, v);
    }
  }
  if (opts?.onClick) node.addEventListener("click", opts.onClick);
  if (opts?.onChange) node.addEventListener("change", opts.onChange);
  if (opts?.onInput) node.addEventListener("input", opts.onInput);
  if (children) {
    for (const child of children) {
      if (child === null || child === undefined || child === false) continue;
      if (typeof child === "string") {
        node.appendChild(document.createTextNode(child));
      } else {
        node.appendChild(child);
      }
    }
  }
  return node;
}

/** A theme-aware single choice group like Lumiverse's response preferences. */
export function pillGroup<T extends string>(
  label: string,
  key: string,
  options: readonly (readonly [T, string])[],
  initial: T,
  onChange: (value: T) => void,
): HTMLElement {
  const row = el("div", { className: "ps-row", attrs: { role: "group", "aria-label": label } });
  for (const [value, text] of options) {
    const button = el("button", {
      className: "ps-choice",
      text,
      attrs: { type: "button", [`data-ps-${key}`]: value, "aria-pressed": String(value === initial) },
      onClick: () => {
        if (button.getAttribute("aria-pressed") === "true") return;
        for (const sibling of row.children) sibling.setAttribute("aria-pressed", String(sibling === button));
        onChange(value);
      },
    });
    row.appendChild(button);
  }
  return el("div", { className: "ps-choice-field" }, [
    el("span", { className: "ps-choice-title", text: label }), row,
  ]);
}

export function togglePills(label: string, key: string, checked: boolean, change: (checked: boolean) => void) {
  return pillGroup(label, key, [["off", "Off"], ["on", "On"]], checked ? "on" : "off", v => change(v === "on"));
}

export function liveExpressionButton(
  chatId: string, personaId: string, label: string, active: boolean,
  send: (msg: FrontendToBackendMessage) => void,
) {
  return el("button", {
    className: "ps-btn ps-btn-sm",
    text: active ? "Clear current" : "Use now",
    attrs: { type: "button", "data-ps-live-expr": label, "aria-pressed": String(active) },
    onClick: () => send({ type: "ps:expr:set_active", chatId, personaId, label: active ? null : label }),
  });
}

export function avatarInheritanceControl(
  snapshot: PersonaStudioSnapshot,
  personaId: string,
  chatId: string | null,
  send: (msg: FrontendToBackendMessage) => void,
): HTMLElement | null {
  if (!chatId) return null;
  const overrides = snapshot.store.chats[chatId]?.activeAltAvatarByPersona;
  // A null override pins the base avatar, even when the persona default changes.
  const pinned = overrides && Object.hasOwn(overrides, personaId);
  const data = snapshot.store.personas[personaId];
  const label = data?.altAvatars.find((a) => a.id === data.defaultAltAvatarId)?.label ?? "Base Avatar";
  return el("div", { className: "ps-row" }, [
    el("span", {
      className: "ps-subtitle",
      text: pinned ? "This chat has its own avatar." : `Using persona default · ${label}`,
    }),
    pinned && el("button", {
      className: "ps-btn ps-btn-sm",
      text: "Use persona default",
      attrs: { type: "button", title: `Follow persona default (${label})`, "data-ps-inherit-avatar": "true" },
      onClick: () => send({ type: "ps:avatar:set_chat_active", chatId, personaId, avatarId: "inherit" }),
    }),
  ]);
}

/**
 * Renders one of Persona Studio's static SVG icon constants into an accessible `span.ps-icon`.
 */
export function svgIcon(svgMarkup: string, extraClass?: string, color?: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = extraClass ? `ps-icon ${extraClass}` : "ps-icon";
  span.setAttribute("aria-hidden", "true");
  if (color) span.style.color = color;
  span.innerHTML = svgMarkup;
  return span;
}

/**
 * Feature-detects live Lumiverse `ctx.ui.registerDomDecorator({ mount, render, update })`,
 * falling back to `ctx.registerDomDecorator({ target, decorate })` on older hosts.
 */
export function registerHostDomDecorator(
  ctx: SpindleFrontendContext,
  spec: HostDomDecoratorSpec,
): () => void {
  const uiAny = ctx.ui as unknown as {
    registerDomDecorator?: (s: HostDomDecoratorSpec) => () => void;
  };
  if (typeof uiAny?.registerDomDecorator === "function") {
    return uiAny.registerDomDecorator(spec);
  }
  const ctxAny = ctx as unknown as {
    registerDomDecorator?: (o: {
      target: string;
      decorate: (element: Element) => void | (() => void);
    }) => { destroy: () => void };
  };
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
          root,
        });
        return () => {
          if (typeof cleanup === "function") cleanup();
          root.remove();
        };
      },
    });
    return () => handle.destroy();
  }
  return () => {};
}

/**
 * Feature-detects live Lumiverse `ctx.ui.registerHostIntentHandler("image-preview", handler)`.
 */
export function registerHostIntent(
  ctx: SpindleFrontendContext,
  name: string,
  handler: HostIntentHandler,
): () => void {
  const uiAny = ctx.ui as unknown as {
    registerHostIntentHandler?: (n: string, h: HostIntentHandler) => () => void;
  };
  if (typeof uiAny?.registerHostIntentHandler === "function") {
    return uiAny.registerHostIntentHandler(name, handler);
  }
  return () => {};
}

export function extractPersonaIdFromAvatarUrl(url: string): string | null {
  const match = url.match(/\/api\/v1\/personas\/([^/?#]+)\/avatar/i);
  return match ? decodeURIComponent(match[1]) : null;
}

export function extractImageIdFromUrl(url: string): string | null {
  const match = url.match(/\/api\/v1\/images\/([^/?#]+)/i);
  return match ? decodeURIComponent(match[1]) : null;
}

export function extractPersonaIdFromEditorScope(scope: string): string | null {
  const match = scope.match(/^persona-editor:([^:]+):tab$/);
  return match ? match[1] : null;
}

/**
 * Determines whether a clicked `image-preview` URL belongs to a Persona (either via
 * `/api/v1/personas/<id>/avatar` or via a stored persona gallery/alt-avatar/expression image).
 * Returns `null` for character avatars so Lumiverse's native character preview runs untouched.
 */
export function resolvePersonaIdFromPreviewDetail(
  snapshot: PersonaStudioSnapshot | null,
  detail: HostIntentDetail,
): string | null {
  const url = typeof detail.imageUrl === "string" ? detail.imageUrl : "";
  if (!url) return null;

  // Explicit character avatar URLs must NEVER be claimed by Persona Studio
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
      if (p.imageId === imageId) return p.id;
    }
    for (const [personaId, pData] of Object.entries(snapshot.store.personas)) {
      if (
        pData.altAvatars.some((a) => a.imageId === imageId)
        || pData.expressions.some((e) => e.imageId === imageId)
        || pData.gallery.some((g) => g.imageId === imageId)
      ) {
        return personaId;
      }
    }
  }

  return null;
}
