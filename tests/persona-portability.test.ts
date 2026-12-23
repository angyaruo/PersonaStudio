import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { SpindleManifest } from "lumiverse-spindle-types";
import { createFullStackSpindleBench } from "../bench/fullstack/bridge-harness";
import {
  base64ToUint8Array,
  buildCharacterDescriptionFromPersona,
  buildPersonaFromCharacterCard,
  parseImportedPersonaFile,
  uint8ArrayToBase64,
} from "../src/shared/persona-portability";
import type { PersonaStudioSnapshot } from "../src/shared/types";

const REPO_DIR = resolve(import.meta.dir, "..");
const manifest = JSON.parse(readFileSync(resolve(REPO_DIR, "spindle.json"), "utf8")) as SpindleManifest;
const BACKEND_BUNDLE = resolve(REPO_DIR, "dist/backend.js");
const FRONTEND_BUNDLE = resolve(REPO_DIR, "dist/frontend.js");

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
]);

describe("Persona Portability & Character Card Conversion", () => {
  test("pure-TS base64 helpers round-trip arbitrary bytes cleanly", () => {
    const b64 = uint8ArrayToBase64(PNG_BYTES);
    const decoded = base64ToUint8Array(b64);
    expect(Array.from(decoded)).toEqual(Array.from(PNG_BYTES));
  });

  test("persona -> character card description formats title, pronouns, description, and add-ons", () => {
    const desc = buildCharacterDescriptionFromPersona(
      {
        name: "Arisu",
        title: "Starlight Mage",
        description: "A cheerful apprentice who loves tea.",
        subjective_pronoun: "she",
        objective_pronoun: "her",
        possessive_pronoun: "her",
        possessive_pronoun_standalone: "hers",
        reflexive_pronoun: "herself",
        folder: "Fantasy",
        is_narrator: false,
        metadataExtras: {},
      },
      [
        { id: "a1", label: "Outfit : Cloak", content: "Velvet cloak with gold trim.", enabled: true, sort_order: 0, outlet_name: "gear" },
        { id: "a2", label: "Secret", content: "Hides a compass.", enabled: false, sort_order: 2 },
      ],
      [
        { originalId: "g1", label: "Shared Lore", content: "Born under twin moons.", enabled: true, sort_order: 1, metadata: {} },
      ],
      "all",
    );
    expect(desc).toContain("Title: Starlight Mage");
    expect(desc).toContain("Pronouns: she/her/her/hers/herself");
    expect(desc).toContain("A cheerful apprentice who loves tea.");
    expect(desc).toContain("### Outfit : Cloak (outlet: gear)");
    expect(desc).toContain("### Shared Lore (global)");
    expect(desc).toContain("### Secret (disabled)");

    const enabledOnly = buildCharacterDescriptionFromPersona(
      {
        name: "Arisu",
        title: "",
        description: "Base bio",
        subjective_pronoun: "",
        objective_pronoun: "",
        possessive_pronoun: "",
        possessive_pronoun_standalone: "",
        reflexive_pronoun: "",
        folder: "",
        is_narrator: false,
        metadataExtras: {},
      },
      [
        { id: "a1", label: "Active", content: "Shown", enabled: true, sort_order: 0 },
        { id: "a2", label: "Off", content: "Hidden", enabled: false, sort_order: 1 },
      ],
      [],
      "enabled",
    );
    expect(enabledOnly).toContain("Shown");
    expect(enabledOnly).not.toContain("Hidden");
  });

  test("character card -> persona merges extra fields into Description or splits into local add-ons", () => {
    const parsed = parseImportedPersonaFile(JSON.stringify({
      spec: "chara_card_v2",
      spec_version: "2.0",
      data: {
        name: "Kaelen",
        description: "Wandering knight.",
        personality: "Stoic and kind.",
        scenario: "Campfire in the rain.",
        first_mes: "Take a seat by the fire.",
        mes_example: "<START>\n{{user}}: Hi\n{{char}}: Hello.",
        system_prompt: "Keep prose concise.",
        post_history_instructions: "Stay grounded.",
        creator_notes: "",
        tags: ["fantasy"],
        alternate_greetings: [],
      },
    }));
    expect(parsed.kind).toBe("character_card");
    const card = parsed.entries[0].card!;

    const merged = buildPersonaFromCharacterCard(card, "description");
    expect(merged.localAddons).toHaveLength(0);
    expect(merged.description).toContain("Wandering knight.");
    expect(merged.description).toContain("### Personality\nStoic and kind.");
    expect(merged.description).toContain("### Scenario\nCampfire in the rain.");
    expect(merged.description).toContain("### First Message\nTake a seat by the fire.");
    expect(merged.description).toContain("### System Prompt\nKeep prose concise.");
    expect(merged.description).toContain("### Post-History Instructions\nStay grounded.");

    const split = buildPersonaFromCharacterCard(card, "addons");
    expect(split.description).toBe("Wandering knight.");
    expect(split.localAddons.map((a) => a.label)).toEqual([
      "Personality",
      "Scenario",
      "Example Dialogue",
      "First Message",
      "System Prompt",
      "Post-History Instructions",
    ]);
  });

  test("lumiverse_personas v1 export format parses cleanly", () => {
    const parsed = parseImportedPersonaFile(JSON.stringify({
      type: "lumiverse_personas",
      version: 1,
      personas: [
        {
          name: "Mina",
          title: "Archivist",
          description: "Keeps dusty ledgers.",
          metadata: {
            addons: [{ id: "a1", label: "Satchel", content: "Leather bag.", enabled: true, sort_order: 0 }],
          },
        },
      ],
    }));
    expect(parsed.kind).toBe("lumiverse_personas");
    expect(parsed.entries.length).toBe(1);
    expect(parsed.entries[0].name).toBe("Mina");
    expect(parsed.entries[0].localAddonCount).toBe(1);
  });

  test("fullstack export/import round-trips persona + local & global add-ons + folders + regex + style + images, and places buttons beside Duplicate & Delete", async () => {
    const userId = "user-alice";
    const stack = createFullStackSpindleBench({
      manifest,
      repoDir: REPO_DIR,
      strictManifestPermissions: true,
      strictUserRouting: true,
      strictSanitization: true,
    });

    const baseAvatar = await stack.backend.spindle.images.upload({
      data: PNG_BYTES,
      filename: "arisu-base.png",
      mime_type: "image/png",
    });
    const exprImg = await stack.backend.spindle.images.upload({
      data: PNG_BYTES,
      filename: "happy.png",
      mime_type: "image/png",
    });

    stack.backend.seedGlobalAddon({
      id: "g-shared",
      label: "Guild : Rank",
      content: "Gold-ranked adventurer.",
      sort_order: 1,
      metadata: {},
      created_at: 1,
      updated_at: 1,
    });
    stack.backend.seedGlobalAddon({
      id: "g-missing-on-import",
      label: "World : Emblem",
      content: "Carries a silver crescent pin.",
      sort_order: 2,
      metadata: {},
      created_at: 1,
      updated_at: 1,
    });
    stack.backend.seedPersona({
      id: "p-main",
      name: "Arisu",
      title: "Alchemist",
      description: "Curious potion maker.",
      image_id: baseAvatar.id,
      attached_world_book_id: null,
      folder: "Main",
      is_default: true,
      metadata: {
        addons: [
          { id: "loc-1", label: "Outfit : Coat", content: "Long indigo coat.", enabled: true, sort_order: 0 },
          { id: "loc-2", label: "Notes : Quirk", content: "Hums while brewing.", enabled: false, sort_order: 1 },
        ],
        attached_global_addons: [
          { id: "g-shared", enabled: true },
          { id: "g-missing-on-import", enabled: true },
        ],
      },
      created_at: 1,
      updated_at: 1,
    });
    stack.backend.setActivePersona("p-main");
    stack.backend.setActiveChat("chat-1");

    await stack.loadBackend(BACKEND_BUNDLE);
    const fe = await stack.openSession({
      userId,
      frontendModulePath: FRONTEND_BUNDLE,
      activeChat: { chatId: "chat-1", characterId: "char-1" },
      initialMessages: [],
    });
    await stack.flush();

    // Build native Lumiverse PersonaEditor DOM matching PersonaEditor.tsx structure
    const doc = fe.window.document;
    const editorEl = doc.createElement("div");
    editorEl.className = "_editor_test123";
    const topRow = doc.createElement("div");
    topRow.className = "_topRow_test123";
    const editorAnchor = doc.createElement("span");
    editorAnchor.setAttribute("data-spindle-mount", "persona_editor_tab");
    editorAnchor.setAttribute("data-spindle-scope", "persona-editor:p-main:tab");
    topRow.appendChild(editorAnchor);
    editorEl.appendChild(topRow);
    const actionsRow = doc.createElement("div");
    actionsRow.className = "_actions_test123";
    const dupBtn = doc.createElement("button");
    dupBtn.title = "Duplicate";
    const delBtn = doc.createElement("button");
    delBtn.title = "Delete";
    actionsRow.append(dupBtn, delBtn);
    editorEl.appendChild(actionsRow);
    doc.body.appendChild(editorEl);
    fe.replayDecorators();
    await stack.flush();

    // Verify Export & Import buttons landed right beside Duplicate & Delete!
    const exportBtn = actionsRow.querySelector('[data-ps-editor-export="p-main"]') as HTMLButtonElement | null;
    const importBtn = actionsRow.querySelector('[data-ps-editor-import="p-main"]') as HTMLButtonElement | null;
    expect(exportBtn).not.toBeNull();
    expect(importBtn).not.toBeNull();

    // Verify repeated replays do NOT replace the buttons mid-click
    fe.replayDecorators();
    fe.replayDecorators();
    expect(actionsRow.querySelector('[data-ps-editor-export="p-main"]')).toBe(exportBtn);

    // Seed studio data via frontend->backend IPC
    const sendFe = async (msg: unknown) => {
      await stack.backend.deliverFrontendMessage(msg, userId, fe.frontendSessionId);
      await stack.flush();
    };
    await sendFe({ type: "ps:folders:create", personaId: "p-main", name: "Gear", color: "#ec6fa6" });
    const latestSnap1 = [...stack.backend.sentToFrontend]
      .reverse()
      .find((r) => (r.payload as { type?: string })?.type === "ps:snapshot");
    const snap1 = (latestSnap1!.payload as { snapshot: PersonaStudioSnapshot }).snapshot;
    const gearFolderId = snap1.store.personas["p-main"].addonFolders[0].id;
    await sendFe({ type: "ps:folders:assign", personaId: "p-main", addonKind: "local", addonId: "loc-1", folderId: gearFolderId });
    await sendFe({ type: "ps:folders:assign", personaId: "p-main", addonKind: "global", addonId: "g-missing-on-import", folderId: gearFolderId });
    await sendFe({
      type: "ps:regex:upsert",
      personaId: "p-main",
      rule: { name: "Sparkle", findRegex: "\\*glow\\*", replaceString: "✨glow✨", flags: "gi" },
    });
    await sendFe({
      type: "ps:style:update",
      personaId: "p-main",
      patch: { enabled: true, styleMode: "box_studio", signatureHtml: "<div>— {{persona_name}}</div>" },
    });
    const rawStore = await stack.backend.spindle.userStorage.getJson<Record<string, unknown>>("persona_studio_store.json", { userId });
    const personasMap = rawStore.personas as Record<string, { expressions: Array<Record<string, unknown>> }>;
    personasMap["p-main"].expressions.push({
      id: "exp-happy",
      label: "happy",
      displayName: "Happy",
      imageId: exprImg.id,
      createdAt: 1,
    });
    await stack.backend.spindle.userStorage.setJson("persona_studio_store.json", rawStore, { indent: 2, userId });

    // Click Export button inside PersonaEditor -> opens Export modal -> click Download JSON
    fe.withGlobals(() => exportBtn!.click());
    await stack.flush();
    const downloadBtn = doc.querySelector('[data-ps-export-download-btn="true"]') as HTMLButtonElement | null;
    expect(downloadBtn).not.toBeNull();
    fe.withGlobals(() => downloadBtn!.click());
    await stack.flush();

    const startMsg = [...stack.backend.sentToFrontend]
      .reverse()
      .find((r) => (r.payload as { type?: string })?.type === "ps:export:start");
    expect(startMsg).toBeDefined();
    const startPayload = startMsg!.payload as { exportId: string; filename: string };
    expect(startPayload.filename).toBe("arisu.persona-card.json");

    const chunks = stack.backend.sentToFrontend
      .map((r) => r.payload as { type?: string; exportId?: string; data?: string })
      .filter((p) => p.type === "ps:export:part" && p.exportId === startPayload.exportId)
      .map((p) => p.data ?? "");
    const exportedJson = chunks.join("");
    const parsedExport = JSON.parse(exportedJson);
    expect(parsedExport.spec).toBe("chara_card_v2");
    expect(parsedExport.data.name).toBe("Arisu");
    expect(parsedExport.data.description).toContain("Curious potion maker.");
    expect(parsedExport.data.description).toContain("### Outfit : Coat");
    expect(parsedExport.data.description).toContain("### Guild : Rank (global)");
    expect(Object.keys(parsedExport.data.extensions.persona_studio.images).length).toBe(2);

    // 1-click Save to Character Library directly from Export modal
    const saveCharBtn = doc.querySelector('[data-ps-export-to-char-btn="true"]') as HTMLButtonElement | null;
    expect(saveCharBtn).not.toBeNull();
    fe.withGlobals(() => saveCharBtn!.click());
    await stack.flush();
    const charsRes = await stack.backend.spindle.characters.list({ limit: 50, userId });
    expect(charsRes.data.length).toBe(1);
    expect(charsRes.data[0].name).toBe("Arisu");
    expect(charsRes.data[0].description).toContain("Long indigo coat.");
    expect(charsRes.data[0].image_id).toBeTruthy();

    // Simulate importing into another install where one global add-on does NOT exist
    const mutatedCard = JSON.parse(exportedJson);
    mutatedCard.data.extensions.persona_studio.persona.name = "Arisu Clone";
    mutatedCard.data.extensions.persona_studio.attachedGlobalAddons[1].originalId = "g-does-not-exist";
    mutatedCard.data.extensions.persona_studio.attachedGlobalAddons[1].label = "Imported Relic";
    mutatedCard.data.extensions.persona_studio.studioData.addonFolderAssignments["global:g-does-not-exist"] = gearFolderId;

    await sendFe({
      type: "ps:import:part",
      transferId: "t-import-1",
      index: 0,
      last: true,
      data: JSON.stringify(mutatedCard),
      cardFieldMode: "description",
      importImages: true,
      importStudioData: true,
      switchToImported: false,
    });

    const personasAfter = await stack.backend.spindle.personas.list({ limit: 50, userId });
    const clone = personasAfter.data.find((p) => p.name === "Arisu Clone");
    expect(clone).toBeDefined();
    expect(clone!.description).toBe("Curious potion maker.");
    const cloneLocalAddons = clone!.metadata.addons as Array<{ id: string; label: string; content: string }>;
    // 2 original local add-ons + 1 missing global add-on converted to local
    expect(cloneLocalAddons.length).toBe(3);
    expect(cloneLocalAddons.some((a) => a.label === "Imported Relic" && a.content === "Carries a silver crescent pin.")).toBe(true);
    const cloneGlobals = clone!.metadata.attached_global_addons as Array<{ id: string }>;
    expect(cloneGlobals.some((g) => g.id === "g-shared")).toBe(true);

    // Verify studio store remapped folders, regexes, style, expressions, and base avatar -> defaultAltAvatarId
    const latestSnap2 = [...stack.backend.sentToFrontend]
      .reverse()
      .find((r) => (r.payload as { type?: string })?.type === "ps:snapshot");
    const snap2 = (latestSnap2!.payload as { snapshot: PersonaStudioSnapshot }).snapshot;
    const cloneData = snap2.store.personas[clone!.id];
    expect(cloneData.addonFolders.length).toBe(1);
    expect(cloneData.addonFolders[0].id).not.toBe(gearFolderId);
    expect(Object.keys(cloneData.addonFolderAssignments).length).toBe(2);
    expect(cloneData.regexRules.length).toBe(1);
    expect(cloneData.regexRules[0].name).toBe("Sparkle");
    expect(cloneData.messageStyle.enabled).toBe(true);
    expect(cloneData.messageStyle.styleMode).toBe("box_studio");
    expect(cloneData.expressions.length).toBe(1);
    expect(cloneData.expressions[0].label).toBe("happy");
    expect(cloneData.defaultAltAvatarId).toBeTruthy();

    // Verify converting a plain Character Card from the Character Library merges extra fields into Description
    const plainChar = await stack.backend.spindle.characters.create({
      name: "Vesper",
      description: "Night owl courier.",
      personality: "Witty and sharp.",
      scenario: "Neon rooftops.",
    }, userId);
    await sendFe({
      type: "ps:import:from_character",
      characterId: plainChar.id,
      cardFieldMode: "description",
      importAvatar: false,
      switchToImported: false,
    });
    const vesper = (await stack.backend.spindle.personas.list({ limit: 50, userId })).data.find((p) => p.name === "Vesper");
    expect(vesper).toBeDefined();
    expect(vesper!.description).toContain("Night owl courier.");
    expect(vesper!.description).toContain("### Personality\nWitty and sharp.");
    expect(vesper!.description).toContain("### Scenario\nNeon rooftops.");

    // Teardown cleanly removes injected buttons from native PersonaEditor
    const reports = await stack.shutdown();
    for (const report of reports.values()) {
      expect(report.clean).toBe(true);
    }
    expect(actionsRow.querySelector('[data-ps-editor-actions="p-main"]')).toBeNull();
  });
});
