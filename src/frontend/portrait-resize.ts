import type { SpindleFloatWidgetHandle, SpindleFrontendContext } from "lumiverse-spindle-types";
import type { PersonaExpressionConfig } from "../shared/types";
import { el } from "./helpers";

type Size = PersonaExpressionConfig["portraitSize"];
type Rect = Size & { x: number; y: number };
// Match Spindle's viewport inset so the host won't shift the anchored corner.
const INSET = 12;

function viewport(ctx: SpindleFrontendContext) {
  return ctx.ui.geometry?.layoutViewportSize?.() ?? { width: window.innerWidth, height: window.innerHeight };
}

function fit(size: Size, bounds: Size): Size {
  return {
    width: Math.max(1, Math.min(Math.floor(bounds.width), Math.max(156, Math.round(size.width)))),
    height: Math.max(1, Math.min(Math.floor(bounds.height), Math.max(180, Math.round(size.height)))),
  };
}

export function initialPortraitSize(ctx: SpindleFrontendContext, size: Size): Size {
  const view = viewport(ctx);
  return fit(size, { width: view.width - 2 * INSET, height: view.height - 2 * INSET });
}

/** Keep handles mounted while snapshots refresh the picker and sprite. */
export function addPortraitCorners(
  ctx: SpindleFrontendContext,
  widget: SpindleFloatWidgetHandle,
  initial: Size,
  save: (size: Size, position: { x: number; y: number }) => void,
): void {
  const { root } = widget;
  let size = initial;
  let drag: { pointer: number; corner: string; x: number; y: number; start: Rect } | null = null;
  function measure(): Rect {
    // The rendered widget may be clamped after a screen rotation.
    const rect = ctx.ui.geometry?.layoutElementRect?.(root);
    if (rect?.width && rect.height) {
      return { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
    }
    return { ...widget.getPosition(), width: root.offsetWidth || size.width, height: root.offsetHeight || size.height };
  }
  function apply(rect: Rect) {
    size = { width: rect.width, height: rect.height };
    widget.setSize(rect.width, rect.height);
    widget.moveTo(rect.x, rect.y);
  }

  for (const corner of ["nw", "ne", "sw", "se"]) {
    const west = corner.endsWith("w");
    const north = corner.startsWith("n");
    const label = `Resize portrait from ${north ? "top" : "bottom"} ${west ? "left" : "right"}`;
    const handle = el("button", {
      className: "ps-portrait-corner",
      attrs: {
        type: "button", "data-ps-corner": corner, "aria-label": label,
        title: label + " (drag or use arrow keys)",
      },
    });
    function resize(start: Rect, dx: number, dy: number) {
      const view = viewport(ctx);
      const right = start.x + start.width;
      const bottom = start.y + start.height;
      const next = fit({
        width: start.width + (west ? -dx : dx),
        height: start.height + (north ? -dy : dy),
      }, {
        width: (west ? right : view.width - start.x) - INSET,
        height: (north ? bottom : view.height - start.y) - INSET,
      });
      apply({ ...next, x: west ? right - next.width : start.x, y: north ? bottom - next.height : start.y });
    }
    handle.addEventListener("pointerdown", event => {
      event.preventDefault();
      event.stopPropagation();
      if (drag || event.button !== 0 || event.isPrimary === false || widget.isFullscreen()) return;
      handle.setPointerCapture?.(event.pointerId);
      drag = { pointer: event.pointerId, corner, x: event.clientX, y: event.clientY, start: measure() };
    });
    handle.addEventListener("pointermove", event => {
      if (!drag || drag.corner !== corner || drag.pointer !== event.pointerId) return;
      const scale = ctx.ui.geometry?.getUiScale?.() || 1;
      resize(drag.start, (event.clientX - drag.x) / scale, (event.clientY - drag.y) / scale);
    });
    function finish(event: PointerEvent) {
      if (!drag || drag.corner !== corner || drag.pointer !== event.pointerId) return;
      const { start } = drag;
      drag = null;
      if (event.type !== "pointerup") apply(start);
      else if (start.width !== size.width || start.height !== size.height) save(size, widget.getPosition());
    }
    handle.addEventListener("pointerup", finish);
    handle.addEventListener("pointercancel", finish);
    handle.addEventListener("lostpointercapture", finish);
    handle.addEventListener("keydown", event => {
      if (drag || widget.isFullscreen()) return;
      const dx = event.key === "ArrowRight" ? 8 : event.key === "ArrowLeft" ? -8 : 0;
      const dy = event.key === "ArrowDown" ? 8 : event.key === "ArrowUp" ? -8 : 0;
      if (!dx && !dy) return;
      event.preventDefault();
      event.stopPropagation();
      resize(measure(), dx, dy);
      save(size, widget.getPosition());
    });
    root.appendChild(handle);
  }
}
