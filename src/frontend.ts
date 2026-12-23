import type { SpindleFrontendContext, SpindleFrontendTeardown } from "lumiverse-spindle-types";
import {
  isBackendMessage,
  type FrontendToBackendMessage,
  type PersonaStudioSnapshot,
} from "./shared/types";
import { createAddonFoldersEnhancer } from "./frontend/addon-folders-enhancer";
import { createChatIntegration, type StudioTabId } from "./frontend/chat-integration";
import { createPortabilityController } from "./frontend/portability-modals";
import { createStudioPanel } from "./frontend/studio-panel";
import { createImageUploads } from "./frontend/image-uploads";
import { PERSONA_STUDIO_CSS } from "./frontend/styles";

export function setup(ctx: SpindleFrontendContext): SpindleFrontendTeardown {
  let latestSnapshot: PersonaStudioSnapshot | null = null;
  const modelsByConnection = new Map<string, Array<{ id: string; label: string }>>();
  const disposers: Array<() => void> = [];

  // Register scoped .ps-* extension stylesheet
  const removeBaseStyle = ctx.dom.addStyle(PERSONA_STUDIO_CSS);
  disposers.push(removeBaseStyle);

  const send = (msg: FrontendToBackendMessage) => {
    ctx.sendToBackend(msg);
  };

  let studioPanel: ReturnType<typeof createStudioPanel> | null = null;
  const uploads = createImageUploads(ctx);
  disposers.push(uploads.destroy);

  const portability = createPortabilityController(ctx, {
    getSnapshot: () => latestSnapshot,
    send,
  });

  const addonFoldersEnhancer = createAddonFoldersEnhancer(ctx, {
    getSnapshot: () => latestSnapshot,
    send,
    openStudio: (personaId: string, tab: StudioTabId) => {
      studioPanel?.focusPersonaTab(personaId, tab);
    },
  });

  const chatIntegration = createChatIntegration(ctx, {
    uploads,
    getSnapshot: () => latestSnapshot,
    send,
    openStudio: (personaId: string, tab: StudioTabId) => {
      studioPanel?.focusPersonaTab(personaId, tab);
    },
    onComposerMounted: (anchorOrRoot) => {
      addonFoldersEnhancer.attachComposerHost(anchorOrRoot);
    },
  });

  studioPanel = createStudioPanel(ctx, {
    uploads,
    getSnapshot: () => latestSnapshot,
    getModelsForConnection: (connectionId: string) =>
      modelsByConnection.get(connectionId) ?? [],
    send,
    openGalleryModal: (personaId: string) => {
      chatIntegration.openGalleryAndAvatarModal(personaId);
    },
    openExportModal: (persona) => {
      portability.openExportModal(persona);
    },
    openImportModal: () => {
      portability.openImportModal();
    },
  });

  const applySnapshot = (snapshot: PersonaStudioSnapshot, notice?: string, styleSaveId?: string) => {
    latestSnapshot = snapshot;
    chatIntegration.syncFromSnapshot(snapshot);
    studioPanel?.render(snapshot, notice, styleSaveId ? { id: styleSaveId, ok: true } : undefined);
    addonFoldersEnhancer.syncFromSnapshot(snapshot);
    portability.handleSnapshotNotice(notice);
  };

  // Backend IPC listener
  disposers.push(
    ctx.onBackendMessage((raw) => {
      if (!isBackendMessage(raw)) return;
      switch (raw.type) {
        case "ps:upload:ack":
          uploads.acknowledge(raw);
          break;
        case "ps:export:start":
          portability.handleExportStart(raw);
          break;
        case "ps:export:part":
          portability.handleExportPart(raw);
          break;
        case "ps:import:ack":
          portability.handleImportAck(raw);
          break;
        case "ps:characters":
          portability.handleCharactersList(raw.characters);
          break;
        case "ps:snapshot":
          if (raw.regexSavedFor) studioPanel?.regexSaved(raw.regexSavedFor);
          applySnapshot(raw.snapshot, raw.notice, raw.styleSaveId);
          break;
        case "ps:models":
          modelsByConnection.set(raw.connectionId, raw.models);
          if (latestSnapshot) {
            studioPanel?.render(latestSnapshot);
          }
          break;
        case "ps:toast":
          if (latestSnapshot) {
            studioPanel?.render(latestSnapshot, raw.message);
          }
          break;
        case "ps:error":
          portability.handleError(raw.action, raw.message);
          if (latestSnapshot) {
            studioPanel?.render(
              latestSnapshot,
              `Error (${raw.action}): ${raw.message}`,
              raw.styleSaveId ? { id: raw.styleSaveId, ok: false } : undefined,
            );
          }
          break;
      }
    }),
  );

  // Host chat & persona switch events trigger a fresh sync
  disposers.push(
    ctx.events.on("CHAT_SWITCHED", () => {
      send({
        type: "ps:refresh",
        activeChatId: ctx.getActiveChat()?.chatId ?? null,
      });
    }),
  );
  disposers.push(
    ctx.events.on("PERSONA_CHANGED", () => {
      send({
        type: "ps:refresh",
        activeChatId: ctx.getActiveChat()?.chatId ?? null,
      });
    }),
  );

  // Initial loading state + handshake with backend
  studioPanel.render(null);
  send({
    type: "ps:init",
    activeChatId: ctx.getActiveChat()?.chatId ?? null,
  });

  return () => {
    for (const dispose of disposers.splice(0)) {
      dispose();
    }
    portability.destroy();
    addonFoldersEnhancer.destroy();
    chatIntegration.destroy();
    studioPanel?.destroy();
    studioPanel = null;
    latestSnapshot = null;
    modelsByConnection.clear();
  };
}
