import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import type { PersonaDTO, SpindleManifest } from "lumiverse-spindle-types";
import { createSpindleBackendBench } from "../bench/backend/mock-spindle-host";
import { receiveImagePart } from "../src/backend/image-transfer";
import {
  COUNCIL_EXPRESSION_TOOL_NAME,
  type BackendToFrontendMessage,
  type PersonaStudioSnapshot,
} from "../src/shared/types";

const REPO_DIR = resolve(import.meta.dir, "..");
const BACKEND_BUNDLE = resolve(REPO_DIR, "dist/backend.js");
const manifest = (await Bun.file(resolve(REPO_DIR, "spindle.json")).json()) as SpindleManifest;

const SAMPLE_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function makePersona(id: string, name: string, overrides?: Partial<PersonaDTO>): PersonaDTO {
  const now = Math.floor(Date.now() / 1000);
  return {
    id,
    name,
    title: `${name} Title`,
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

function getLatestSnapshot(
  sent: Array<{ payload: unknown; userId?: string }>,
  userId?: string,
): PersonaStudioSnapshot {
  for (let i = sent.length - 1; i >= 0; i -= 1) {
    const rec = sent[i];
    if (userId && rec.userId !== userId) continue;
    const msg = rec.payload as BackendToFrontendMessage;
    if (msg?.type === "ps:snapshot") {
      return msg.snapshot;
    }
  }
  throw new Error(`No ps:snapshot found for user ${userId ?? "any"}`);
}

describe("Persona Studio Backend — all 6 features, permissions & multi-user isolation", () => {
  test("split uploads reject missing or mixed parts across sessions and users", () => {
    const first = {
      type: "ps:upload:part", destination: "gallery", personaId: "aria", transferId: "t1",
      filename: "face.png", data: "data:image/png;base64,", index: 0, last: false,
    } as const;
    const last = { ...first, data: "AQ==", index: 1, last: true };
    expect(receiveImagePart("alice", "one", first)).toBeNull();
    expect(() => receiveImagePart("bob", "one", last)).toThrow();
    expect(() => receiveImagePart("alice", "two", last)).toThrow();
    expect(() => receiveImagePart("alice", "one", { ...last, index: 2 })).toThrow();
    expect(() => receiveImagePart("alice", "one", { ...last, personaId: "lyra" })).toThrow();
    expect(receiveImagePart("alice", "one", last)).toBe(first.data + last.data);
    expect(() => receiveImagePart("alice", "one", last)).toThrow();
  });

  test("Features 1 & 2: Persona Image Gallery + Direct Alternate Avatars + Promote workflows", async () => {
    const bench = createSpindleBackendBench({
      manifest,
      repoDir: REPO_DIR,
      strictManifestPermissions: true,
      strictUserRouting: true,
    });
    bench.seedPersona(makePersona("p-aria", "Aria"));
    bench.setActivePersona("p-aria");
    bench.setActiveChat("chat-1");
    await bench.loadBackendModule(BACKEND_BUNDLE);

    await bench.deliverFrontendMessage({ type: "ps:init", activeChatId: "chat-1" }, "user-alice", "sess-1");

    // Upload 2 images to Aria's dedicated gallery
    await bench.deliverFrontendMessage(
      {
        type: "ps:gallery:upload",
        personaId: "p-aria",
        items: [
          { dataUrl: SAMPLE_PNG_DATA_URL, filename: "knight_armor.png", caption: "Battle dress", tags: ["armor"] },
          { dataUrl: SAMPLE_PNG_DATA_URL, filename: "casual_cafe.png", title: "Cafe Outfit" },
        ],
      },
      "user-alice",
      "sess-1",
    );

    let snap = getLatestSnapshot(bench.sentToFrontend, "user-alice");
    const gallery = snap.store.personas["p-aria"].gallery;
    expect(gallery.length).toBe(2);
    const cafeItem = gallery.find((g) => g.title === "Cafe Outfit")!;
    expect(cafeItem).toBeDefined();

    // Update gallery metadata (favorite + caption)
    await bench.deliverFrontendMessage(
      {
        type: "ps:gallery:update_item",
        personaId: "p-aria",
        itemId: cafeItem.id,
        patch: { favorite: true, caption: "Latte time" },
      },
      "user-alice",
      "sess-1",
    );
    snap = getLatestSnapshot(bench.sentToFrontend, "user-alice");
    expect(snap.store.personas["p-aria"].gallery.find((g) => g.id === cafeItem.id)?.favorite).toBe(true);

    // Promote gallery image directly to alternate avatar AND activate in chat-1
    await bench.deliverFrontendMessage(
      {
        type: "ps:gallery:promote_to_avatar",
        personaId: "p-aria",
        itemId: cafeItem.id,
        label: "Cafe Look",
        activateInChatId: "chat-1",
        setAsPersonaDefault: true,
      },
      "user-alice",
      "sess-1",
    );
    snap = getLatestSnapshot(bench.sentToFrontend, "user-alice");
    const altAvatars = snap.store.personas["p-aria"].altAvatars;
    expect(altAvatars.length).toBe(1);
    expect(altAvatars[0].label).toBe("Cafe Look");
    expect(snap.store.personas["p-aria"].defaultAltAvatarId).toBe(altAvatars[0].id);
    expect(snap.store.chats["chat-1"].activeAltAvatarByPersona["p-aria"]).toBe(altAvatars[0].id);
    expect(await bench.resolveMacro("persona_avatar_label")).toBe("Cafe Look");

    // Switch chat-1 explicitly back to Base Avatar (null) without losing persona default
    await bench.deliverFrontendMessage(
      {
        type: "ps:avatar:set_chat_active",
        chatId: "chat-1",
        personaId: "p-aria",
        avatarId: null,
      },
      "user-alice",
      "sess-1",
    );
    snap = getLatestSnapshot(bench.sentToFrontend, "user-alice");
    expect(snap.store.chats["chat-1"].activeAltAvatarByPersona["p-aria"]).toBeNull();
    expect(snap.store.personas["p-aria"].defaultAltAvatarId).toBe(altAvatars[0].id);
    expect(await bench.resolveMacro("persona_avatar_label")).toBe("");

    // Clearing an override leaves pins in other chats untouched.
    for (const [chatId, avatarId] of [["chat-2", null], ["chat-1", "inherit"]] as const) {
      await bench.deliverFrontendMessage(
        { type: "ps:avatar:set_chat_active", chatId, personaId: "p-aria", avatarId },
        "user-alice", "sess-1",
      );
    }
    snap = getLatestSnapshot(bench.sentToFrontend, "user-alice");
    expect(Object.hasOwn(snap.store.chats["chat-1"].activeAltAvatarByPersona, "p-aria")).toBe(false);
    expect(snap.store.chats["chat-2"].activeAltAvatarByPersona["p-aria"]).toBeNull();
    expect(await bench.resolveMacro("persona_avatar_label")).toBe("Cafe Look");

    // Promote gallery item to expression
    await bench.deliverFrontendMessage(
      {
        type: "ps:gallery:promote_to_expression",
        personaId: "p-aria",
        itemId: cafeItem.id,
        label: "Cozy Smile",
      },
      "user-alice",
      "sess-1",
    );
    snap = getLatestSnapshot(bench.sentToFrontend, "user-alice");
    expect(snap.store.personas["p-aria"].expressions.map((e) => e.label)).toContain("cozy_smile");

    // Delete gallery item with deleteImageAsset: true
    const countBefore = bench.listImagesSnapshot().length;
    await bench.deliverFrontendMessage(
      {
        type: "ps:gallery:delete_item",
        personaId: "p-aria",
        itemId: cafeItem.id,
        deleteImageAsset: true,
      },
      "user-alice",
      "sess-1",
    );
    expect(bench.listImagesSnapshot().length).toBe(countBefore - 1);

    await bench.shutdown();
  });

  test("Feature 3: Expressions batch upload, manual next-msg stamping, Sidecar auto-detect, and Council tool", async () => {
    let quietCallCount = 0;
    const bench = createSpindleBackendBench({
      manifest,
      repoDir: REPO_DIR,
      strictManifestPermissions: true,
      strictUserRouting: true,
      mocks: {
        generateQuiet: async () => {
          quietCallCount += 1;
          return { content: "<think>User is flustered</think>\nblush" };
        },
      },
    });
    bench.seedPersona(makePersona("p-aria", "Aria"));
    bench.setActivePersona("p-aria");
    bench.seedConnection({
      id: "conn-fast",
      name: "Sidecar Mini",
      provider: "openai",
      model: "gpt-4o-mini",
      is_default: true,
    } as never);
    bench.seedChat(
      { id: "chat-1", character_id: "char-1", title: "Tavern" } as never,
      [{ id: "msg-0", is_user: false, content: "You look radiant tonight!" } as never],
    );
    bench.setActiveChat("chat-1");
    await bench.loadBackendModule(BACKEND_BUNDLE);

    await bench.deliverFrontendMessage({ type: "ps:init", activeChatId: "chat-1" }, "user-alice", "sess-1");

    // Batch upload sprites (inferring labels + deduplicating)
    await bench.deliverFrontendMessage(
      {
        type: "ps:expr:upload_batch",
        personaId: "p-aria",
        items: [
          { dataUrl: SAMPLE_PNG_DATA_URL, filename: "01_Happy.png" },
          { dataUrl: SAMPLE_PNG_DATA_URL, filename: "02_Blush.webp" },
          { dataUrl: SAMPLE_PNG_DATA_URL, filename: "happy.png" },
        ],
      },
      "user-alice",
      "sess-1",
    );
    let snap = getLatestSnapshot(bench.sentToFrontend, "user-alice");
    expect(snap.store.personas["p-aria"].expressions.map((e) => e.label)).toEqual([
      "happy",
      "blush",
      "happy_2",
    ]);

    // Enable Sidecar mode
    await bench.deliverFrontendMessage(
      {
        type: "ps:expr:update_config",
        personaId: "p-aria",
        patch: { mode: "sidecar", sidecarConnectionId: "conn-fast" },
      },
      "user-alice",
      "sess-1",
    );

    // Queue a manual expression for the very next user message — must win over Sidecar!
    await bench.deliverFrontendMessage(
      { type: "ps:expr:queue_next", chatId: "chat-1", personaId: "p-aria", label: "happy" },
      "user-alice",
      "sess-1",
    );

    const processed = await bench.runMessageContentProcessors({
      chatId: "chat-1",
      content: "Thanks so much!",
      isUser: true,
      origin: "create",
      userId: "user-alice",
    });
    const stamped = processed.extra?.persona_studio as { personaId?: string; expressionLabel?: string };
    expect(stamped?.personaId).toBe("p-aria");
    expect(stamped?.expressionLabel).toBe("happy");

    // Fire MESSAGE_SENT for that manually-queued message -> should NOT trigger sidecar
    bench.emitEvent(
      "MESSAGE_SENT",
      { chatId: "chat-1", message: { id: "msg-user-1", is_user: true, content: "Thanks so much!", extra: processed.extra } },
      "user-alice",
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(quietCallCount).toBe(0);
    snap = getLatestSnapshot(bench.sentToFrontend, "user-alice");
    expect(snap.store.chats["chat-1"].queuedNextExpressionByPersona["p-aria"]).toBeUndefined();
    expect(snap.store.chats["chat-1"].messageVisuals["msg-user-1"]?.expressionLabel).toBe("happy");

    // Now send another user message with NO manual queue -> Sidecar auto-detect runs and picks "blush"!
    const processed2 = await bench.runMessageContentProcessors({
      chatId: "chat-1",
      content: "W-wait, don't say that out loud!",
      isUser: true,
      origin: "create",
      userId: "user-alice",
    });
    bench.emitEvent(
      "MESSAGE_SENT",
      {
        chatId: "chat-1",
        message: { id: "msg-user-2", is_user: true, content: "W-wait, don't say that out loud!", extra: processed2.extra },
      },
      "user-alice",
    );
    await new Promise((r) => setTimeout(r, 30));
    expect(quietCallCount).toBe(1);
    snap = getLatestSnapshot(bench.sentToFrontend, "user-alice");
    expect(snap.store.chats["chat-1"].activeExpressionByPersona["p-aria"]).toBe("blush");
    expect(snap.store.chats["chat-1"].messageVisuals["msg-user-2"]?.expressionLabel).toBe("blush");
    expect(await bench.resolveMacro("persona_expression")).toBe("blush");

    const sprite = snap.store.personas["p-aria"].expressions.find(e => e.label === "blush")!;
    await bench.deliverFrontendMessage({
      type: "ps:expr:update_config", personaId: "p-aria", patch: { fallbackLabel: "blush" },
    }, "user-alice", "sess-1");
    const rename = { type: "ps:expr:rename", personaId: "p-aria", expressionId: sprite.id };
    await bench.deliverFrontendMessage({ ...rename, label: "HAPPY" }, "user-alice", "sess-1");
    expect(bench.sentToFrontend.at(-1)?.payload).toMatchObject({ type: "ps:error" });
    await bench.deliverFrontendMessage({ ...rename, label: "Very Shy" }, "user-alice", "sess-1");
    snap = getLatestSnapshot(bench.sentToFrontend, "user-alice");
    expect(snap.store.personas["p-aria"].expressionConfig.fallbackLabel).toBe("very_shy");
    expect(snap.store.chats["chat-1"].messageVisuals["msg-user-2"]).toMatchObject({
      expressionImageId: sprite.imageId, expressionLabel: "very_shy",
    });
    expect(await bench.resolveMacro("persona_expression")).toBe("very_shy");

    // Council tool invocation (with spoofed args.userId which must be ignored!)
    expect(bench.registeredTools.has(COUNCIL_EXPRESSION_TOOL_NAME)).toBe(true);
    expect(bench.registeredTools.get(COUNCIL_EXPRESSION_TOOL_NAME)?.council_eligible).toBe(true);
    const toolOut = await bench.invokeTool(
      COUNCIL_EXPRESSION_TOOL_NAME,
      { label: "happy_2", reason: "Overjoyed", userId: "spoofed-attacker" },
      { userId: "user-alice" },
    );
    const parsed = JSON.parse(toolOut) as { ok: boolean; expression: string };
    expect(parsed.ok).toBe(true);
    expect(parsed.expression).toBe("happy_2");
    expect(await bench.resolveMacro("persona_expression")).toBe("happy_2");

    // Model list helper
    await bench.deliverFrontendMessage(
      { type: "ps:expr:list_models", connectionId: "conn-fast" },
      "user-alice",
      "sess-1",
    );
    const modelsMsg = bench.sentToFrontend.find(
      (r) => (r.payload as BackendToFrontendMessage).type === "ps:models",
    );
    expect(modelsMsg?.frontendSessionId).toBe("sess-1");

    await bench.shutdown();
  });

  test("Feature 4: Add-on Folders organize local & attached global add-ons and bulk toggle cleanly", async () => {
    const bench = createSpindleBackendBench({
      manifest,
      repoDir: REPO_DIR,
      strictManifestPermissions: true,
      strictUserRouting: true,
    });
    bench.seedGlobalAddon({
      id: "g-armor",
      label: "Plate Armor",
      content: "Wears enchanted plate armor.",
      sort_order: 0,
      metadata: {},
      created_at: 1,
      updated_at: 1,
    });
    bench.seedPersona(
      makePersona("p-aria", "Aria", {
        metadata: {
          addons: [
            { id: "a-cloak", label: "Travel Cloak", content: "Cloak", enabled: true, sort_order: 0 },
            { id: "a-pet", label: "Owl Familiar", content: "Owl", enabled: true, sort_order: 1 },
          ],
          attached_global_addons: [{ id: "g-armor", enabled: true }],
        },
      }),
    );
    bench.setActivePersona("p-aria");
    await bench.loadBackendModule(BACKEND_BUNDLE);

    await bench.deliverFrontendMessage({ type: "ps:folders:create", personaId: "p-aria", name: "Gear", color: "#ffaa00" }, "user-alice", "sess-1");
    let snap = getLatestSnapshot(bench.sentToFrontend, "user-alice");
    const folderId = snap.store.personas["p-aria"].addonFolders[0].id;

    // Assign local cloak + global armor to "Gear" folder (leave Owl Familiar uncategorized)
    await bench.deliverFrontendMessage(
      { type: "ps:folders:assign", personaId: "p-aria", addonKind: "local", addonId: "a-cloak", folderId },
      "user-alice",
      "sess-1",
    );
    await bench.deliverFrontendMessage(
      { type: "ps:folders:assign", personaId: "p-aria", addonKind: "global", addonId: "g-armor", folderId },
      "user-alice",
      "sess-1",
    );

    // Bulk disable "Gear" folder
    await bench.deliverFrontendMessage(
      { type: "ps:folders:bulk_toggle", personaId: "p-aria", folderId, enabled: false },
      "user-alice",
      "sess-1",
    );

    snap = getLatestSnapshot(bench.sentToFrontend, "user-alice");
    const aria = snap.personas.find((p) => p.id === "p-aria")!;
    expect(aria.localAddons.find((a) => a.id === "a-cloak")?.enabled).toBe(false);
    expect(aria.localAddons.find((a) => a.id === "a-pet")?.enabled).toBe(true);
    expect(aria.attachedGlobalAddons.find((g) => g.id === "g-armor")?.enabled).toBe(false);

    // Delete folder -> assignments cleaned up
    await bench.deliverFrontendMessage(
      { type: "ps:folders:delete", personaId: "p-aria", folderId },
      "user-alice",
      "sess-1",
    );
    snap = getLatestSnapshot(bench.sentToFrontend, "user-alice");
    expect(snap.store.personas["p-aria"].addonFolders.length).toBe(0);
    expect(Object.keys(snap.store.personas["p-aria"].addonFolderAssignments).length).toBe(0);

    // Auto-group add-ons by "Prefix : Name" pattern (e.g. SEX : ..., PERSONALITY : ..., ABILITIES: ...)
    bench.seedPersona(
      makePersona("p-arisu", "Arisu", {
        is_default: false,
        metadata: {
          addons: [
            { id: "ad-1", label: "SEX : Cis Male", content: "...", enabled: false, sort_order: 0 },
            { id: "ad-2", label: "SEX : Behavior", content: "...", enabled: true, sort_order: 1 },
            { id: "ad-3", label: "PERSONALITY : Default", content: "...", enabled: true, sort_order: 2 },
            { id: "ad-4", label: "ABILITIES: Lethwei Training", content: "...", enabled: false, sort_order: 3 },
          ],
          attached_global_addons: [],
        },
      }),
    );
    await bench.deliverFrontendMessage(
      { type: "ps:folders:auto_group", personaId: "p-arisu" },
      "user-alice",
      "sess-1",
    );
    snap = getLatestSnapshot(bench.sentToFrontend, "user-alice");
    const arisuFolders = snap.store.personas["p-arisu"].addonFolders;
    expect(arisuFolders.map((f) => f.name)).toEqual(["SEX", "PERSONALITY", "ABILITIES"]);
    const sexFolderId = arisuFolders.find((f) => f.name === "SEX")!.id;
    expect(snap.store.personas["p-arisu"].addonFolderAssignments["local:ad-1"]).toBe(sexFolderId);
    expect(snap.store.personas["p-arisu"].addonFolderAssignments["local:ad-2"]).toBe(sexFolderId);

    await bench.shutdown();
  });

  test("Feature 5: Dedicated Persona Regexes sync extension-owned chat scripts and NEVER mutate user-owned scripts", async () => {
    const bench = createSpindleBackendBench({
      manifest,
      repoDir: REPO_DIR,
      strictManifestPermissions: true,
      strictUserRouting: true,
    });
    bench.seedPersona(makePersona("p-aria", "Aria"));
    bench.seedPersona(makePersona("p-kai", "Kai", { is_default: false }));
    bench.setActivePersona("p-aria");
    bench.setActiveChat("chat-1");

    // Seed a USER-owned regex script (owner_extension_identifier: null -> can_mutate: false!)
    bench.seedRegexScript({
      id: "user-rx-1",
      name: "User Global Accent",
      script_id: "user-rx-1",
      find_regex: "\\bhello\\b",
      replace_string: "ahoy",
      flags: "gi",
      placement: ["user_input"],
      scope: "chat",
      scope_id: "chat-1",
      target: "display",
      min_depth: null,
      max_depth: null,
      trim_strings: [],
      run_on_edit: false,
      substitute_macros: "none",
      disabled: false,
      sort_order: 0,
      description: "User owned",
      folder: "Mine",
      metadata: {},
      created_at: 1,
      updated_at: 1,
      owner_extension_identifier: null,
    });

    await bench.loadBackendModule(BACKEND_BUNDLE);
    await bench.deliverFrontendMessage({ type: "ps:init", activeChatId: "chat-1" }, "user-alice", "sess-1");

    // Add a custom persona regex on Aria
    await bench.deliverFrontendMessage(
      {
        type: "ps:regex:upsert",
        personaId: "p-aria",
        activeChatId: "chat-1",
        rule: { name: "Elvish Flourish", findRegex: "\\bmagic\\b", replaceString: "✨magic✨", flags: "gi" },
      },
      "user-alice",
      "sess-1",
    );

    // Import a copy of the user-owned library script into Aria (must NOT mutate user-rx-1!)
    await bench.deliverFrontendMessage(
      {
        type: "ps:regex:import_library",
        personaId: "p-aria",
        sourceScriptId: "user-rx-1",
        activeChatId: "chat-1",
      },
      "user-alice",
      "sess-1",
    );

    let allScripts = bench.listRegexScriptsSnapshot();
    const managedForAria = allScripts.filter((s) => s.metadata?.persona_studio_managed === true);
    expect(managedForAria.length).toBe(2);
    expect(managedForAria.every((s) => s.scope === "chat" && s.scope_id === "chat-1" && s.can_mutate)).toBe(true);
    expect(managedForAria.every((s) => s.folder === "Persona: Aria")).toBe(true);
    // Original user script untouched!
    expect(allScripts.find((s) => s.id === "user-rx-1")?.name).toBe("User Global Accent");

    // Add a rule on Kai, then switch active persona to Kai -> Aria's synced chat scripts deleted, Kai's created!
    await bench.deliverFrontendMessage(
      {
        type: "ps:regex:upsert",
        personaId: "p-kai",
        activeChatId: "chat-1",
        rule: { name: "Cyber Slang", findRegex: "\\bcool\\b", replaceString: "nova", flags: "gi" },
      },
      "user-alice",
      "sess-1",
    );

    bench.setActivePersona("p-kai");
    bench.emitEvent("PERSONA_CHANGED", { id: "p-kai" }, "user-alice");
    await new Promise((r) => setTimeout(r, 25));

    allScripts = bench.listRegexScriptsSnapshot();
    const managedAfterSwitch = allScripts.filter((s) => s.metadata?.persona_studio_managed === true);
    expect(managedAfterSwitch.length).toBe(1);
    expect(managedAfterSwitch[0].name).toBe("Cyber Slang");
    expect(managedAfterSwitch[0].folder).toBe("Persona: Kai");
    // Original user script STILL untouched!
    expect(allScripts.find((s) => s.id === "user-rx-1")).toBeDefined();

    await bench.shutdown();
  });

  test("Feature 6 + 0-perm graceful degradation + live grant/revoke + multi-user isolation", async () => {
    const bench = createSpindleBackendBench({
      manifest,
      repoDir: REPO_DIR,
      initialGrantMode: "none",
      strictManifestPermissions: true,
      strictUserRouting: true,
    });
    await bench.loadBackendModule(BACKEND_BUNDLE);

    // Cold start with 0 permissions: tools must NOT be registered, init must succeed!
    expect(bench.registeredTools.size).toBe(0);
    await bench.deliverFrontendMessage({ type: "ps:init", activeChatId: "chat-1" }, "user-alice", "sess-a");
    let snapA = getLatestSnapshot(bench.sentToFrontend, "user-alice");
    expect(snapA.grantedPermissions).toEqual([]);

    // Trying to upload without "images" returns ps:error gracefully instead of crashing
    await bench.deliverFrontendMessage(
      {
        type: "ps:gallery:upload",
        personaId: "p-aria",
        items: [{ dataUrl: SAMPLE_PNG_DATA_URL, filename: "x.png" }],
      },
      "user-alice",
      "sess-a",
    );
    const errMsg = bench.sentToFrontend.find(
      (r) => r.userId === "user-alice" && (r.payload as BackendToFrontendMessage).type === "ps:error",
    );
    expect(errMsg).toBeDefined();

    // Live permission grant -> Council tool registers automatically!
    bench.grantPermission("tools");
    expect(bench.registeredTools.has(COUNCIL_EXPRESSION_TOOL_NAME)).toBe(true);
    bench.revokePermission("tools");
    expect(bench.registeredTools.has(COUNCIL_EXPRESSION_TOOL_NAME)).toBe(false);

    // Custom CSS style & kill-switch (uses free userStorage — works even with 0 permissions!)
    await bench.deliverFrontendMessage(
      {
        type: "ps:style:update",
        personaId: "p-aria",
        patch: {
          enabled: true,
          css: "@import 'evil.css'; & { border: 1px solid violet; }",
          signatureHtml: "<em>— {{persona_name}}</em>",
        },
      },
      "user-alice",
      "sess-a",
    );
    snapA = getLatestSnapshot(bench.sentToFrontend, "user-alice");
    expect(snapA.store.personas["p-aria"].messageStyle.css).not.toContain("@import");
    expect(snapA.store.personas["p-aria"].messageStyle.enabled).toBe(true);

    // Multi-user isolation: Bob must NOT see Alice's style or receive Alice's messages
    await bench.deliverFrontendMessage({ type: "ps:init", activeChatId: "chat-2" }, "user-bob", "sess-b");
    const snapB = getLatestSnapshot(bench.sentToFrontend, "user-bob");
    expect(snapB.store.personas["p-aria"]).toBeUndefined();
    expect(bench.sentToFrontend.every((r) => !r.broadcast)).toBe(true);

    await bench.shutdown();
  });
});
