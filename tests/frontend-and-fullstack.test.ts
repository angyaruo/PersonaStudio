import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import type { PersonaDTO, SpindleManifest } from "lumiverse-spindle-types";
import { createFullStackSpindleBench } from "../bench/fullstack/bridge-harness";

const REPO_DIR = resolve(import.meta.dir, "..");
const BACKEND_BUNDLE = resolve(REPO_DIR, "dist/backend.js");
const FRONTEND_BUNDLE = resolve(REPO_DIR, "dist/frontend.js");
const manifest = (await Bun.file(resolve(REPO_DIR, "spindle.json")).json()) as SpindleManifest;

const SAMPLE_PNG_BYTES = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
]);

function makePersona(id: string, name: string, overrides?: Partial<PersonaDTO>): PersonaDTO {
  const now = Math.floor(Date.now() / 1000);
  return {
    id,
    name,
    title: "Starlight Bard",
    description: `Persona ${name}`,
    image_id: null,
    attached_world_book_id: null,
    folder: "",
    is_default: id === "p-aria",
    metadata: {},
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

describe("Persona Studio Fullstack (dist/backend.js + dist/frontend.js)", () => {
  test("in-chat persona avatar click opens Gallery & Avatar modal, swaps ONLY user avatars, and passes character clicks through", async () => {
    const stack = createFullStackSpindleBench({
      manifest,
      repoDir: REPO_DIR,
      strictManifestPermissions: true,
      strictUserRouting: true,
      strictSanitization: true,
    });
    stack.backend.seedPersona(makePersona("p-aria", "Aria"));
    stack.backend.setActivePersona("p-aria");
    stack.backend.setActiveChat("chat-1");
    await stack.loadBackend(BACKEND_BUNDLE);

    const fe = await stack.openSession({
      userId: "user-alice",
      frontendModulePath: FRONTEND_BUNDLE,
      activeChat: { chatId: "chat-1", characterId: "char-1" },
      initialMessages: [
        { id: "msg-char-1", content: "Greetings!", isUser: false },
        { id: "msg-user-1", content: "Hello!", isUser: true, personaId: "p-aria" },
      ],
    });
    await stack.flush();

    // Clicking a CHARACTER avatar must NOT be claimed by Persona Studio!
    const charClaimed = fe.dispatchHostIntent("image-preview", {
      imageUrl: "/api/v1/characters/char-1/avatar",
      caption: "Lyra",
      source: "bubble-message-avatar",
    });
    expect(charClaimed).toBe(false);
    expect(fe.openModals.size).toBe(0);

    // Clicking a USER PERSONA avatar MUST claim image-preview and open Gallery & Avatars modal!
    const personaClaimed = fe.dispatchHostIntent("image-preview", {
      imageUrl: "/api/v1/personas/p-aria/avatar",
      caption: "Aria",
      source: "bubble-message-avatar",
    });
    expect(personaClaimed).toBe(true);
    expect(fe.openModals.size).toBe(1);

    // Simulate Lumiverse's Vite CSS-Module hashed classes AND an embedded markdown image in body
    const userBubble = fe.document.querySelector('[data-message-id="msg-user-1"]')!;
    userBubble.querySelector(".avatar")!.className = "_avatar_9f2a1_18";
    userBubble.querySelector(".avatarBg")!.className = "_avatarBg_4b1c2_9";
    userBubble.querySelector(".avatarBgImg")!.className = "_avatarBgImg_4b1c2_12";
    const inlineImg = fe.document.createElement("img");
    inlineImg.setAttribute("src", "https://example.com/inline-meme.png");
    userBubble.querySelector(".message-body")!.appendChild(inlineImg);

    // Upload a new alternate avatar straight from the in-chat modal!
    fe.setNextPickedFiles([
      {
        name: "formal_gown.png",
        mimeType: "image/png",
        sizeBytes: SAMPLE_PNG_BYTES.byteLength,
        bytes: SAMPLE_PNG_BYTES,
      },
    ]);
    const uploadBtn = fe.document.querySelector('[data-ps-modal-upload-avatar="true"]') as HTMLElement | null;
    expect(uploadBtn).not.toBeNull();
    fe.withGlobals(() => uploadBtn!.click());
    await new Promise((r) => setTimeout(r, 10));
    await stack.flush();

    // User message avatar + background avatar swapped to /api/v1/images/<id> despite hashed classes,
    // while inline message-body image stays 100% untouched!
    const userAvatarImg = userBubble.querySelector('._avatar_9f2a1_18 img')!;
    const userBgImg = userBubble.querySelector('img._avatarBgImg_4b1c2_12')!;
    expect(userAvatarImg.getAttribute("src")).toMatch(/^\/api\/v1\/images\/img_/);
    expect(userBgImg.getAttribute("src")).toBe(userAvatarImg.getAttribute("src"));
    expect(inlineImg.getAttribute("src")).toBe("https://example.com/inline-meme.png");

    // Character message avatar MUST remain completely untouched!
    const charBubble = fe.document.querySelector('[data-message-id="msg-char-1"]')!;
    expect(charBubble.querySelector(".avatar img")!.getAttribute("src")).toBe("/api/v1/characters/char-1/avatar");
    expect(charBubble.getAttribute("data-persona-studio-persona")).toBeNull();

    // Clicking "Use in Chat" on Base Avatar restores original avatar src
    const useBaseBtn = fe.document.querySelector('[data-ps-use-base-avatar="true"]') as HTMLElement;
    fe.withGlobals(() => useBaseBtn.click());
    await stack.flush();
    expect(userAvatarImg.getAttribute("src")).toBe("/api/v1/personas/p-aria/avatar");
    expect(inlineImg.getAttribute("src")).toBe("https://example.com/inline-meme.png");

    const reports = await stack.shutdown();
    for (const report of reports.values()) {
      expect(report.clean).toBe(true);
    }
    expect(fe.sanitizationStrips).toEqual([]);
  });

  test("composer expression picker stamps next user message, updates floating Sprite Portrait, and degrades cleanly when ui_panels is revoked", async () => {
    const stack = createFullStackSpindleBench({
      manifest,
      repoDir: REPO_DIR,
      strictManifestPermissions: true,
      strictUserRouting: true,
      strictSanitization: true,
    });
    stack.backend.seedPersona(makePersona("p-aria", "Aria"));
    stack.backend.setActivePersona("p-aria");
    stack.backend.setActiveChat("chat-1");
    await stack.loadBackend(BACKEND_BUNDLE);

    const fe = await stack.openSession({
      userId: "user-alice",
      frontendModulePath: FRONTEND_BUNDLE,
      activeChat: { chatId: "chat-1", characterId: "char-1" },
    });
    await stack.flush();

    // Upload 2 expression sprites via Studio drawer -> Expressions tab
    const exprTabBtn = fe.drawerTabs.get("persona_studio")!.root.querySelector('[data-ps-tab="expressions"]') as HTMLElement;
    fe.withGlobals(() => exprTabBtn.click());
    fe.setNextPickedFiles([
      { name: "01_happy.png", mimeType: "image/png", sizeBytes: SAMPLE_PNG_BYTES.byteLength, bytes: SAMPLE_PNG_BYTES },
      { name: "02_blush.png", mimeType: "image/png", sizeBytes: SAMPLE_PNG_BYTES.byteLength, bytes: SAMPLE_PNG_BYTES },
    ]);
    const uploadExprBtn = fe.drawerTabs.get("persona_studio")!.root.querySelector('[data-ps-upload-exprs="true"]') as HTMLElement;
    fe.withGlobals(() => uploadExprBtn.click());
    await new Promise((r) => setTimeout(r, 15));
    await stack.flush();

    // Floating Sprite Portrait should now exist (ui_panels granted + expressions present + displayMode="both")!
    expect(fe.floatWidgets.size).toBe(1);
    const portraitEntry = [...fe.floatWidgets.values()][0];
    expect(portraitEntry.handle.root.querySelector('[data-ps-portrait="p-aria"]')).not.toBeNull();

    // Drag portrait -> persists coordinates to backend!
    fe.triggerFloatWidgetDragEnd(portraitEntry.handle.widgetId, { x: 180, y: 260 });
    await stack.flush();

    // Click composer pill button in chat_input_tools_left -> queue "blush" for next user message
    const composerBtn = fe.document.querySelector('[data-ps-composer-btn="true"]') as HTMLElement;
    expect(composerBtn).not.toBeNull();
    fe.withGlobals(() => composerBtn.click());
    expect(fe.openModals.size).toBe(1);

    const queueBlushBtn = fe.document.querySelector('[data-ps-queue-expr="blush"]') as HTMLElement;
    expect(queueBlushBtn).not.toBeNull();
    fe.withGlobals(() => queueBlushBtn.click());
    await stack.flush();

    // Composer pill now reflects queued next expression!
    expect(fe.document.querySelector('[data-ps-composer-btn="true"]')?.textContent).toContain("Next: blush");

    // Simulate sending the user message -> processor stamps extra, MESSAGE_SENT persists, new bubble renders
    const processed = await stack.backend.runMessageContentProcessors({
      chatId: "chat-1",
      content: "O-oh, stop it!",
      isUser: true,
      origin: "create",
      userId: "user-alice",
    });
    stack.backend.emitEvent(
      "MESSAGE_SENT",
      { chatId: "chat-1", message: { id: "msg-user-blush", is_user: true, content: "O-oh, stop it!", extra: processed.extra } },
      "user-alice",
    );
    await new Promise((r) => setTimeout(r, 20));
    await stack.flush();

    const newBubble = fe.addChatMessage({
      id: "msg-user-blush",
      content: "O-oh, stop it!",
      isUser: true,
      personaId: "p-aria",
    });
    expect(newBubble.getAttribute("data-persona-studio-persona")).toBe("p-aria");
    expect(newBubble.querySelector('[data-ps-msg-expression="blush"]')).not.toBeNull();
    expect(newBubble.querySelector(".avatar img")!.getAttribute("src")).toMatch(/^\/api\/v1\/images\/img_/);
    expect(portraitEntry.handle.root.querySelector('[data-ps-portrait-label="blush"]')).not.toBeNull();

    // Revoking ui_panels live cleanly destroys portrait without crashing!
    stack.revokePermission("ui_panels");
    await new Promise((r) => setTimeout(r, 15));
    await stack.flush();
    expect(fe.floatWidgets.size).toBe(0);

    const reports = await stack.shutdown();
    for (const report of reports.values()) {
      expect(report.clean).toBe(true);
    }
  });

  test("persona_editor_tab mounts quick-jump controls, and Custom CSS + HTML Forum Signature isolates user messages & obeys kill-switch", async () => {
    const stack = createFullStackSpindleBench({
      manifest,
      repoDir: REPO_DIR,
      strictManifestPermissions: true,
      strictUserRouting: true,
      strictSanitization: true,
    });
    stack.backend.seedPersona(makePersona("p-aria", "Aria"));
    stack.backend.setActivePersona("p-aria");
    stack.backend.setActiveChat("chat-1");
    await stack.loadBackend(BACKEND_BUNDLE);

    const fe = await stack.openSession({
      userId: "user-alice",
      frontendModulePath: FRONTEND_BUNDLE,
      activeChat: { chatId: "chat-1", characterId: "char-1" },
      initialMessages: [
        { id: "msg-char-1", content: "Welcome back.", isUser: false },
        { id: "msg-user-1", content: "Good to be here!", isUser: true, personaId: "p-aria" },
      ],
    });
    await stack.flush();

    // Mount Lumiverse's native PersonaEditor anchor -> Persona Studio injects quick-jump pills!
    const editorAnchor = fe.mountHostAnchor("persona_editor_tab", "persona-editor:p-aria:tab");
    const openStyleBtn = editorAnchor.querySelector('[data-ps-editor-open-tab="style"]') as HTMLElement;
    expect(openStyleBtn).not.toBeNull();
    fe.withGlobals(() => openStyleBtn.click());
    await stack.flush();

    // Configure Custom CSS & HTML Forum Signature for Aria inside the Style tab
    const drawerRoot = fe.drawerTabs.get("persona_studio")!.root;
    const enabledBox = drawerRoot.querySelector('[data-ps-style-enabled="true"]') as HTMLInputElement;
    const cssArea = drawerRoot.querySelector('[data-ps-style-css="true"]') as HTMLTextAreaElement;
    const sigArea = drawerRoot.querySelector('[data-ps-style-sig="true"]') as HTMLTextAreaElement;
    const saveBtn = drawerRoot.querySelector('[data-ps-save-style="true"]') as HTMLElement;

    enabledBox.checked = true;
    cssArea.value = "& { border: 2px solid #a78bfa; } .message-body { letter-spacing: 0.02em; }";
    sigArea.value = '<div class="forum-sig"><em>~ {{persona_name}}, {{persona_title}} ~</em></div>';
    fe.withGlobals(() => saveBtn.click());
    await stack.flush();

    // Verify scoped <style> injected with !important targeting ONLY p-aria user bubbles
    const styles = Array.from(fe.document.head.querySelectorAll("style")).map((s) => s.textContent ?? "");
    const customCss = styles.find((s) => s.includes('data-persona-studio-persona="p-aria"')) ?? "";
    expect(customCss).toContain('[data-message-id][data-part="user"][data-persona-studio-persona="p-aria"]');
    expect(customCss).toContain("border: 2px solid #a78bfa !important");
    expect(fe.warnings).toEqual([]);

    // Verify HTML forum signature rendered ONLY inside user bubble, NEVER inside character bubble!
    const userBubble = fe.document.querySelector('[data-message-id="msg-user-1"]')!;
    const charBubble = fe.document.querySelector('[data-message-id="msg-char-1"]')!;
    const userSig = userBubble.querySelector(".ps-sig-slot");
    expect(userSig).not.toBeNull();
    expect(userSig!.textContent).toContain("~ Aria, Starlight Bard ~");
    expect(charBubble.querySelector(".ps-sig-slot")).toBeNull();

    // Click Emergency Kill-Switch -> immediately strips custom CSS and signatures from DOM!
    const killBtn = fe.drawerTabs.get("persona_studio")!.root.querySelector('[data-ps-killswitch-btn="true"]') as HTMLElement;
    fe.withGlobals(() => killBtn.click());
    await stack.flush();

    const stylesAfterKill = Array.from(fe.document.head.querySelectorAll("style")).map((s) => s.textContent ?? "");
    expect(stylesAfterKill.some((s) => s.includes('data-persona-studio-persona="p-aria"'))).toBe(false);
    expect(userBubble.querySelector(".ps-sig-slot")).toBeNull();

    // Multi-user isolation & primary-tab superseding check
    const bobFe = await stack.openSession({
      userId: "user-bob",
      frontendModulePath: FRONTEND_BUNDLE,
      activeChat: { chatId: "chat-bob", characterId: "char-1" },
    });
    const aliceTab2 = await stack.openSession({
      userId: "user-alice",
      frontendModulePath: FRONTEND_BUNDLE,
      activeChat: { chatId: "chat-1", characterId: "char-1" },
      supersedeExistingPrimary: true,
    });
    await stack.flush();

    expect(fe.isActive()).toBe(false);
    expect(aliceTab2.isActive()).toBe(true);
    expect(bobFe.document.querySelector(".ps-sig-slot")).toBeNull();

    const reports = await stack.shutdown();
    for (const report of reports.values()) {
      expect(report.clean).toBe(true);
      expect(report.leakedIntervals).toBe(0);
      expect(report.leakedWindowListeners).toEqual([]);
      expect(report.leakedDocumentListeners).toEqual([]);
    }
    expect(fe.sanitizationStrips).toEqual([]);
    expect(bobFe.sanitizationStrips).toEqual([]);
    expect(aliceTab2.sanitizationStrips).toEqual([]);
  });
});
