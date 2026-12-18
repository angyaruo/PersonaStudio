import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import type { PersonaDTO, SpindleManifest } from "lumiverse-spindle-types";
import { createSpindleBackendBench, type SpindleBackendBench } from "../bench/backend/mock-spindle-host";
import {
  GLOBAL_ADDONS_BUCKET_ID,
  type BackendToFrontendMessage,
  type PersonaStudioSnapshot,
} from "../src/shared/types";

const REPO_DIR = resolve(import.meta.dir, "..");
const BACKEND_BUNDLE = resolve(REPO_DIR, "dist/backend.js");
const manifest = (await Bun.file(resolve(REPO_DIR, "spindle.json")).json()) as SpindleManifest;

const SAMPLE_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

const LUMIAGENT_DELEGATED_PERMS = ["characters", "personas", "chats", "regex_scripts"];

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

function setupPhoneLineHarness(bench: SpindleBackendBench) {
  let currentRequest: unknown = null;
  let probeHits = 0;

  bench.registerPeerRpcEndpoint(
    "lumiagent.phoneline_request",
    () => currentRequest,
    {
      ownerExtensionId: "lumiagent",
      ownerPermissions: ["characters"],
      policy: { requires: ["characters"] },
    },
  );
  bench.registerPeerRpcEndpoint(
    "lumiagent.phoneline_probe",
    () => {
      probeHits += 1;
      return { ok: true };
    },
    {
      ownerExtensionId: "lumiagent",
      ownerPermissions: ["characters"],
      policy: { requires: ["characters"] },
    },
  );

  async function callPhoneline<T = unknown>(
    req: Record<string, unknown> | null,
    opts?: { requesterExtensionId?: string; grantedPermissions?: string[] },
  ): Promise<T> {
    const requesterExtensionId = opts?.requesterExtensionId ?? "lumiagent";
    const grantedPermissions = opts?.grantedPermissions ?? LUMIAGENT_DELEGATED_PERMS;
    if (requesterExtensionId !== "lumiagent") {
      bench.registerPeerRpcEndpoint(
        `${requesterExtensionId}.phoneline_request`,
        () => req,
        {
          ownerExtensionId: requesterExtensionId,
          ownerPermissions: ["characters"],
          policy: { requires: ["characters"] },
        },
      );
    }
    currentRequest = req;
    try {
      return await bench.dialRpcAsExtension<T>("persona_studio.phoneline", {
        requesterExtensionId,
        grantedPermissions,
      });
    } finally {
      currentRequest = null;
      if (requesterExtensionId !== "lumiagent") {
        bench.unregisterPeerRpcEndpoint(`${requesterExtensionId}.phoneline_request`);
      }
    }
  }

  async function simulateUpdateExternal(
    userId: string,
    surfaceId: string,
    itemId: string,
    field: string,
    value: unknown,
    opts?: { requesterExtensionId?: string; grantedPermissions?: string[] },
  ): Promise<{ before: unknown; writeRes: { ok: boolean; error?: string } }> {
    const readRes = await callPhoneline<{ value: unknown }>(
      { op: "read_item", userId, surfaceId, itemId, field },
      opts,
    );
    const writeRes = await callPhoneline<{ ok: boolean; error?: string }>(
      { op: "write_field", userId, surfaceId, itemId, field, value },
      opts,
    );
    return { before: readRes.value, writeRes };
  }

  async function simulateEditExternal(
    userId: string,
    surfaceId: string,
    itemId: string,
    field: string,
    find: string,
    replace: string,
    opts?: { requesterExtensionId?: string; grantedPermissions?: string[] },
  ): Promise<{ before: string; after: string; writeRes: { ok: boolean; error?: string } }> {
    const readRes = await callPhoneline<{ value: unknown }>(
      { op: "read_item", userId, surfaceId, itemId, field },
      opts,
    );
    if (typeof readRes.value !== "string") {
      throw new Error(`Expected string for ${surfaceId}/${itemId}/${field}, got ${typeof readRes.value}`);
    }
    const before = readRes.value;
    if (!before.includes(find)) {
      throw new Error(`Could not find "${find}" in ${surfaceId}/${itemId}/${field}`);
    }
    const next = before.replace(find, replace);
    const writeRes = await callPhoneline<{ ok: boolean; error?: string }>(
      { op: "write_field", userId, surfaceId, itemId, field, value: next },
      opts,
    );
    if (writeRes.ok) {
      const verify = await callPhoneline<{ value: unknown }>(
        { op: "read_item", userId, surfaceId, itemId, field },
        opts,
      );
      expect(verify.value).toBe(next);
    }
    return { before, after: next, writeRes };
  }

  return {
    get probeHits() {
      return probeHits;
    },
    callPhoneline,
    simulateUpdateExternal,
    simulateEditExternal,
  };
}

