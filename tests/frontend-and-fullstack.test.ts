import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import type { PersonaDTO, SpindleManifest } from "lumiverse-spindle-types";
import { createFullStackSpindleBench } from "../bench/fullstack/bridge-harness";
import type { BackendToFrontendMessage } from "../src/shared/types";

const REPO_DIR = resolve(import.meta.dir, "..");
const BACKEND_BUNDLE = resolve(REPO_DIR, "dist/backend.js");
const FRONTEND_BUNDLE = resolve(REPO_DIR, "dist/frontend.js");
const manifest = (await Bun.file(resolve(REPO_DIR, "spindle.json")).json()) as SpindleManifest;

const SAMPLE_PNG_BYTES = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
]);

function paintedAvatar(img: Element) {
  if (!img.hasAttribute("data-ps-avatar")) return img.getAttribute("src");
  const css = img.ownerDocument.defaultView!.getComputedStyle(img);
  expect(css.content).toBe("var(--ps-avatar-image)");
  return css.getPropertyValue("--ps-avatar-image").match(/^url\("(.+)"\)$/)?.[1];
}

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
    const lazy = fe.document.createElement("div");
    const native = userBubble.querySelector<HTMLImageElement>("._avatar_9f2a1_18 img")!;
    native.replaceWith(lazy);
    const spinner = fe.document.createElement("div");
    spinner.style.position = "absolute";
    native.style.opacity = "0";
    lazy.append(spinner, native);
    let sourceWrites = 0;
    const changes = new fe.window.MutationObserver(records => { sourceWrites += records.length; });
    changes.observe(userBubble, { attributes: true, attributeFilter: ["src"], subtree: true });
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
    expect(paintedAvatar(userAvatarImg)).toMatch(/^\/api\/v1\/images\/img_/);
    expect(paintedAvatar(userBgImg)).toBe(paintedAvatar(userAvatarImg));
    expect(userAvatarImg.getAttribute("src")).toBe("/api/v1/personas/p-aria/avatar");
    expect(userBgImg.getAttribute("src")).toBe(userAvatarImg.getAttribute("src"));
    expect(fe.window.getComputedStyle(spinner).display).toBe("none");
    expect(inlineImg.hasAttribute("data-ps-avatar")).toBe(false);
    expect(inlineImg.getAttribute("src")).toBe("https://example.com/inline-meme.png");

    // Character message avatar MUST remain completely untouched!
    const charBubble = fe.document.querySelector('[data-message-id="msg-char-1"]')!;
    expect(charBubble.querySelector(".avatar img")!.getAttribute("src")).toBe("/api/v1/characters/char-1/avatar");
    expect(charBubble.getAttribute("data-persona-studio-persona")).toBeNull();

    // Clicking "Use in Chat" on Base Avatar hands display back to the native loader.
    const useBaseBtn = fe.document.querySelector('[data-ps-use-base-avatar="true"]') as HTMLElement;
    fe.withGlobals(() => useBaseBtn.click());
    await stack.flush();
    expect(paintedAvatar(userAvatarImg)).toBe("/api/v1/personas/p-aria/avatar");
    expect(userAvatarImg.hasAttribute("data-ps-avatar")).toBe(false);
    expect(fe.window.getComputedStyle(spinner).display).not.toBe("none");
    expect(inlineImg.getAttribute("src")).toBe("https://example.com/inline-meme.png");

    // The forced base stays pinned until the modal explicitly clears this chat's override.
    const drawer = fe.drawerTabs.get("persona_studio")!.root;
    const modal = [...fe.openModals.values()][0]!.root;
    const click = async (root: HTMLElement, selector: string) => {
      fe.withGlobals(() => root.querySelector<HTMLElement>(selector)!.click());
      await stack.flush();
    };
    await click(modal, "[data-ps-set-default-avatar]");
    expect(paintedAvatar(userAvatarImg)).toBe("/api/v1/personas/p-aria/avatar");
    await click(modal, "[data-ps-inherit-avatar]");
    expect(paintedAvatar(userAvatarImg)).toMatch(/^\/api\/v1\/images\/img_/);
    expect(modal.querySelector("[data-ps-inherit-avatar]")).toBeNull();

    // Even an alternate pinned to the same image as the default is a real override.
    await click(modal, "[data-ps-use-chat-avatar]");
    await click(drawer, "[data-ps-tab=avatars]");
    const renameAvatar = async (root: HTMLElement, label: string) => {
      const input = root.querySelector<HTMLInputElement>("[data-ps-rename-input]")!;
      input.value = label;
      fe.withGlobals(() => input.dispatchEvent(new fe.window.KeyboardEvent("keydown", { key: "Enter" })));
      await stack.flush();
    };
    const active = paintedAvatar(userAvatarImg);
    fe.withGlobals(() => drawer.querySelector("[data-ps-studio-avatar] .ps-rename-target")!
      .dispatchEvent(new fe.window.MouseEvent("dblclick", { bubbles: true })));
    await renameAvatar(drawer, "Evening Gown");
    expect(modal.querySelector("[data-ps-avatar-card] .ps-image-name")!.textContent).toBe("Evening Gown");
    await click(modal, "[data-ps-avatar-card] [data-ps-rename]");
    await renameAvatar(modal, "Summer Ball");
    expect(drawer.querySelector("[data-ps-studio-avatar] .ps-image-name")!.textContent).toBe("Summer Ball");
    const touch = new fe.window.MouseEvent("pointerdown", { bubbles: true });
    Object.defineProperty(touch, "pointerType", { value: "touch" });
    fe.withGlobals(() => modal.querySelector("[data-ps-avatar-card] .ps-image-name")!.dispatchEvent(touch));
    await new Promise(resolve => setTimeout(resolve, 550));
    await renameAvatar(modal, "Winter Ball");
    expect(drawer.querySelector("[data-ps-studio-avatar] .ps-image-name")!.textContent).toBe("Winter Ball");
    expect(paintedAvatar(userAvatarImg)).toBe(active);
    await click(drawer, "[data-ps-tab=style]");
    await click(drawer, "[data-ps-style-mode=box_studio]");
    await click(drawer, "[data-ps-style-enabled=on]");
    await click(drawer, "[data-ps-save-style]");
    fe.replayDecorators();
    expect(paintedAvatar(userAvatarImg)).toBe(active);
    expect(fe.window.getComputedStyle(spinner).display).toBe("none");
    await click(drawer, "[data-ps-tab=avatars]");
    await click(drawer, "[data-ps-inherit-avatar]");
    expect(drawer.querySelector("[data-ps-inherit-avatar]")).toBeNull();
    expect(modal.querySelector("[data-ps-inherit-avatar]")).toBeNull();
    await click(modal, "[data-ps-set-default-avatar]");
    expect(paintedAvatar(userAvatarImg)).toBe("/api/v1/personas/p-aria/avatar");
    expect(sourceWrites + changes.takeRecords().length).toBe(0);
    changes.disconnect();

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
    expect(portraitEntry.options).toMatchObject({ width: 200, height: 324, chromeless: true });
    expect(portraitEntry.handle.root.querySelector('[data-ps-portrait="p-aria"]')).not.toBeNull();

    // Drag portrait -> persists coordinates to backend!
    fe.triggerFloatWidgetDragEnd(portraitEntry.handle.widgetId, { x: 180, y: 260 });
    await stack.flush();
    const widget = portraitEntry.handle;
    const dragCorner = async (corner: string, dx: number, dy: number, cancel = false) => {
      const grip = widget.root.querySelector<HTMLElement>(`[data-ps-corner=${corner}]`)!;
      const fire = (type: string, x: number, y: number) => fe.withGlobals(() =>
        grip.dispatchEvent(new fe.window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })));
      expect(fire("pointerdown", 0, 0)).toBe(false);
      fire("pointermove", dx, dy);
      fire(cancel ? "pointercancel" : "pointerup", dx, dy);
      await stack.flush();
    };
    await dragCorner("se", 40, 30);
    expect(widget.getPosition()).toEqual({ x: 180, y: 260 });
    expect(widget.root.style.width).toBe("240px");
    expect(widget.root.style.height).toBe("354px");
    await dragCorner("nw", -20, -10);
    expect(widget.getPosition()).toEqual({ x: 160, y: 250 });
    await dragCorner("ne", 10, 20);
    expect(widget.getPosition()).toEqual({ x: 160, y: 270 });
    await dragCorner("sw", 10, -30);
    expect(widget.getPosition()).toEqual({ x: 170, y: 270 });
    await dragCorner("nw", 900, 900, true);
    expect(widget.getPosition()).toEqual({ x: 170, y: 270 });
    expect(widget.root.style.width).toBe("260px");
    expect(widget.root.style.height).toBe("314px");
    const corner = widget.root.querySelector("[data-ps-corner=se]")!;
    fe.withGlobals(() => corner.dispatchEvent(new fe.window.KeyboardEvent("keydown", { key: "ArrowRight" })));
    await stack.flush();
    expect(widget.root.style.width).toBe("268px");

    // Click composer pill button in chat_input_tools_left -> queue "blush" for next user message
    const composerBtn = fe.document.querySelector('[data-ps-composer-btn="true"]') as HTMLElement;
    expect(composerBtn).not.toBeNull();
    fe.withGlobals(() => composerBtn.click());
    expect(fe.openModals.size).toBe(1);

    const queueBlushBtn = fe.document.querySelector('[data-ps-queue-expr="blush"]') as HTMLElement;
    expect(queueBlushBtn).not.toBeNull();
    fe.withGlobals(() => queueBlushBtn.click());
    await stack.flush();

    // Composer icon button now reflects queued next expression (without text pill clutter!)
    const updatedComposerBtn = fe.document.querySelector('[data-ps-composer-btn="true"]') as HTMLElement;
    expect(updatedComposerBtn).toBe(composerBtn); // Same DOM node survived snapshot updates!
    expect(updatedComposerBtn.getAttribute("data-ps-queued-expression")).toBe("blush");
    expect(updatedComposerBtn.getAttribute("title")).toContain("blush");

    // Desktop click-survival regression: 5 rapid MutationObserver replayDecorators() ticks
    // must NOT destroy/replace the composer <button> node mid-click!
    for (let i = 0; i < 5; i += 1) {
      fe.replayDecorators();
    }
    expect(fe.document.querySelector('[data-ps-composer-btn="true"]')).toBe(composerBtn);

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
    expect(paintedAvatar(newBubble.querySelector(".avatar img")!)).toMatch(/^\/api\/v1\/images\/img_/);
    expect(portraitEntry.handle.root.querySelector('[data-ps-portrait-label="blush"]')).not.toBeNull();

    const drawer = fe.drawerTabs.get("persona_studio")!.root;
    const click = async (selector: string) => {
      fe.withGlobals(() => drawer.querySelector<HTMLElement>(selector)!.click());
      await stack.flush();
    };
    const previous = fe.addChatMessage({ id: "older", content: "Hello", isUser: true, personaId: "p-aria" });
    const other = fe.addChatMessage({ id: "other", content: "Hi", isUser: true, personaId: "p-lyra" });
    const avatar = (bubble: Element) => paintedAvatar(bubble.querySelector(".avatar img")!);
    const blush = avatar(newBubble);
    const happy = drawer.querySelector("[data-ps-studio-expr=happy] img")!.getAttribute("src");
    await click("[data-ps-expr-avatar=live]");
    expect(avatar(previous)).toBe(blush);
    await click("[data-ps-live-expr=happy]");
    expect(avatar(previous)).toBe(happy);
    expect(avatar(newBubble)).toBe(happy);
    expect(paintedAvatar(previous.querySelector(".avatarBgImg")!)).toBe(happy);
    expect(avatar(other)).toBe("/api/v1/personas/p-lyra/avatar");
    const replacement = fe.document.createElement("img");
    replacement.src = "/api/v1/personas/p-aria/avatar?v=2";
    previous.querySelector(".avatar img")!.replaceWith(replacement);
    fe.replayDecorators();
    const changes = new fe.window.MutationObserver(() => {});
    changes.observe(replacement, { attributes: true });
    for (let i = 0; i < 10; i++) fe.replayDecorators();
    expect(changes.takeRecords()).toHaveLength(0);
    changes.disconnect();
    expect(replacement.getAttribute("src")).toBe("/api/v1/personas/p-aria/avatar?v=2");
    expect(avatar(previous)).toBe(happy);
    await click("[data-ps-expr-avatar=off]");
    expect(avatar(newBubble)).toBe("/api/v1/personas/p-aria/avatar");
    expect(fe.floatWidgets.size).toBe(1);
    await click("[data-ps-expr-avatar=stamp]");
    expect(avatar(newBubble)).toBe(blush);
    expect(avatar(previous)).toBe("/api/v1/personas/p-aria/avatar?v=2");
    await click("[data-ps-studio-toggle-portrait=off]");
    expect(fe.floatWidgets.size).toBe(0);
    await click("[data-ps-studio-toggle-portrait=on]");
    expect([...fe.floatWidgets.values()][0].options).toMatchObject({
      width: 268, height: 314, initialPosition: { x: 170, y: 270 },
    });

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

  test("persona_editor_tab mounts sleek 3x2 icon grid surviving desktop replays, and Custom CSS + HTML Forum Signature isolates user messages & obeys kill-switch", async () => {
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

    // Mount Lumiverse's native PersonaEditor anchor -> compact 3x2 SVG icon grid mounts (no wide text!)
    const editorAnchor = fe.mountHostAnchor("persona_editor_tab", "persona-editor:p-aria:tab");
    const iconGrid = editorAnchor.querySelector(".ps-editor-icon-grid");
    expect(iconGrid).not.toBeNull();
    expect(iconGrid!.querySelectorAll("button svg").length).toBe(6);

    const openStyleBtn = editorAnchor.querySelector('[data-ps-editor-open-tab="style"]') as HTMLElement;
    expect(openStyleBtn).not.toBeNull();

    // Desktop click-survival regression: repeated MutationObserver decorator updates must NOT recreate buttons!
    for (let i = 0; i < 5; i += 1) {
      fe.replayDecorators();
    }
    expect(editorAnchor.querySelector('[data-ps-editor-open-tab="style"]')).toBe(openStyleBtn);

    fe.withGlobals(() => openStyleBtn.click());
    await stack.flush();

    // Configure Custom CSS & HTML Forum Signature for Aria inside the Style tab
    const drawerRoot = fe.drawerTabs.get("persona_studio")!.root;
    const enabledBox = drawerRoot.querySelector('[data-ps-style-enabled="on"]') as HTMLButtonElement;
    const cssArea = drawerRoot.querySelector('[data-ps-style-css="true"]') as HTMLTextAreaElement;
    const sigArea = drawerRoot.querySelector('[data-ps-style-sig="true"]') as HTMLTextAreaElement;
    const saveBtn = drawerRoot.querySelector('[data-ps-save-style="true"]') as HTMLElement;

    fe.withGlobals(() => enabledBox.click());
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

  test("native Add-on Library modal and Input Box Persona Add-Ons popover organize add-ons into collapsible folders without reparenting React nodes", async () => {
    const stack = createFullStackSpindleBench({
      manifest,
      repoDir: REPO_DIR,
      strictManifestPermissions: true,
      strictUserRouting: true,
      strictSanitization: true,
    });
    stack.backend.seedPersona(
      makePersona("p-arisu", "Arisu", {
        is_default: true,
        metadata: {
          addons: [
            { id: "a-sex-1", label: "SEX : Cis Male", content: "Male", enabled: false, sort_order: 0 },
            { id: "a-sex-2", label: "SEX : Behavior", content: "Behav", enabled: true, sort_order: 1 },
            { id: "a-per-1", label: "PERSONALITY : Default", content: "Pers", enabled: true, sort_order: 2 },
            { id: "a-abi-1", label: "ABILITIES: Lethwei Training", content: "Lethwei", enabled: false, sort_order: 3 },
          ],
          attached_global_addons: [],
        },
      }),
    );
    stack.backend.setActivePersona("p-arisu");
    stack.backend.setActiveChat("chat-1");
    await stack.loadBackend(BACKEND_BUNDLE);

    const fe = await stack.openSession({
      userId: "user-alice",
      frontendModulePath: FRONTEND_BUNDLE,
      activeChat: { chatId: "chat-1", characterId: "char-1" },
    });
    await stack.flush();

    // 1. Mount realistic Lumiverse PersonaAddonsModal (`Arisu — Add-Ons`)
    const doc = fe.document;
    const modalEl = doc.createElement("div");
    modalEl.className = "_modal_abc12_1";

    const headerEl = doc.createElement("div");
    headerEl.className = "_header_abc12_2";
    const titleSpan = doc.createElement("span");
    titleSpan.className = "_title_abc12_3";
    titleSpan.textContent = "Arisu — Add-Ons";
    headerEl.appendChild(titleSpan);

    const bodyEl = doc.createElement("div");
    bodyEl.className = "_body_abc12_4";

    const makeNativeModalCard = (id: string, label: string, enabled: boolean) => {
      const card = doc.createElement("div");
      card.className = enabled ? "_addonCard_abc12_5" : "_addonCard_abc12_5 _addonCardDisabled_abc12_6";
      const labelInput = doc.createElement("input");
      labelInput.className = "_addonLabelInput_abc12_7";
      labelInput.value = label;
      const outletInput = doc.createElement("input");
      outletInput.id = `persona-addon-outlet-${id}`;
      card.appendChild(labelInput);
      card.appendChild(outletInput);
      return card;
    };

    const cardSex1 = makeNativeModalCard("a-sex-1", "SEX : Cis Male", false);
    const cardSex2 = makeNativeModalCard("a-sex-2", "SEX : Behavior", true);
    const cardPer1 = makeNativeModalCard("a-per-1", "PERSONALITY : Default", true);
    const cardAbi1 = makeNativeModalCard("a-abi-1", "ABILITIES: Lethwei Training", false);
    bodyEl.appendChild(cardSex1);
    bodyEl.appendChild(cardSex2);
    bodyEl.appendChild(cardPer1);
    bodyEl.appendChild(cardAbi1);

    const footerEl = doc.createElement("div");
    footerEl.className = "_footer_abc12_8";
    modalEl.appendChild(headerEl);
    modalEl.appendChild(bodyEl);
    modalEl.appendChild(footerEl);
    doc.body.appendChild(modalEl);

    // Mount canonical `modal_header_actions` inside ModalShell
    fe.mountHostAnchor("modal_header_actions", "modal:shell:header-actions", modalEl);

    // Click Auto-Group wand right inside the native Add-Ons modal bar!
    const autoGroupBtn = modalEl.querySelector('[data-ps-modal-autogroup-btn="true"]') as HTMLElement;
    expect(autoGroupBtn).not.toBeNull();
    fe.withGlobals(() => autoGroupBtn.click());
    await stack.flush();

    // Verify collapsible folder accordion headers mounted inside native modal body
    const folderHeaders = modalEl.querySelectorAll("[data-ps-native-folder-header]");
    expect(folderHeaders.length).toBe(3); // SEX, PERSONALITY, ABILITIES

    // CRITICAL React-safety check: native `.addonCard` nodes MUST remain direct children of `.body`!
    expect(cardSex1.parentElement).toBe(bodyEl);
    expect(cardPer1.parentElement).toBe(bodyEl);
    expect(cardAbi1.parentElement).toBe(bodyEl);

    // Inline folder select attached to every native card
    expect(cardSex1.querySelector('[data-ps-card-folder-select="a-sex-1"]')).not.toBeNull();

    // Click SEX folder accordion header -> collapses ONLY SEX cards!
    const sexHeaderBtn = modalEl.querySelector('[data-ps-accordion-toggle]') as HTMLElement;
    fe.withGlobals(() => sexHeaderBtn.click());
    await stack.flush();
    expect(cardSex1.style.display).toBe("none");
    expect(cardSex2.style.display).toBe("none");
    expect(cardPer1.style.display).toBe("");

    // Expand SEX again so popover test starts expanded
    const sexHeaderBtnAgain = modalEl.querySelector('[data-ps-accordion-toggle]') as HTMLElement;
    fe.withGlobals(() => sexHeaderBtnAgain.click());
    await stack.flush();
    expect(cardSex1.style.display).toBe("");

    // 2. Now open realistic Input Box "Persona Add-Ons" popover inside `[data-component="InputArea"]`
    const inputArea = doc.querySelector('[data-component="InputArea"]')!;
    const popoverEl = doc.createElement("div");
    popoverEl.className = "_popover_xyz99_1";

    const popHeader = doc.createElement("div");
    popHeader.className = "_addonPopoverHeader_xyz99_2";
    const popTitle = doc.createElement("span");
    popTitle.textContent = "Persona Add-Ons";
    const popPlus = doc.createElement("button");
    popPlus.className = "_addonCreateToggle_xyz99_3";
    popHeader.appendChild(popTitle);
    popHeader.appendChild(popPlus);
    popoverEl.appendChild(popHeader);

    let toggledClickCount = 0;
    const makePopoverRow = (label: string, enabled: boolean) => {
      const btn = doc.createElement("button");
      btn.className = enabled ? "_popRowBtn_xyz99_4 _popRowBtnActive_xyz99_5" : "_popRowBtn_xyz99_4";
      const main = doc.createElement("span");
      main.className = "_personaMain_xyz99_6";
      const txt = doc.createElement("span");
      txt.textContent = label;
      main.appendChild(txt);
      const meta = doc.createElement("span");
      meta.className = "_popMeta_xyz99_7";
      meta.textContent = enabled ? "ON" : "OFF";
      btn.appendChild(main);
      btn.appendChild(meta);
      btn.addEventListener("click", () => {
        toggledClickCount += 1;
      });
      return btn;
    };

    const rowSex1 = makePopoverRow("SEX : Cis Male", false);
    const rowSex2 = makePopoverRow("SEX : Behavior", true);
    const rowPer1 = makePopoverRow("PERSONALITY : Default", true);
    const rowAbi1 = makePopoverRow("ABILITIES: Lethwei Training", false);
    popoverEl.appendChild(rowSex1);
    popoverEl.appendChild(rowSex2);
    popoverEl.appendChild(rowPer1);
    popoverEl.appendChild(rowAbi1);
    inputArea.appendChild(popoverEl);

    // Let MutationObserver tick
    await new Promise((r) => setTimeout(r, 15));

    // Popover should have 3 collapsible folder headers, and native buttons remain direct children of popoverEl!
    const popFolders = popoverEl.querySelectorAll("[data-ps-popover-folder]");
    expect(popFolders.length).toBe(3);
    expect(rowSex1.parentElement).toBe(popoverEl);
    expect(rowPer1.parentElement).toBe(popoverEl);

    // Bulk power toggle on SEX folder clicks ONLY the OFF button (`rowSex1`) to turn all SEX add-ons ON!
    const sexBulkBtn = popoverEl.querySelector("[data-ps-popover-bulk-toggle]") as HTMLElement;
    expect(sexBulkBtn).not.toBeNull();
    fe.withGlobals(() => sexBulkBtn.click());
    expect(toggledClickCount).toBe(1);

    // Collapse SEX folder inside input popover -> hides SEX native buttons!
    const sexPopToggle = popoverEl.querySelector("[data-ps-popover-folder-toggle]") as HTMLElement;
    fe.withGlobals(() => sexPopToggle.click());
    await stack.flush();
    expect(rowSex1.style.display).toBe("none");
    expect(rowSex2.style.display).toBe("none");
    expect(rowPer1.style.display).toBe("");

    const reports = await stack.shutdown();
    for (const report of reports.values()) {
      expect(report.clean).toBe(true);
    }
    expect(fe.sanitizationStrips).toEqual([]);
  });

  test("large uploads, partial failures, gallery double-click and expression long-press", async () => {
    const stack = createFullStackSpindleBench({ manifest, repoDir: REPO_DIR });
    stack.backend.seedPersona(makePersona("p-aria", "Aria"));
    stack.backend.setActivePersona("p-aria");
    stack.backend.setActiveChat("chat-1");
    await stack.loadBackend(BACKEND_BUNDLE);
    const fe = await stack.openSession({
      userId: "user-alice", frontendModulePath: FRONTEND_BUNDLE,
      activeChat: { chatId: "chat-1", characterId: "char-1" },
    });
    await stack.flush();
    const root = fe.drawerTabs.get("persona_studio")!.root;
    const click = async (selector: string) => {
      fe.withGlobals(() => root.querySelector<HTMLElement>(selector)!.click());
      await Promise.resolve();
      await stack.flush();
    };
    const file = (name: string, bytes = SAMPLE_PNG_BYTES) => ({ name, bytes, mimeType: "image/png", sizeBytes: bytes.length });
    const large = new Uint8Array(3 * 1024 * 1024 + 256);
    large.set(SAMPLE_PNG_BYTES);
    large[large.length - 1] = 255;
    const images = stack.backend.spindle.images;
    const upload = images.uploadFromDataUrl.bind(images);
    const received: string[] = [];
    images.uploadFromDataUrl = async (url, options?: string | {originalFilename?: string}) => {
      const name = typeof options === "string" ? options : options?.originalFilename;
      if (name === "bad.png") throw new Error("Unreadable PNG");
      if (name === "large.png") received.push(url);
      return upload(url, { originalFilename: name, userId: "user-alice" });
    };
    fe.setNextPickedFiles([file("large.png", large), file("bad.png"), file("small.png")]);
    await click("[data-ps-upload-gallery]");
    expect(received[0] === "data:image/png;base64," + Buffer.from(large).toString("base64")).toBe(true);
    expect(root.querySelectorAll("[data-ps-studio-gallery]")).toHaveLength(2);
    expect(root.querySelector(".ps-upload-status")!.textContent).toContain("Uploaded 2 of 3. Failed: bad.png");
    const acks = stack.backend.sentToFrontend.map(s => s.payload as BackendToFrontendMessage)
      .filter(msg => msg.type === "ps:upload:ack");
    expect(acks.length).toBeGreaterThan(6);

    const dblclick = (target: Element) => fe.withGlobals(() =>
      target.dispatchEvent(new fe.window.MouseEvent("dblclick", { bubbles: true })));
    const rename = async (name: string, key = "Enter") => {
      const input = root.querySelector<HTMLInputElement>("[data-ps-rename-input]")!;
      input.value = name;
      fe.withGlobals(() => input.dispatchEvent(new fe.window.KeyboardEvent("keydown", { key, bubbles: true })));
      await stack.flush();
    };
    dblclick(root.querySelector("[data-ps-studio-gallery] img")!);
    await rename("Spring festival");
    expect(root.querySelector(".ps-image-name")!.textContent).toBe("Spring festival");
    dblclick(root.querySelector(".ps-image-name")!);
    await rename("Discard me", "Escape");
    expect(root.querySelector(".ps-image-name")!.textContent).toBe("Spring festival");
    await click("[data-ps-tab=expressions]");
    fe.setNextPickedFiles([file("happy.png"), file("bad.png"), file("blush.png")]);
    await click("[data-ps-upload-exprs]");
    expect(root.querySelectorAll("[data-ps-studio-expr]")).toHaveLength(2);
    const portrait = [...fe.floatWidgets.values()][0]!.handle.root;
    const select = portrait.querySelector<HTMLSelectElement>("[data-ps-portrait-picker]")!;
    select.value = "blush";
    fe.withGlobals(() => select.dispatchEvent(new fe.window.Event("change")));
    await stack.flush();
    await click("[data-ps-studio-expr=blush] .ps-btn-primary");
    const name = root.querySelector("[data-ps-studio-expr=blush] .ps-image-name")!;
    const pointer = (type: string, x: number) => fe.withGlobals(() => {
      const event = new fe.window.MouseEvent(type, { bubbles: true, clientX: x });
      Object.defineProperty(event, "pointerType", { value: "touch" });
      name.dispatchEvent(event);
    });
    pointer("pointerdown", 0);
    pointer("pointermove", 25);
    await new Promise(resolve => setTimeout(resolve, 550));
    expect(root.querySelector("[data-ps-rename-input]")).toBeNull();
    pointer("pointerdown", 0);
    await new Promise(resolve => setTimeout(resolve, 550));
    await rename("Happy");
    expect(root.textContent).toContain("already in use");
    await rename("Soft Blush");
    expect(root.querySelector("[data-ps-studio-expr=soft_blush] .ps-image-name")!.textContent).toBe("Soft Blush");
    expect(portrait.querySelector("[data-ps-portrait-label=soft_blush]")).not.toBeNull();
    expect(portrait.querySelector("option:checked")!.textContent).toBe("Soft Blush");
    const response = stack.backend.sentToFrontend.at(-1)!.payload as BackendToFrontendMessage;
    if (response.type !== "ps:snapshot") throw new Error("Missing rename snapshot");
    expect(response.snapshot.store.chats["chat-1"].queuedNextExpressionByPersona["p-aria"]).toBe("soft_blush");
    expect(response.snapshot.store.chats["chat-1"].activeExpressionByPersona["p-aria"]).toBe("soft_blush");
    expect(stack.backend.listImagesSnapshot()).toHaveLength(4);
    fe.dispatchHostIntent("image-preview", {
      imageUrl: "/api/v1/personas/p-aria/avatar", source: "bubble-message-avatar",
    });
    const modal = [...fe.openModals.values()][0]!.root;
    fe.setNextPickedFiles([file("one.png"), file("two.png")]);
    fe.withGlobals(() => modal.querySelector<HTMLElement>("[data-ps-modal-upload-gallery]")!.click());
    await Promise.resolve();
    await stack.flush();
    expect(modal.querySelectorAll("[data-ps-gallery-item]")).toHaveLength(4);
    const image = modal.querySelector<HTMLImageElement>("[data-ps-gallery-item] img")!;
    fe.withGlobals(() => image.click());
    dblclick(image);
    await new Promise(resolve => setTimeout(resolve, 340));
    expect(modal.querySelector("[data-ps-lightbox-item]")).toBeNull();
    expect(modal.querySelector("[data-ps-rename-input]")).not.toBeNull();
    for (const report of (await stack.shutdown()).values()) expect(report.clean).toBe(true);
  });

  test("regex editor uses host fields, validates, saves and reopens a managed persona script", async () => {
    const stack = createFullStackSpindleBench({ manifest, repoDir: REPO_DIR });
    stack.backend.seedPersona(makePersona("p-aria", "Aria"));
    stack.backend.setActivePersona("p-aria");
    stack.backend.setActiveChat("chat-1");
    await stack.loadBackend(BACKEND_BUNDLE);
    const fe = await stack.openSession({
      userId: "user-alice", frontendModulePath: FRONTEND_BUNDLE,
      activeChat: { chatId: "chat-1", characterId: "char-1" },
    });
    await stack.flush();
    const root = fe.drawerTabs.get("persona_studio")!.root;
    const click = (selector: string) => fe.withGlobals(() => root.querySelector<HTMLElement>(selector)!.click());
    const input = (key: string) => root.querySelector<HTMLInputElement>(`[data-ps-rx="${key}"] :is(input,textarea)`)!;
    const type = (key: string, value: string) => {
      input(key).value = value;
      fe.withGlobals(() => input(key).dispatchEvent(new fe.window.Event("input", { bubbles: true })));
    };
    const toggle = (key: string) => fe.withGlobals(() => input(key).click());
    click("[data-ps-tab=regexes]");
    expect(root.querySelector(".ps-rx-editor")).toBeNull();
    click("[data-ps-new-regex]");
    expect(input("name").value).toBe("New Script");
    expect(root.querySelector("[data-ps-rx=folder] select")).not.toBeNull();
    expect(input("ai_output").checked).toBe(true);
    expect(input("g").checked && input("i").checked).toBe(true);
    type("name", "Highlight");
    type("find", "(");
    click("[data-ps-add-regex]");
    expect(root.querySelector("[role=alert]")!.textContent).toContain("Invalid");
    expect(stack.backend.listRegexScriptsSnapshot()).toHaveLength(0);
    type("find", "(hello)");
    type("replace", "Say $1!");
    input("replace").setSelectionRange(4, 6);
    click(".ps-rx-tag");
    expect(input("replace").value).toBe("Say <b>$1</b>!");
    toggle("g");
    toggle("i");
    toggle("u");
    toggle("v");
    expect(input("u").checked).toBe(false);
    toggle("v");
    toggle("memory");
    toggle("display");
    toggle("run-on-edit");
    type("min", "1");
    type("max", "8");
    click("[data-ps-tab=gallery]");
    click("[data-ps-tab=regexes]");
    expect(root.querySelector(".ps-rx-editor")).toBeNull();
    click("[data-ps-new-regex]");
    expect(input("replace").value).toBe("Say <b>$1</b>!");
    click("[data-ps-add-regex]");
    await stack.flush();
    const [original] = stack.backend.listRegexScriptsSnapshot();
    expect(original).toMatchObject({
      name: "Highlight", find_regex: "(hello)", replace_string: "Say <b>$1</b>!", flags: "",
      scope: "chat", scope_id: "chat-1", placement: ["ai_output", "memory"], target: ["response", "display"],
      min_depth: 1, max_depth: 8, run_on_edit: true, folder: "Persona: Aria",
    });
    expect(root.querySelector(".ps-rx-editor")).toBeNull();
    expect(root.querySelector("[data-ps-regex-rule]")!.textContent).toContain("Highlight");
    click("[data-ps-new-regex]");
    expect(input("name").value).toBe("New Script");
    type("name", "Unfinished script");
    click("[data-ps-tab=regexes]");
    click("[data-ps-edit-regex]");
    expect(input("replace").value).toBe("Say <b>$1</b>!");
    expect(input("memory").checked).toBe(true);
    type("name", "Edited");
    click("[data-ps-add-regex]");
    await stack.flush();
    expect(stack.backend.listRegexScriptsSnapshot()).toHaveLength(1);
    expect(stack.backend.listRegexScriptsSnapshot()[0]).toMatchObject({ id: original.id, name: "Edited" });
    click("[data-ps-new-regex]");
    expect(input("name").value).toBe("Unfinished script");
    click("[data-ps-cancel-regex]");
    expect(root.querySelector(".ps-rx-editor")).toBeNull();
    click("[data-ps-edit-regex]");
    toggle("enabled");
    click("[data-ps-add-regex]");
    await stack.flush();
    expect(stack.backend.listRegexScriptsSnapshot()).toHaveLength(0);
    for (const report of (await stack.shutdown()).values()) expect(report.clean).toBe(true);
  });

  test("style drafts survive mode switches, persona changes, refreshes and edits during save", async () => {
    const stack = createFullStackSpindleBench({ manifest, repoDir: REPO_DIR });
    stack.backend.seedPersona(makePersona("p-aria", "Aria"));
    stack.backend.seedPersona(makePersona("p-lyra", "Lyra"));
    stack.backend.setActivePersona("p-aria");
    await stack.loadBackend(BACKEND_BUNDLE);
    const fe = await stack.openSession({ userId: "user-alice", frontendModulePath: FRONTEND_BUNDLE });
    await stack.flush();
    const root = fe.drawerTabs.get("persona_studio")!.root;
    const control = (selector: string) => root.querySelector<HTMLInputElement>(selector)!;
    const click = (selector: string) => fe.withGlobals(() => control(selector).click());
    const selectPersona = (id: string) => {
      const picker = control("[data-ps-persona-selector]");
      picker.value = id;
      fe.withGlobals(() => picker.dispatchEvent(new fe.window.Event("change", { bubbles: true })));
    };
    const css = "[data-ps-style-css]";
    const sig = "[data-ps-style-sig]";
    const raw = "[data-ps-style-mode=custom_css]";
    const box = "[data-ps-style-mode=box_studio]";
    const save = "[data-ps-save-style]";
    const dirty = () => !control("[role=status]").hidden;

    click("[data-ps-tab=style]");
    const before = stack.backend.sentToFrontend.length;
    control(css).value = "  & { color: green; }  ";
    control(sig).value = "Aria's signature";
    control("[data-ps-sig-position]").value = "message_body_before";
    click("[data-ps-style-enabled=on]");
    click("[data-ps-style-important=off]");
    expect(dirty()).toBe(true);
    click(box);
    await stack.flush();
    expect(stack.backend.sentToFrontend.length).toBe(before);
    expect(root.textContent).not.toContain("Saved user-message");
    expect(control(sig).value).toBe("Aria's signature");
    selectPersona("p-lyra");
    expect(control(css).value).toBe("");
    expect(control(sig).value).toBe("");
    expect(dirty()).toBe(false);
    selectPersona("p-aria");
    click("[data-ps-killswitch-btn]");
    await stack.flush();
    expect(control(box).classList.contains("ps-active")).toBe(true);
    click(raw);
    expect(control(css).value).toBe("  & { color: green; }  ");
    expect(control("[data-ps-style-enabled=on]").getAttribute("aria-pressed")).toBe("true");
    expect(control("[data-ps-style-important=off]").getAttribute("aria-pressed")).toBe("true");
    expect(control("[data-ps-sig-position]").value).toBe("message_body_before");

    // Save from Box Studio with CSS hidden, then type before the backend replies.
    click(box);
    click(save);
    control(sig).value = "Newer edit";
    click("[data-ps-style-important=on]");
    await stack.flush();
    const response = stack.backend.sentToFrontend.at(-1)!.payload as BackendToFrontendMessage;
    if (response.type !== "ps:snapshot") throw new Error("Expected save snapshot");
    expect(response.snapshot.store.personas["p-aria"].messageStyle).toMatchObject({
      styleMode: "box_studio", css: "& { color: green; }", signatureHtml: "Aria's signature",
      enabled: true, forceImportant: false, signaturePosition: "message_body_before",
    });
    expect(control(sig).value).toBe("Newer edit");
    expect(control("[data-ps-style-important=on]").getAttribute("aria-pressed")).toBe("true");
    expect(dirty()).toBe(true);
    click(raw);
    expect(root.textContent).not.toContain("Saved user-message");
    expect(control(css).value).toBe("& { color: green; }");
    const storage = stack.backend.spindle.userStorage;
    const write = storage.setJson;
    try {
      storage.setJson = async () => { throw new Error("Storage unavailable"); };
      click(save);
      await stack.flush();
      expect(root.textContent).toContain("Storage unavailable");
      expect(control(sig).value).toBe("Newer edit");
      expect(dirty()).toBe(true);
    } finally {
      storage.setJson = write;
    }
    click(save);
    await stack.flush();
    expect(dirty()).toBe(false);
    expect(control(sig).value).toBe("Newer edit");
    expect(root.textContent).toContain("Saved user-message");
    click(box);
    expect(root.textContent).not.toContain("Saved user-message");
    for (const report of (await stack.shutdown()).values()) expect(report.clean).toBe(true);
  });

  test("Build Your Own Box (Box Studio) builds presets/colors/corners/icons/avatar, previews live, applies strictly to user chat bubbles, and exports to Custom CSS cleanly", async () => {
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
        { id: "msg-char-1", content: "Hello traveler.", isUser: false },
        { id: "msg-user-1", content: '"Watch this!"', isUser: true, personaId: "p-aria" },
      ],
    });
    await stack.flush();

    // Open Persona Studio -> Custom CSS & Signature tab -> Switch to Box Studio mode
    const drawerRoot = fe.drawerTabs.get("persona_studio")!.root;
    const styleTabBtn = drawerRoot.querySelector('[data-ps-tab="style"]') as HTMLElement;
    fe.withGlobals(() => styleTabBtn.click());
    await stack.flush();

    const boxModeBtn = drawerRoot.querySelector('[data-ps-style-mode="box_studio"]') as HTMLElement;
    expect(boxModeBtn).not.toBeNull();
    fe.withGlobals(() => boxModeBtn.click());
    await stack.flush();

    const openBoxBtn = drawerRoot.querySelector('[data-ps-open-box-studio="true"]') as HTMLElement;
    expect(openBoxBtn).not.toBeNull();
    fe.withGlobals(() => openBoxBtn.click());
    await stack.flush();

    // Modal rendered with live preview bubble
    expect(fe.openModals.size).toBe(1);
    const modal = [...fe.openModals.values()][0]!;
    const previewStage = modal.root.querySelector('[data-ps-box-preview="true"]') as HTMLElement;
    expect(previewStage).not.toBeNull();

    // Pick Sweet Candy preset
    const candyPreset = modal.root.querySelector('[data-ps-box-preset="kawaii_candy"]') as HTMLElement;
    expect(candyPreset).not.toBeNull();
    fe.withGlobals(() => candyPreset.click());
    await stack.flush();

    const readPreviewStyles = () =>
      Array.from(fe.document.head.querySelectorAll("style"))
        .map((s) => s.textContent ?? "")
        .find((s) => s.includes('data-message-id="ps-box-studio-preview"')) ?? "";
    expect(readPreviewStyles()).toContain("#ff9de2");
    expect(readPreviewStyles()).toContain("24px");

    // Customize Colors tab (Dialogue Color)
    fe.withGlobals(() => (modal.root.querySelector('[data-ps-box-tab="colors"]') as HTMLElement).click());
    const hideBackdrop = modal.root.querySelector<HTMLButtonElement>("[data-ps-box-hide-avatar-bg=on]")!;
    fe.withGlobals(() => hideBackdrop.click());
    expect(hideBackdrop.getAttribute("aria-pressed")).toBe("true");
    const dlgColorInput = modal.root.querySelector('[data-ps-box-dialogue-color="true"]') as HTMLInputElement;
    dlgColorInput.value = "#7fffd4";
    fe.withGlobals(() => dlgColorInput.dispatchEvent(new fe.window.Event("input", { bubbles: true })));
    fe.withGlobals(() => (modal.root.querySelector('[data-ps-box-dialogue-style="pill_tint"]') as HTMLElement).click());
    expect(readPreviewStyles()).toContain("#7fffd4");

    // Customize Shape & Frame tab (Custom corner ratios)
    fe.withGlobals(() => (modal.root.querySelector('[data-ps-box-tab="shape"]') as HTMLElement).click());
    fe.withGlobals(() => modal.root.querySelector<HTMLButtonElement>("[data-ps-box-corner-uniform=off]")!.click());
    expect(modal.root.querySelector("[data-ps-box-radius]")).toBeNull();
    fe.withGlobals(() => modal.root.querySelector<HTMLButtonElement>("[data-ps-box-corner-uniform=on]")!.click());
    expect(modal.root.querySelector("[data-ps-box-radius]")).not.toBeNull();
    fe.withGlobals(() => (modal.root.querySelector('[data-ps-box-corner-preset="speech_right"]') as HTMLElement).click());
    expect(readPreviewStyles()).toContain("20px 20px 4px 20px");

    // Customize Icons tab (Cherries + All Corners)
    fe.withGlobals(() => (modal.root.querySelector('[data-ps-box-tab="icons"]') as HTMLElement).click());
    fe.withGlobals(() => (modal.root.querySelector('[data-ps-box-icon="cherries"]') as HTMLElement).click());
    fe.withGlobals(() => (modal.root.querySelector('[data-ps-box-icon-placement="all_corners"]') as HTMLElement).click());
    expect(readPreviewStyles()).toContain("data:image/svg+xml,");

    // Customize Avatar tab (Top Center + Arch)
    fe.withGlobals(() => (modal.root.querySelector('[data-ps-box-tab="avatar"]') as HTMLElement).click());
    fe.withGlobals(() => (modal.root.querySelector('[data-ps-box-avatar-pos="top_center"]') as HTMLElement).click());
    fe.withGlobals(() => (modal.root.querySelector('[data-ps-box-avatar-shape="arch"]') as HTMLElement).click());
    expect(readPreviewStyles()).toContain("flex-direction: column");
    expect(readPreviewStyles()).toContain("999px 999px 8px 8px");

    // Save & Apply Box -> persists in backend and applies to user chat bubbles only!
    fe.withGlobals(() => (modal.root.querySelector('[data-ps-box-save="true"]') as HTMLElement).click());
    await stack.flush();

    expect(fe.openModals.size).toBe(0);
    expect(readPreviewStyles()).toBe("");

    const chatStyles = Array.from(fe.document.head.querySelectorAll("style")).map((s) => s.textContent ?? "");
    const activeBoxCss =
      chatStyles.find(
        (s) =>
          s.includes('[data-message-id][data-part="user"][data-persona-studio-persona="p-aria"]'),
      ) ?? "";
    expect(activeBoxCss).toContain("#7fffd4");
    expect(activeBoxCss).toContain("20px 20px 4px 20px");
    expect(activeBoxCss).toContain("data:image/svg+xml,");
    expect(activeBoxCss).not.toContain('data-part="char"');

    // Re-open Box Studio, switch to Gothic Velvet, and click "Copy to Custom CSS"
    fe.withGlobals(() => (drawerRoot.querySelector('[data-ps-open-box-studio="true"]') as HTMLElement).click());
    await stack.flush();
    const modal2 = [...fe.openModals.values()][0]!;
    fe.withGlobals(() => (modal2.root.querySelector('[data-ps-box-preset="gothic_velvet"]') as HTMLElement).click());
    fe.withGlobals(() => (modal2.root.querySelector('[data-ps-box-to-css="true"]') as HTMLElement).click());
    await stack.flush();

    const rawCssArea = drawerRoot.querySelector('[data-ps-style-css="true"]') as HTMLTextAreaElement;
    expect(rawCssArea).not.toBeNull();
    expect(rawCssArea.value).toContain("#fda4af");
    expect(rawCssArea.value).toContain("data:image/svg+xml,");

    const reports = await stack.shutdown();
    for (const report of reports.values()) {
      expect(report.clean).toBe(true);
      expect(report.leakedIntervals).toBe(0);
      expect(report.leakedWindowListeners).toEqual([]);
      expect(report.leakedDocumentListeners).toEqual([]);
    }
    expect(fe.warnings).toEqual([]);
    expect(fe.sanitizationStrips).toEqual([]);
  });
});

