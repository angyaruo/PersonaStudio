import type { SpindleFrontendContext } from "lumiverse-spindle-types";
import { UPLOAD_PART_CHARS, type ImageUploadAck, type ImageUploadPart } from "../shared/types";
import { el, uint8ArrayToDataUrl } from "./helpers";

export type ImageUploads = ReturnType<typeof createImageUploads>;

export function createImageUploads(ctx: SpindleFrontendContext) {
  let pending: { id: string; index: number; finish: (error?: string) => void } | null = null;
  let stopped = false;
  let busy = false;
  let sequence = 0;
  let status = "";
  let destination: ImageUploadPart["destination"] | undefined;
  let owner: string | undefined;
  const outputs = new Map<HTMLElement, { kind: ImageUploadPart["destination"]; persona: string }>();

  function report(message: string) {
    status = message;
    for (const [node, target] of outputs) {
      if (!node.isConnected) outputs.delete(node);
      else node.textContent = target.kind === destination && target.persona === owner ? status : "";
    }
  }

  function transfer(part: ImageUploadPart) {
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => finish("No response from Lumiverse."), 60_000);
      function finish(error?: string) {
        clearTimeout(timer);
        pending = null;
        if (error) reject(new Error(error));
        else resolve();
      }
      pending = { id: part.transferId, index: part.index, finish };
      try { ctx.sendToBackend(part); }
      catch (err) { finish(String(err)); }
    });
  }

  async function pick(kind: ImageUploadPart["destination"], personaId: string) {
    if (stopped) return;
    if (busy) {
      for (const [node, target] of outputs) {
        if (target.kind === kind && target.persona === personaId) node.textContent = "An upload is already in progress.";
      }
      return;
    }
    busy = true;
    destination = kind;
    owner = personaId;
    report("");
    try {
      const files = await ctx.uploads.pickFile({ accept: ["image/*"], multiple: true });
      if (!files.length || stopped) return;
      const failed: string[] = [];
      let saved = 0;
      for (const [i, file] of files.entries()) {
        if (stopped) return;
        report(`Uploading ${i + 1} of ${files.length} · ${file.name}`);
        try {
          if (!file.bytes.length) throw new Error("Empty file.");
          const url = uint8ArrayToDataUrl(file.bytes, file.mimeType);
          const transferId = `${Date.now()}-${++sequence}`;
          for (let offset = 0; offset < url.length; offset += UPLOAD_PART_CHARS) {
            if (stopped) return;
            await transfer({
              type: "ps:upload:part", transferId, personaId, destination: kind, filename: file.name,
              data: url.slice(offset, offset + UPLOAD_PART_CHARS), index: offset / UPLOAD_PART_CHARS,
              last: offset + UPLOAD_PART_CHARS >= url.length,
            });
          }
          saved++;
        } catch (err) {
          failed.push(`${file.name} (${err instanceof Error ? err.message : String(err)})`);
        }
      }
      if (stopped) return;
      report(`Uploaded ${saved} of ${files.length}.` + (failed.length ? " Failed: " + failed.join(", ") : ""));
      ctx.sendToBackend({ type: "ps:refresh", activeChatId: ctx.getActiveChat()?.chatId ?? null });
    } catch (err) {
      if (!stopped) report(`Upload failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      busy = false;
    }
  }

  return {
    pick,
    status(kind: ImageUploadPart["destination"], persona: string) {
      for (const node of outputs.keys()) if (!node.isConnected) outputs.delete(node);
      const node = el("div", { className: "ps-upload-status", attrs: { role: "status" },
        text: kind === destination && persona === owner ? status : "" });
      outputs.set(node, { kind, persona });
      return node;
    },
    acknowledge(message: ImageUploadAck) {
      if (pending?.id === message.transferId && pending.index === message.index) pending.finish(message.error);
    },
    destroy() {
      stopped = true;
      pending?.finish("Extension closed.");
      outputs.clear();
    },
  };
}
