import type { SpindleFrontendContext, SpindleFrontendTeardown } from "lumiverse-spindle-types";
import {
  isBackendMessage,
  type FrontendToBackendMessage,
  type PersonaStudioSnapshot,
} from "./shared/types";
import { createAddonFoldersEnhancer } from "./frontend/addon-folders-enhancer";
import { createChatIntegration, type StudioTabId } from "./frontend/chat-integration";
import { createStudioPanel } from "./frontend/studio-panel";
import { PERSONA_STUDIO_CSS } from "./frontend/styles";

export function setup(ctx: SpindleFrontendContext): SpindleFrontendTeardown {
  let latestSnapshot: PersonaStudioSnapshot | null = null;
  let lastNotice: string | null = null;
  const modelsByConnection = new Map<string, Array<{ id: string; label: string }>>();
  const disposers: Array<() => void> = [];

  // Register scoped .ps-* extension stylesheet
  const removeBaseStyle = ctx.dom.addStyle(PERSONA_STUDIO_CSS);
  disposers.push(removeBaseStyle);

  const send = (msg: FrontendToBackendMessage) => {
    ctx.sendToBackend(msg);
  };

  let studioPanel: ReturnType<typeof createStudioPanel> | null = null;

  const addonFoldersEnhancer = createAddonFoldersEnhancer(ctx, {
    getSnapshot: () => latestSnapshot,
    send,
    openStudio: (personaId: string, tab: StudioTabId) => {
      studioPanel?.focusPersonaTab(personaId, tab);
    },
  });

  const chatIntegration = createChatIntegration(ctx, {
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
    getSnapshot: () => latestSnapshot,
    getModelsForConnection: (connectionId: string) =>
      modelsByConnection.get(connectionId) ?? [],
    send,
    openGalleryModal: (personaId: string) => {
      chatIntegration.openGalleryAndAvatarModal(personaId);
    },
  });

  const applySnapshot = (snapshot: PersonaStudioSnapshot, notice?: string) => {
    latestSnapshot = snapshot;
    if (notice !== undefined) {
      lastNotice = notice;
    }
    chatIntegration.syncFromSnapshot(snapshot);
    studioPanel?.render(snapshot, lastNotice);
    addonFoldersEnhancer.syncFromSnapshot(snapshot);
  };

  // Backend IPC listener
  disposers.push(
    ctx.onBackendMessage((raw) => {
      if (!isBackendMessage(raw)) return;
      switch (raw.type) {
        case "ps:snapshot":
          applySnapshot(raw.snapshot, raw.notice);
          break;
        case "ps:models":
          modelsByConnection.set(raw.connectionId, raw.models);
          if (latestSnapshot) {
            studioPanel?.render(latestSnapshot, lastNotice);
          }
          break;
        case "ps:toast":
          lastNotice = raw.message;
          if (latestSnapshot) {
            studioPanel?.render(latestSnapshot, lastNotice);
          }
          break;
        case "ps:error":
          lastNotice = `Error (${raw.action}): ${raw.message}`;
          if (latestSnapshot) {
            studioPanel?.render(latestSnapshot, lastNotice);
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
    addonFoldersEnhancer.destroy();
    chatIntegration.destroy();
    studioPanel?.destroy();
    studioPanel = null;
    latestSnapshot = null;
    modelsByConnection.clear();
  };
}
