import { normalizeExpressionLabel } from "../shared/expression-matcher";
import {
  imageUrlFromId, type FrontendToBackendMessage, type PersonaAltAvatar, type PersonaExpressionItem,
  type PersonaGalleryItem, type PersonaStudioSnapshot,
} from "../shared/types";
import { el, svgIcon } from "./helpers";

const PENCIL = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m15 5 4 4M3 21l5-1L21 7a2.8 2.8 0 0 0-4-4L4 16z"/></svg>';

interface ThumbnailActions {
  getSnapshot: () => PersonaStudioSnapshot | null;
  send: (msg: FrontendToBackendMessage) => void;
}

/** Shared by Studio and the in-chat image pickers. */
export function editableThumbnail(
  item: PersonaGalleryItem | PersonaExpressionItem | PersonaAltAvatar,
  personaId: string,
  actions: ThumbnailActions,
  { preview, alternate = false }: { preview?: () => void; alternate?: boolean } = {},
): HTMLElement[] {
  const expression = !alternate && "label" in item;
  const name = "title" in item ? item.title : ("displayName" in item ? item.displayName : null) ?? item.label;
  const hint = "Double-click or press and hold to rename";
  const image = el("img", {
    className: "ps-thumb-img ps-rename-target",
    attrs: { src: imageUrlFromId(item.imageId), alt: name, title: hint, draggable: "false" },
  });
  const text = el("strong", { className: "ps-image-name ps-rename-target", text: name, attrs: { title: name } });
  const pencil = el("button", {
    className: "ps-rename-button",
    attrs: { type: "button", title: hint, "aria-label": "Rename " + name, "data-ps-rename": item.id },
    onClick: () => begin(),
  }, [svgIcon(PENCIL)]);
  const row = el("div", { className: "ps-image-title" }, [text, pencil]);
  let press: ReturnType<typeof setTimeout> | undefined;
  let previewTimer: ReturnType<typeof setTimeout> | undefined;
  let editing = false;

  function cancelPress() {
    clearTimeout(press);
    press = undefined;
  }

  function begin() {
    cancelPress();
    clearTimeout(previewTimer);
    if (editing || !row.isConnected) return;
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
    const button = (label: string, action: () => void) => {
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
      if (value === name) return cancel();
      if (!value) {
        message.textContent = "Enter a name.";
        return;
      }
      if (alternate) {
        actions.send({ type: "ps:avatar:rename", personaId, avatarId: item.id, label: value });
      } else if (expression) {
        const label = normalizeExpressionLabel(value);
        const others = actions.getSnapshot()?.store.personas[personaId]?.expressions ?? [];
        if (!label || others.some(e => e.id !== item.id && e.label.toLowerCase() === label)) {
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
    input.addEventListener("keydown", event => {
      if (event.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Enter") save();
      else cancel();
    });
    button("Save", save);
    button("Cancel", cancel);
    row.classList.add("ps-renaming");
    row.replaceChildren(input, message, controls);
    input.focus();
    input.select();
  }

  for (const target of [text, image]) {
    target.addEventListener("dblclick", event => {
      event.preventDefault();
      begin();
    });
    let startX = 0;
    let startY = 0;
    target.addEventListener("pointerdown", event => {
      cancelPress();
      if (event.pointerType === "mouse" || event.isPrimary === false || event.button !== 0) return;
      startX = event.clientX;
      startY = event.clientY;
      press = setTimeout(begin, 500);
    });
    target.addEventListener("pointermove", event => {
      if (press && Math.hypot(event.clientX - startX, event.clientY - startY) > 10) cancelPress();
    });
    for (const type of ["pointerup", "pointercancel", "pointerleave"]) target.addEventListener(type, cancelPress);
    target.addEventListener("contextmenu", event => {
      if (press || editing) event.preventDefault();
    });
  }
  if (preview) {
    image.addEventListener("click", () => {
      clearTimeout(previewTimer);
      if (!editing) previewTimer = setTimeout(() => {
        if (image.isConnected && !editing) preview();
      }, 300);
    });
  }
  return [image, row];
}