describe("LumiAgent (Mousey) Phone Line integration (persona_studio.phoneline)", () => {
  test("0-perm startup, dynamic policy.requires, probe ping, manifest array & caller allowlist", async () => {
    const bench = createSpindleBackendBench({
      manifest,
      repoDir: REPO_DIR,
      initialGrantMode: "none",
      strictManifestPermissions: true,
      strictUserRouting: true,
    });
    const harness = setupPhoneLineHarness(bench);

    await bench.loadBackendModule(BACKEND_BUNDLE);

    // Must not register persona_studio.phoneline without "characters"
    expect(
      bench.listRegisteredRpcEndpoints().some((e) => e.endpoint === "persona_studio.phoneline"),
    ).toBe(false);
    expect(harness.probeHits).toBe(0);

    // Granting "characters" registers persona_studio.phoneline with ["characters"] and probes once
    bench.grantPermission("characters");
    await Promise.resolve();
    let ep = bench
      .listRegisteredRpcEndpoints()
      .find((e) => e.endpoint === "persona_studio.phoneline");
    expect(ep?.policy?.requires).toEqual(["characters"]);
    expect(harness.probeHits).toBe(1);

    // Granting optional Phoneline perms updates policy.requires and re-probes
    bench.grantPermission("personas");
    bench.grantPermission("chats");
    bench.grantPermission("regex_scripts");
    await Promise.resolve();
    ep = bench
      .listRegisteredRpcEndpoints()
      .find((e) => e.endpoint === "persona_studio.phoneline");
    expect(ep?.policy?.requires).toEqual(["characters", "personas", "chats", "regex_scripts"]);
    expect(harness.probeHits).toBe(4);

    // Unauthorized requester ID must be rejected even if it holds all permissions
    await expect(
      harness.callPhoneline(
        { op: "describe" },
        { requesterExtensionId: "rogue_ext", grantedPermissions: LUMIAGENT_DELEGATED_PERMS },
      ),
    ).rejects.toThrow(/Unauthorized Phone Line caller: rogue_ext/);

    // Caller missing a required permission is rejected by RPC pool policy
    await expect(
      harness.callPhoneline(
        { op: "describe" },
        { requesterExtensionId: "lumiagent", grantedPermissions: ["characters"] },
      ),
    ).rejects.toThrow(/requires requester "lumiagent" permissions: personas, chats, regex_scripts/);

    // Null envelope must reject cleanly
    await expect(harness.callPhoneline(null)).rejects.toThrow(/Invalid Phone Line request envelope/);

    // LumiAgent describe returns LumiAgent normaliseManifest()-compatible SurfaceManifest array
    const described = await harness.callPhoneline<{
      extension: { id: string; name: string; version: string };
      surfaces: Array<{ id: string; label: string; description: string; scope: string }>;
    }>({ op: "describe" });
    expect(described.extension).toEqual({
      id: "persona_studio",
      name: "Persona Studio",
      version: manifest.version,
    });
    expect(Array.isArray(described.surfaces)).toBe(true);
    expect(described.surfaces.map((s) => s.id).sort()).toEqual([
      "persona_studio.addon_folders",
      "persona_studio.docs",
      "persona_studio.expressions",
      "persona_studio.gallery",
      "persona_studio.regexes",
      "persona_studio.styles",
    ]);
    for (const s of described.surfaces) {
      expect(s.scope).toBe("global");
      expect(typeof s.label).toBe("string");
      expect(typeof s.description).toBe("string");
    }

    // Revoking "characters" immediately unregisters Phone Line
    bench.revokePermission("characters");
    expect(
      bench.listRegisteredRpcEndpoints().some((e) => e.endpoint === "persona_studio.phoneline"),
    ).toBe(false);

    // Re-granting re-registers and re-probes
    bench.grantPermission("characters");
    await Promise.resolve();
    expect(
      bench.listRegisteredRpcEndpoints().some((e) => e.endpoint === "persona_studio.phoneline"),
    ).toBe(true);
    expect(harness.probeHits).toBe(5);

    await bench.shutdown();
  });

  test("Styles surface + check_write gate + update_external / edit_external + delegated isolation", async () => {
    const bench = createSpindleBackendBench({
      manifest,
      repoDir: REPO_DIR,
      strictManifestPermissions: true,
      strictUserRouting: true,
    });
    const harness = setupPhoneLineHarness(bench);
    bench.seedPersona(makePersona("p-aria", "Aria"));
    bench.setActivePersona("p-aria");
    bench.setActiveChat("chat-1");
    await bench.loadBackendModule(BACKEND_BUNDLE);

    // Gate blocks writes targeting character.extensions.persona_studio*
    const gateCharExt = await harness.callPhoneline<{ ok: boolean; message?: string }>({
      op: "check_write",
      userId: "user-alice",
      characterId: "char-1",
      extPath: "persona_studio.some_key",
    });
    expect(gateCharExt.ok).toBe(false);
    expect(gateCharExt.message).toContain("per-persona userStorage");

    const gateDirectSurface = await harness.callPhoneline<{ ok: boolean }>({
      op: "check_write",
      userId: "user-alice",
      characterId: "char-1",
      extPath: "persona_studio.styles/p-aria/css",
    });
    expect(gateDirectSurface.ok).toBe(true);

    const gateReadOnlyField = await harness.callPhoneline<{ ok: boolean }>({
      op: "check_write",
      userId: "user-alice",
      characterId: "char-1",
      extPath: "persona_studio.styles/p-aria/personaId",
    });
    expect(gateReadOnlyField.ok).toBe(false);

    // Delegated RPC only passes LUMIAGENT_DELEGATED_PERMS (NO "generation", NO "images")
    // Verify styles read/edit/update succeeds cleanly without generation or images
    const listed = await harness.callPhoneline<{
      items: Array<{ id: string; label: string; brief?: Record<string, unknown> }>;
      total: number;
    }>({ op: "list_items", userId: "user-alice", surfaceId: "persona_studio.styles" });
    expect(listed.total).toBe(1);
    expect(typeof listed.items[0].brief).toBe("object");
    expect(listed.items[0].brief?.enabled).toBe(false);

    // Dangerous CSS sanitized safely via update_external flow
    const cssUpdate = await harness.simulateUpdateExternal(
      "user-alice",
      "persona_studio.styles",
      "p-aria",
      "css",
      '@import url("https://evil.example/a.css");\n.message-body { color: #ff69b4; }',
    );
    expect(cssUpdate.writeRes.ok).toBe(true);

    // Clean edit via edit_external flow verifies exact read-back freshness
    const cssEdit = await harness.simulateEditExternal(
      "user-alice",
      "persona_studio.styles",
      "p-aria",
      "css",
      "#ff69b4",
      "#a78bfa",
    );
    expect(cssEdit.writeRes.ok).toBe(true);
    expect(cssEdit.after).not.toContain("@import");
    expect(cssEdit.after).toContain("#a78bfa");

    // Stringified revert coercions + signature safety
    expect(
      (await harness.simulateUpdateExternal("user-alice", "persona_studio.styles", "p-aria", "enabled", "true")).writeRes.ok,
    ).toBe(true);
    expect(
      (await harness.simulateUpdateExternal("user-alice", "persona_studio.styles", "p-aria", "forceImportant", "true")).writeRes.ok,
    ).toBe(true);
    expect(
      (
        await harness.simulateUpdateExternal(
          "user-alice",
          "persona_studio.styles",
          "p-aria",
          "signaturePosition",
          "message_body_before",
        )
      ).writeRes.ok,
    ).toBe(true);

    const badSig = await harness.simulateUpdateExternal(
      "user-alice",
      "persona_studio.styles",
      "p-aria",
      "signatureHtml",
      '<img src=x onerror="alert(1)">',
    );
    expect(badSig.writeRes.ok).toBe(false);

    const goodSig = await harness.simulateUpdateExternal(
      "user-alice",
      "persona_studio.styles",
      "p-aria",
      "signatureHtml",
      '<div class="sig">Signed by {{persona_name}}</div>',
    );
    expect(goodSig.writeRes.ok).toBe(true);

    // Verify outside RPC handler, images permission is still granted (delegated scope didn't mutate bench)
    expect(await bench.spindle.permissions.getGranted()).toContain("images");

    const snap = getLatestSnapshot(bench.sentToFrontend, "user-alice");
    expect(snap.store.personas["p-aria"].messageStyle.enabled).toBe(true);
    expect(snap.store.personas["p-aria"].messageStyle.css).toContain("#a78bfa");
    expect(snap.store.personas["p-aria"].messageStyle.signaturePosition).toBe("message_body_before");

    // Box Studio via Phone Line: apply preset & tweak fields
    const presetRes = await harness.simulateUpdateExternal(
      "user-alice",
      "persona_studio.styles",
      "p-aria",
      "boxPreset",
      "gothic_velvet",
    );
    expect(presetRes.writeRes.ok).toBe(true);

    const badPreset = await harness.simulateUpdateExternal(
      "user-alice",
      "persona_studio.styles",
      "p-aria",
      "boxPreset",
      "nonexistent_preset",
    );
    expect(badPreset.writeRes.ok).toBe(false);

    const boxPatchRes = await harness.simulateUpdateExternal(
      "user-alice",
      "persona_studio.styles",
      "p-aria",
      "boxBuilder",
      JSON.stringify({
        dialogueColor: "#ff4d6d",
        decoIcon: "cherries",
        avatarPosition: "left",
      }),
    );
    expect(boxPatchRes.writeRes.ok).toBe(true);

    const boxSnap = getLatestSnapshot(bench.sentToFrontend, "user-alice");
    expect(boxSnap.store.personas["p-aria"].messageStyle.styleMode).toBe("box_studio");
    expect(boxSnap.store.personas["p-aria"].messageStyle.boxBuilder.presetId).toBe("gothic_velvet");
    expect(boxSnap.store.personas["p-aria"].messageStyle.boxBuilder.dialogueColor).toBe("#ff4d6d");
    expect(boxSnap.store.personas["p-aria"].messageStyle.boxBuilder.decoIcon).toBe("cherries");
    expect(boxSnap.store.personas["p-aria"].messageStyle.boxBuilder.avatarPosition).toBe("left");

    // grep_items skips null virtual fields, matches cleanly, and throws on bad regex
    const grepRes = await harness.callPhoneline<{
      hits: Array<{ itemId: string; fieldPath: string; line: number; match: string }>;
      truncated: boolean;
    }>({
      op: "grep_items",
      userId: "user-alice",
      surfaceId: "persona_studio.styles",
      pattern: "a78bfa|persona_name",
      ignoreCase: true,
      head: 1,
    });
    expect(grepRes.hits.length).toBe(1);
    expect(grepRes.truncated).toBe(true);

    await expect(
      harness.callPhoneline({
        op: "grep_items",
        userId: "user-alice",
        surfaceId: "persona_studio.styles",
        pattern: "([unclosed",
      }),
    ).rejects.toThrow(/Invalid grep regex pattern/);

    await bench.shutdown();
  });

  test("Regexes surface: simulateUpdateExternal create/edit, chat sync & native script protection", async () => {
    const bench = createSpindleBackendBench({
      manifest,
      repoDir: REPO_DIR,
      strictManifestPermissions: true,
      strictUserRouting: true,
    });
    const harness = setupPhoneLineHarness(bench);
    bench.seedPersona(makePersona("p-aria", "Aria"));
    bench.seedChat({ id: "chat-1", name: "Tavern" } as never);
    bench.seedRegexScript({
      id: "user-native-script",
      script_id: "user-native-script",
      name: "User Native Script",
      find_regex: "foo",
      replace_string: "bar",
      flags: "g",
      placement: ["ai_output"],
      target: "display",
      scope: "global",
      scope_id: null,
      folder: "",
      min_depth: null,
      max_depth: null,
      trim_strings: [],
      run_on_edit: false,
      substitute_macros: "none",
      disabled: false,
      sort_order: 0,
      description: "User owned",
      metadata: {},
      created_at: 1,
      updated_at: 1,
      owner_extension_identifier: null,
    });
    bench.setActivePersona("p-aria");
    bench.setActiveChat("chat-1");
    await bench.loadBackendModule(BACKEND_BUNDLE);

    const nativeCheck = await harness.callPhoneline<{ ok: boolean }>({
      op: "check_write",
      userId: "user-alice",
      extPath: "persona_studio.regexes/native:user-native-script/findRegex",
    });
    expect(nativeCheck.ok).toBe(false);

    // Pre-read on p-aria::__new__/create returns null (required by LumiAgent update_external)
    const created = await harness.simulateUpdateExternal(
      "user-alice",
      "persona_studio.regexes",
      "p-aria::__new__",
      "create",
      JSON.stringify({
        name: "Whisper formatter",
        findRegex: "\\*(.+?)\\*",
        replaceString: "<em>$1</em>",
        flags: "g",
        placement: ["user_input"],
        target: "display",
      }),
    );
    expect(created.before).toBeNull();
    expect(created.writeRes.ok).toBe(true);

    const listed = await harness.callPhoneline<{
      items: Array<{ id: string; label: string; brief?: Record<string, unknown> }>;
      total: number;
    }>({
      op: "list_items",
      userId: "user-alice",
      surfaceId: "persona_studio.regexes",
    });
    expect(listed.total).toBe(1);
    expect(listed.items[0].brief?.personaId).toBe("p-aria");
    const ruleItemId = listed.items[0].id;
    for (const [field, value] of [["target", ["prompt", "display"]], ["folder", "Dialogue"]] as const) {
      const result = await harness.simulateUpdateExternal("user-alice", "persona_studio.regexes", ruleItemId, field, value);
      expect(result.writeRes.ok).toBe(true);
    }

    // edit_external on replaceString
    const editedReplace = await harness.simulateEditExternal(
      "user-alice",
      "persona_studio.regexes",
      ruleItemId,
      "replaceString",
      "<em>$1</em>",
      "<i>$1</i>",
    );
    expect(editedReplace.writeRes.ok).toBe(true);

    // Extension-owned chat script synced while native script untouched
    const allScripts = (await bench.spindle.regex_scripts.list({ userId: "user-alice" })).data;
    expect(allScripts.some((s) => s.id === "user-native-script")).toBe(true);
    expect(allScripts.some((s) => s.scope === "chat" && s.name.includes("Whisper formatter"))).toBe(true);
    expect(allScripts.find(s => s.scope === "chat")).toMatchObject({ folder: "Dialogue", target: ["prompt", "display"] });

    // Invalid regex rejected cleanly
    const invalidWrite = await harness.simulateUpdateExternal(
      "user-alice",
      "persona_studio.regexes",
      ruleItemId,
      "findRegex",
      "([unclosed",
    );
    expect(invalidWrite.writeRes.ok).toBe(false);

    // Coerce stringified minDepth ("2" then "null"), disabled ("true"), trimStrings (JSON array)
    expect(
      (await harness.simulateUpdateExternal("user-alice", "persona_studio.regexes", ruleItemId, "minDepth", "2")).writeRes.ok,
    ).toBe(true);
    expect(
      (
        await harness.callPhoneline<{ value: number | null }>({
          op: "read_item",
          userId: "user-alice",
          surfaceId: "persona_studio.regexes",
          itemId: ruleItemId,
          field: "minDepth",
        })
      ).value,
    ).toBe(2);
    expect(
      (await harness.simulateUpdateExternal("user-alice", "persona_studio.regexes", ruleItemId, "minDepth", "null")).writeRes.ok,
    ).toBe(true);
    expect(
      (
        await harness.callPhoneline<{ value: number | null }>({
          op: "read_item",
          userId: "user-alice",
          surfaceId: "persona_studio.regexes",
          itemId: ruleItemId,
          field: "minDepth",
        })
      ).value,
    ).toBeNull();
    expect(
      (
        await harness.simulateUpdateExternal(
          "user-alice",
          "persona_studio.regexes",
          ruleItemId,
          "trimStrings",
          '["foo", "bar"]',
        )
      ).writeRes.ok,
    ).toBe(true);

    // Delete via simulateUpdateExternal (pre-reads action=null cleanly!)
    const deleted = await harness.simulateUpdateExternal(
      "user-alice",
      "persona_studio.regexes",
      ruleItemId,
      "action",
      "delete",
    );
    expect(deleted.before).toBeNull();
    expect(deleted.writeRes.ok).toBe(true);

    const afterDeleteScripts = (await bench.spindle.regex_scripts.list({ userId: "user-alice" })).data;
    expect(afterDeleteScripts.some((s) => s.id === "user-native-script")).toBe(true);
    expect(afterDeleteScripts.some((s) => s.name.includes("Whisper formatter"))).toBe(false);

    await bench.shutdown();
  });

  test("Add-on Folders surface: auto_group, folder CRUD & bucket assignments via update_external", async () => {
    const bench = createSpindleBackendBench({
      manifest,
      repoDir: REPO_DIR,
      strictManifestPermissions: true,
      strictUserRouting: true,
    });
    const harness = setupPhoneLineHarness(bench);
    bench.seedGlobalAddon({
      id: "ga-lore-1",
      label: "Lore : Kingdom Archive",
      content: "Archive notes",
      sort_order: 0,
      created_at: 1,
      updated_at: 1,
    } as never);
    bench.seedPersona(
      makePersona("p-aria", "Aria", {
        metadata: {
          addons: [
            { id: "la-1", label: "Combat : Sword Art", enabled: true, sort_order: 0 },
            { id: "la-2", label: "Combat : Shield Stance", enabled: true, sort_order: 1 },
            { id: "la-3", label: "[Utility] Dice Roller", enabled: true, sort_order: 2 },
          ],
          attached_global_addons: [{ id: "ga-lore-1", enabled: true }],
        },
      }),
    );
    bench.setActivePersona("p-aria");
    await bench.loadBackendModule(BACKEND_BUNDLE);

    const autoGrouped = await harness.simulateUpdateExternal(
      "user-alice",
      "persona_studio.addon_folders",
      "bucket::p-aria",
      "action",
      "auto_group",
    );
    expect(autoGrouped.before).toBeNull();
    expect(autoGrouped.writeRes.ok).toBe(true);

    const bucket = await harness.callPhoneline<{
      value: {
        folders: Array<{ id: string; name: string }>;
        assignments: Record<string, string>;
        unassignedAddonKeys: string[];
      };
    }>({
      op: "read_item",
      userId: "user-alice",
      surfaceId: "persona_studio.addon_folders",
      itemId: "bucket::p-aria",
    });
    expect(bucket.value.folders.map((f) => f.name).sort()).toEqual(["Combat", "Lore", "Utility"]);
    expect(bucket.value.unassignedAddonKeys).toEqual([]);

    const combatFolder = bucket.value.folders.find((f) => f.name === "Combat")!;
    const renamed = await harness.simulateEditExternal(
      "user-alice",
      "persona_studio.addon_folders",
      `folder::p-aria::${combatFolder.id}`,
      "name",
      "Combat",
      "Swordplay & Defense",
    );
    expect(renamed.writeRes.ok).toBe(true);

    const createdGlobal = await harness.simulateUpdateExternal(
      "user-alice",
      "persona_studio.addon_folders",
      `bucket::${GLOBAL_ADDONS_BUCKET_ID}`,
      "createFolder",
      JSON.stringify({ name: "Worldbuilding", color: "#4ecdc4" }),
    );
    expect(createdGlobal.before).toBeNull();
    expect(createdGlobal.writeRes.ok).toBe(true);

    const globalBucket = await harness.callPhoneline<{
      value: { folders: Array<{ id: string; name: string }> };
    }>({
      op: "read_item",
      userId: "user-alice",
      surfaceId: "persona_studio.addon_folders",
      itemId: `bucket::${GLOBAL_ADDONS_BUCKET_ID}`,
    });
    expect(globalBucket.value.folders.map((f) => f.name)).toContain("Worldbuilding");

    await bench.shutdown();
  });

  test("Expressions, Gallery, Docs (read-only), system_prompt, throws & multi-user isolation", async () => {
    const bench = createSpindleBackendBench({
      manifest,
      repoDir: REPO_DIR,
      strictManifestPermissions: true,
      strictUserRouting: true,
    });
    const harness = setupPhoneLineHarness(bench);
    bench.seedPersona(makePersona("p-aria", "Aria"));
    bench.seedChat({ id: "chat-1", name: "Keep" } as never);
    bench.setActivePersona("p-aria");
    bench.setActiveChat("chat-1");
    await bench.loadBackendModule(BACKEND_BUNDLE);

    await bench.deliverFrontendMessage(
      {
        type: "ps:expr:upload_batch",
        personaId: "p-aria",
        items: [{ dataUrl: SAMPLE_PNG_DATA_URL, filename: "01_Happy.png", label: "happy" }],
      },
      "user-alice",
      "sess-a",
    );
    await bench.deliverFrontendMessage(
      {
        type: "ps:gallery:upload",
        personaId: "p-aria",
        items: [{ dataUrl: SAMPLE_PNG_DATA_URL, filename: "ballgown.png", title: "Royal Gown" }],
      },
      "user-alice",
      "sess-a",
    );

    expect(
      (await harness.simulateUpdateExternal("user-alice", "persona_studio.expressions", "config::p-aria", "mode", "sidecar"))
        .writeRes.ok,
    ).toBe(true);
    expect(
      (
        await harness.simulateUpdateExternal(
          "user-alice",
          "persona_studio.expressions",
          "config::p-aria",
          "sidecarModel",
          "gemini-2.5-flash",
        )
      ).writeRes.ok,
    ).toBe(true);
    expect(
      (
        await harness.simulateUpdateExternal(
          "user-alice",
          "persona_studio.expressions",
          "config::p-aria",
          "activeLabel",
          "happy",
        )
      ).writeRes.ok,
    ).toBe(true);
    expect(await bench.resolveMacro("persona_expression")).toBe("happy");
    expect((await harness.simulateUpdateExternal(
      "user-alice", "persona_studio.expressions", "config::p-aria", "useAsAvatar", true,
    )).writeRes.ok).toBe(true);

    const galList = await harness.callPhoneline<{ items: Array<{ id: string }> }>({
      op: "list_items",
      userId: "user-alice",
      surfaceId: "persona_studio.gallery",
    });
    const galItemId = galList.items.find((i) => i.id.startsWith("item::"))!.id;

    expect(
      (
        await harness.simulateUpdateExternal(
          "user-alice",
          "persona_studio.gallery",
          galItemId,
          "tags",
          "formal, portrait",
        )
      ).writeRes.ok,
    ).toBe(true);
    expect(
      (
        await harness.simulateUpdateExternal(
          "user-alice",
          "persona_studio.gallery",
          galItemId,
          "promoteToAltAvatar",
          "true",
        )
      ).writeRes.ok,
    ).toBe(true);

    const galListAfter = await harness.callPhoneline<{ items: Array<{ id: string }> }>({
      op: "list_items",
      userId: "user-alice",
      surfaceId: "persona_studio.gallery",
    });
    const avatarItemId = galListAfter.items.find((i) => i.id.startsWith("avatar::"))!.id;
    expect(
      (
        await harness.simulateUpdateExternal(
          "user-alice",
          "persona_studio.gallery",
          avatarItemId,
          "isActiveForChat",
          "true",
        )
      ).writeRes.ok,
    ).toBe(true);
    expect(await bench.resolveMacro("persona_avatar_label")).toBe("Royal Gown");

    // Docs are read-only and readable without error
    expect(
      (
        await harness.callPhoneline<{ ok: boolean }>({
          op: "write_field",
          userId: "user-alice",
          surfaceId: "persona_studio.docs",
          itemId: "overview",
          field: "content",
          value: "tampered",
        })
      ).ok,
    ).toBe(false);
    const overview = await harness.callPhoneline<{ value: { title: string; content: string } }>({
      op: "read_item",
      userId: "user-alice",
      surfaceId: "persona_studio.docs",
      itemId: "overview",
    });
    expect(overview.value.content).toContain("persona_studio.styles");

    // Unknown surface / missing item / unknown field throw in list_items & read_item
    await expect(
      harness.callPhoneline({ op: "list_items", userId: "user-alice", surfaceId: "persona_studio.unknown" }),
    ).rejects.toThrow(/Unknown surface/);
    await expect(
      harness.callPhoneline({
        op: "read_item",
        userId: "user-alice",
        surfaceId: "persona_studio.styles",
        itemId: "nonexistent-persona",
      }),
    ).rejects.toThrow(/not found/);
    await expect(
      harness.callPhoneline({
        op: "read_item",
        userId: "user-alice",
        surfaceId: "persona_studio.styles",
        itemId: "p-aria",
        field: "nonexistent_field",
      }),
    ).rejects.toThrow(/Unknown field/);

    // system_prompt hint
    const prompt = await harness.callPhoneline<{ text: string | null }>({
      op: "system_prompt",
      userId: "user-alice",
      characterId: "char-1",
    });
    expect(prompt.text).toContain("Persona Studio is connected via Phone Line");
    expect(prompt.text).toContain("p-aria");
    expect(prompt.text).not.toContain("—");

    // Multi-user isolation & empty userId validation
    const bobGallery = await harness.callPhoneline<{ items: Array<{ id: string }>; total: number }>({
      op: "list_items",
      userId: "user-bob",
      surfaceId: "persona_studio.gallery",
    });
    expect(bobGallery.total).toBe(0);

    await expect(
      harness.callPhoneline({ op: "list_items", userId: "", surfaceId: "persona_studio.styles" }),
    ).rejects.toThrow(/Missing userId/);
    expect(
      (
        await harness.callPhoneline<{ ok: boolean }>({
          op: "write_field",
          userId: "",
          surfaceId: "persona_studio.styles",
          itemId: "p-aria",
          field: "enabled",
          value: true,
        })
      ).ok,
    ).toBe(false);

    await bench.shutdown();
  });
});
