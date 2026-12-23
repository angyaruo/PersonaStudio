import type {
  CharacterDTO,
  GlobalAddonDTO,
  PersonaCreateDTO,
  PersonaDTO,
  SpindleAPI,
} from "lumiverse-spindle-types";
import {
  PERSONA_PORTABLE_FORMAT,
  PERSONA_PORTABLE_VERSION,
  buildCharacterCardFromBundle,
  buildCharacterDescriptionFromPersona,
  buildExportFilename,
  buildLumiversePersonaExportFromBundle,
  buildPersonaFromCharacterCard,
  bytesToImageDataUrl,
  getNonEmptyExtraCardFields,
  parseImageDataUrl,
  parseImportedPersonaFile,
  remapImportedStudioData,
  type CardFieldImportMode,
  type DescriptionAddonsMode,
  type LumiversePersonaExportItem,
  type ParsedCardFields,
  type PortableAttachedGlobalAddon,
  type PortableImageAsset,
  type PortablePersonaAddon,
  type PortablePersonaBundle,
  type PortablePersonaFields,
  type PortablePersonaStudioData,
} from "../shared/persona-portability";
import {
  JSON_TRANSFER_PART_CHARS,
  MAX_JSON_TRANSFER_PARTS,
  createEmptyPersonaData,
  type CharacterSummaryForImport,
  type PersonaExportOptionsDTO,
  type PersonaImportPart,
  type PersonaStudioUserStore,
} from "../shared/types";
import type { PerUserStoreManager } from "./store";

// ---------------------------------------------------------------------------
// Chunked JSON import transfer accumulator
// ---------------------------------------------------------------------------

interface PartialJsonImport {
  transferId: string;
  pieces: string[];
  timer: ReturnType<typeof setTimeout>;
}

const pendingJsonImports = new Map<string, PartialJsonImport>();

export function receiveJsonImportPart(
  userId: string,
  session: string | undefined,
  msg: PersonaImportPart,
): string | null {
  const key = JSON.stringify([userId, session]);
  const previous = pendingJsonImports.get(key);
  if (
    msg.index !== 0
    && (!previous || previous.transferId !== msg.transferId || previous.pieces.length !== msg.index)
  ) {
    throw new Error("Incomplete persona file transfer. Please try importing again.");
  }
  if (previous) {
    clearTimeout(previous.timer);
    pendingJsonImports.delete(key);
  }
  if (typeof msg.data !== "string" || msg.data.length > JSON_TRANSFER_PART_CHARS || msg.index >= MAX_JSON_TRANSFER_PARTS) {
    throw new Error("Invalid or oversized persona file transfer.");
  }
  const pieces = msg.index > 0 ? previous!.pieces : [];
  pieces.push(msg.data);
  if (msg.last) return pieces.join("");
  pendingJsonImports.set(key, {
    transferId: msg.transferId,
    pieces,
    timer: setTimeout(() => pendingJsonImports.delete(key), 60_000),
  });
  return null;
}

// ---------------------------------------------------------------------------
// Export helpers
// ---------------------------------------------------------------------------

function extractPortablePersonaFields(persona: PersonaDTO): PortablePersonaFields {
  const rec = persona as unknown as Record<string, unknown>;
  const rawMeta = persona.metadata && typeof persona.metadata === "object" ? persona.metadata : {};
  const extras: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rawMeta)) {
    if (
      k === "addons"
      || k === "attached_global_addons"
      || k === "avatar_crop_image_id"
      || k === "original_image_id"
      || k === "persona_studio"
    ) {
      continue;
    }
    extras[k] = JSON.parse(JSON.stringify(v));
  }
  return {
    name: persona.name || "Unnamed Persona",
    title: persona.title || "",
    description: persona.description || "",
    subjective_pronoun: typeof rec.subjective_pronoun === "string" ? rec.subjective_pronoun : "",
    objective_pronoun: typeof rec.objective_pronoun === "string" ? rec.objective_pronoun : "",
    possessive_pronoun: typeof rec.possessive_pronoun === "string" ? rec.possessive_pronoun : "",
    reflexive_pronoun: typeof rec.reflexive_pronoun === "string" ? rec.reflexive_pronoun : "",
    possessive_pronoun_standalone:
      typeof rec.possessive_pronoun_standalone === "string" ? rec.possessive_pronoun_standalone : "",
    folder: persona.folder || "",
    is_narrator: rec.is_narrator === true,
    metadataExtras: extras,
  };
}

async function readImageIntoMap(
  spindle: SpindleAPI,
  userId: string,
  imageId: string | null | undefined,
  images: Record<string, PortableImageAsset>,
  imageIdToKey: Map<string, string>,
  fallbackName: string,
): Promise<{ key: string | null; skipped: boolean }> {
  if (!imageId || typeof imageId !== "string") return { key: null, skipped: false };
  const cached = imageIdToKey.get(imageId);
  if (cached) return { key: cached, skipped: false };
  if (!spindle.permissions.has("images")) return { key: null, skipped: true };

  try {
    const [bytes, meta] = await Promise.all([
      spindle.images.readBinary(imageId, userId),
      spindle.images.get(imageId, userId).catch(() => null),
    ]);
    if (!bytes || bytes.length === 0) return { key: null, skipped: true };
    const mimeType = meta?.mime_type || undefined;
    const dataUrl = bytesToImageDataUrl(bytes, mimeType);
    const resolvedMime = dataUrl.slice(5, dataUrl.indexOf(";")) || "image/png";
    const key = `img_${imageIdToKey.size + 1}`;
    images[key] = {
      dataUrl,
      filename: meta?.original_filename || fallbackName,
      mimeType: resolvedMime,
    };
    imageIdToKey.set(imageId, key);
    return { key, skipped: false };
  } catch {
    return { key: null, skipped: true };
  }
}

export async function buildPortablePersonaBundle(
  spindle: SpindleAPI,
  userId: string,
  store: PersonaStudioUserStore,
  personaId: string,
  options: {
    includeImages: boolean;
    includeGalleryImages: boolean;
    includeStudioData: boolean;
  },
): Promise<{ bundle: PortablePersonaBundle; skippedImages: number }> {
  if (!spindle.permissions.has("personas")) {
    throw new Error('Grant the "personas" permission to export personas.');
  }
  const persona = await spindle.personas.get(personaId, userId);
  if (!persona) throw new Error("Persona not found.");

  const fields = extractPortablePersonaFields(persona);
  const images: Record<string, PortableImageAsset> = {};
  const imageIdToKey = new Map<string, string>();
  let skippedImages = 0;

  const trackImage = async (imageId: unknown, fallbackName: string): Promise<string | null> => {
    if (!options.includeImages || typeof imageId !== "string" || !imageId) return null;
    const res = await readImageIntoMap(spindle, userId, imageId, images, imageIdToKey, fallbackName);
    if (res.skipped) skippedImages += 1;
    return res.key;
  };

  // Base avatar (prefer crop if stored, fallback to base image_id)
  const rawMeta = persona.metadata && typeof persona.metadata === "object" ? persona.metadata : {};
  const baseImageId =
    typeof persona.image_id === "string" && persona.image_id
      ? persona.image_id
      : typeof rawMeta.avatar_crop_image_id === "string"
        ? rawMeta.avatar_crop_image_id
        : null;
  const baseAvatarImageKey = await trackImage(baseImageId, `${persona.name || "persona"}-avatar.png`);

  // Local add-ons
  const localAddons: PortablePersonaAddon[] = [];
  if (Array.isArray(rawMeta.addons)) {
    for (const rawItem of rawMeta.addons) {
      if (!rawItem || typeof rawItem !== "object") continue;
      const rec = rawItem as Record<string, unknown>;
      if (typeof rec.id !== "string" || !rec.id) continue;
      const avatarImageKey = await trackImage(rec.avatar_image_id, `addon-${rec.id}.png`);
      const avatarCropImageKey = await trackImage(rec.avatar_crop_image_id, `addon-${rec.id}-crop.png`);
      localAddons.push({
        id: rec.id,
        label: typeof rec.label === "string" && rec.label.trim() ? rec.label : rec.id,
        content: typeof rec.content === "string" ? rec.content : "",
        enabled: rec.enabled !== false,
        sort_order: typeof rec.sort_order === "number" ? rec.sort_order : localAddons.length,
        ...(rec.outlet_name === null || typeof rec.outlet_name === "string"
          ? { outlet_name: rec.outlet_name }
          : {}),
        ...(avatarImageKey ? { avatarImageKey } : {}),
        ...(avatarCropImageKey ? { avatarCropImageKey } : {}),
      });
    }
  }

  // Attached global add-ons (bundle full content so import works on any Lumiverse install!)
  const attachedGlobalAddons: PortableAttachedGlobalAddon[] = [];
  if (Array.isArray(rawMeta.attached_global_addons)) {
    let globalMap = new Map<string, GlobalAddonDTO>();
    try {
      const gList = await spindle.global_addons.list({ limit: 500, userId });
      globalMap = new Map(gList.data.map((g) => [g.id, g]));
    } catch {
      // Fallback to per-item get below
    }
    for (const rawRef of rawMeta.attached_global_addons) {
      if (!rawRef || typeof rawRef !== "object") continue;
      const rec = rawRef as Record<string, unknown>;
      if (typeof rec.id !== "string" || !rec.id) continue;
      let gAddon = globalMap.get(rec.id) ?? null;
      if (!gAddon) {
        gAddon = await spindle.global_addons.get(rec.id, userId).catch(() => null);
      }
      const avatarImageKey = await trackImage(rec.avatar_image_id, `global-addon-${rec.id}.png`);
      const avatarCropImageKey = await trackImage(rec.avatar_crop_image_id, `global-addon-${rec.id}-crop.png`);
      attachedGlobalAddons.push({
        originalId: rec.id,
        label: gAddon?.label || rec.id,
        content: gAddon?.content ?? "",
        enabled: rec.enabled !== false,
        sort_order: typeof gAddon?.sort_order === "number" ? gAddon.sort_order : attachedGlobalAddons.length,
        metadata: gAddon?.metadata && typeof gAddon.metadata === "object"
          ? (JSON.parse(JSON.stringify(gAddon.metadata)) as Record<string, unknown>)
          : {},
        ...(avatarImageKey ? { avatarImageKey } : {}),
        ...(avatarCropImageKey ? { avatarCropImageKey } : {}),
      });
    }
  }

  // Optional Persona Studio data
  let studioData: PortablePersonaStudioData | undefined;
  if (options.includeStudioData) {
    const pData = store.personas[personaId] ?? createEmptyPersonaData();
    const gallery: PortablePersonaStudioData["gallery"] = [];
    if (options.includeImages && options.includeGalleryImages) {
      for (const item of pData.gallery) {
        const key = await trackImage(item.imageId, `${item.title || "gallery"}.png`);
        if (!key) continue;
        gallery.push({
          id: item.id,
          imageKey: key,
          title: item.title,
          caption: item.caption,
          tags: [...item.tags],
          favorite: item.favorite,
          createdAt: item.createdAt,
        });
      }
    }

    const altAvatars: PortablePersonaStudioData["altAvatars"] = [];
    if (options.includeImages) {
      for (const alt of pData.altAvatars) {
        const key = await trackImage(alt.imageId, `${alt.label || "alt-avatar"}.png`);
        if (!key) continue;
        altAvatars.push({
          id: alt.id,
          imageKey: key,
          label: alt.label,
          createdAt: alt.createdAt,
        });
      }
    }

    const expressions: PortablePersonaStudioData["expressions"] = [];
    if (options.includeImages) {
      for (const expr of pData.expressions) {
        const key = await trackImage(expr.imageId, `${expr.label || "expression"}.png`);
        if (!key) continue;
        expressions.push({
          id: expr.id,
          imageKey: key,
          label: expr.label,
          ...(expr.displayName ? { displayName: expr.displayName } : {}),
          createdAt: expr.createdAt,
        });
      }
    }

    studioData = {
      gallery,
      altAvatars,
      defaultAltAvatarId:
        pData.defaultAltAvatarId && altAvatars.some((a) => a.id === pData.defaultAltAvatarId)
          ? pData.defaultAltAvatarId
          : null,
      expressions,
      expressionConfig: JSON.parse(JSON.stringify(pData.expressionConfig)),
      addonFolders: JSON.parse(JSON.stringify(pData.addonFolders)),
      addonFolderAssignments: { ...pData.addonFolderAssignments },
      regexRules: JSON.parse(JSON.stringify(pData.regexRules)),
      messageStyle: JSON.parse(JSON.stringify(pData.messageStyle)),
    };
  }

  return {
    bundle: {
      format: PERSONA_PORTABLE_FORMAT,
      version: PERSONA_PORTABLE_VERSION,
      exportedAt: Date.now(),
      persona: fields,
      localAddons,
      attachedGlobalAddons,
      baseAvatarImageKey,
      ...(studioData ? { studioData } : {}),
      images,
    },
    skippedImages,
  };
}

export async function buildPersonaExportPayload(
  spindle: SpindleAPI,
  userId: string,
  store: PersonaStudioUserStore,
  personaId: string,
  options: PersonaExportOptionsDTO,
): Promise<{
  filename: string;
  mimeType: string;
  json: string;
  summary: string;
}> {
  const { bundle, skippedImages } = await buildPortablePersonaBundle(spindle, userId, store, personaId, {
    includeImages: options.includeImages,
    includeGalleryImages: options.includeGalleryImages,
    includeStudioData: options.includeStudioData,
  });

  const payload =
    options.format === "lumiverse_persona"
      ? buildLumiversePersonaExportFromBundle(bundle)
      : buildCharacterCardFromBundle(bundle, {
          includeAddonsInDescription: options.includeAddonsInDescription,
        });

  const json = JSON.stringify(payload, null, 2);
  const filename = buildExportFilename(bundle.persona.name, options.format);
  const bits: string[] = [];
  if (bundle.localAddons.length > 0) bits.push(`${bundle.localAddons.length} local add-on(s)`);
  if (bundle.attachedGlobalAddons.length > 0) bits.push(`${bundle.attachedGlobalAddons.length} global add-on(s)`);
  if (bundle.studioData?.addonFolders.length) bits.push(`${bundle.studioData.addonFolders.length} folder(s)`);
  if (bundle.studioData?.regexRules.length) bits.push(`${bundle.studioData.regexRules.length} regex(es)`);
  const imgCount = Object.keys(bundle.images).length;
  if (imgCount > 0) bits.push(`${imgCount} image(s)`);
  if (skippedImages > 0) bits.push(`${skippedImages} image(s) skipped`);

  const summary =
    `Exported "${bundle.persona.name}"`
    + (bits.length > 0 ? ` (${bits.join(", ")})` : "")
    + ".";

  return {
    filename,
    mimeType: "application/json",
    json,
    summary,
  };
}

// ---------------------------------------------------------------------------
// Direct Persona <-> Character Library conversions
// ---------------------------------------------------------------------------

export async function exportPersonaToCharacterLibrary(
  spindle: SpindleAPI,
  userId: string,
  store: PersonaStudioUserStore,
  personaId: string,
  options: {
    includeAddonsInDescription: DescriptionAddonsMode;
    includeAvatar: boolean;
  },
): Promise<{ character: CharacterDTO; summary: string }> {
  if (!spindle.permissions.has("personas")) {
    throw new Error('Grant the "personas" permission to read personas.');
  }
  if (!spindle.permissions.has("characters")) {
    throw new Error('Grant the "characters" permission to save a persona as a character card.');
  }

  const { bundle } = await buildPortablePersonaBundle(spindle, userId, store, personaId, {
    includeImages: options.includeAvatar,
    includeGalleryImages: false,
    includeStudioData: true,
  });

  const description = buildCharacterDescriptionFromPersona(
    bundle.persona,
    bundle.localAddons,
    bundle.attachedGlobalAddons,
    options.includeAddonsInDescription,
  );
  const tags = ["persona", "persona-studio"];
  if (bundle.persona.folder.trim()) tags.push(bundle.persona.folder.trim());

  // Strip embedded images inside the character's extensions blob so the DB stays lightweight
  const lightBundle: PortablePersonaBundle = {
    ...bundle,
    baseAvatarImageKey: null,
    images: {},
    studioData: bundle.studioData
      ? { ...bundle.studioData, gallery: [], altAvatars: [], defaultAltAvatarId: null, expressions: [] }
      : undefined,
  };

  const created = await spindle.characters.create(
    {
      name: bundle.persona.name,
      description,
      tags,
      creator: "Persona Studio",
      creator_notes: `Converted from persona "${bundle.persona.name}" by Persona Studio.`,
      extensions: {
        persona_studio: lightBundle,
      },
    },
    userId,
  );

  let avatarCopied = false;
  if (options.includeAvatar && bundle.baseAvatarImageKey) {
    const asset = bundle.images[bundle.baseAvatarImageKey];
    const parsed = asset ? parseImageDataUrl(asset.dataUrl) : null;
    if (parsed && parsed.bytes.length > 0) {
      try {
        await spindle.characters.setAvatar(
          created.id,
          {
            data: parsed.bytes,
            filename: asset.filename || `${bundle.persona.name}.png`,
            mime_type: parsed.mimeType,
          },
          userId,
        );
        avatarCopied = true;
      } catch {
        // Keep character even if avatar upload fails
      }
    }
  }

  return {
    character: created,
    summary:
      `Saved "${created.name}" to your Character Library`
      + (avatarCopied ? " with avatar." : "."),
  };
}

function characterDtoToParsedCard(c: CharacterDTO): ParsedCardFields {
  return {
    name: c.name || "Imported Persona",
    description: c.description || "",
    personality: c.personality || "",
    scenario: c.scenario || "",
    first_mes: c.first_mes || "",
    mes_example: c.mes_example || "",
    creator_notes: c.creator_notes || "",
    system_prompt: c.system_prompt || "",
    post_history_instructions: c.post_history_instructions || "",
    alternate_greetings: Array.isArray(c.alternate_greetings) ? c.alternate_greetings : [],
    tags: Array.isArray(c.tags) ? c.tags : [],
    creator: c.creator || "",
  };
}

export async function listCharactersForImport(
  spindle: SpindleAPI,
  userId: string,
): Promise<CharacterSummaryForImport[]> {
  if (!spindle.permissions.has("characters")) {
    throw new Error('Grant the "characters" permission to browse character cards.');
  }
  const res = await spindle.characters.list({ limit: 200, userId });
  return res.data.map((c) => {
    const card = characterDtoToParsedCard(c);
    const preview = (c.description || c.personality || "").replace(/\s+/g, " ").trim().slice(0, 120);
    return {
      id: c.id,
      name: c.name || "Unnamed Character",
      tags: Array.isArray(c.tags) ? c.tags : [],
      hasAvatar: Boolean(c.image_id),
      descriptionPreview: preview,
      extraFields: getNonEmptyExtraCardFields(card).map((f) => f.label),
    };
  });
}

// ---------------------------------------------------------------------------
// Import handlers
// ---------------------------------------------------------------------------

async function uploadEmbeddedImages(
  spindle: SpindleAPI,
  userId: string,
  images: Record<string, PortableImageAsset>,
  enabled: boolean,
): Promise<{ uploaded: Map<string, string>; skipped: number }> {
  const uploaded = new Map<string, string>();
  const entries = Object.entries(images);
  if (entries.length === 0) return { uploaded, skipped: 0 };
  if (!enabled || !spindle.permissions.has("images")) {
    return { uploaded, skipped: entries.length };
  }
  let skipped = 0;
  for (const [key, asset] of entries) {
    try {
      const img = await spindle.images.uploadFromDataUrl(asset.dataUrl, {
        originalFilename: asset.filename || `${key}.png`,
        userId,
      });
      uploaded.set(key, img.id);
    } catch {
      skipped += 1;
    }
  }
  return { uploaded, skipped };
}

async function importPortableBundle(
  spindle: SpindleAPI,
  storeManager: PerUserStoreManager,
  userId: string,
  bundle: PortablePersonaBundle,
  options: {
    importImages: boolean;
    importStudioData: boolean;
    switchToImported: boolean;
  },
): Promise<{ persona: PersonaDTO; summary: string }> {
  const { uploaded, skipped: uploadSkipped } = await uploadEmbeddedImages(
    spindle,
    userId,
    bundle.images,
    options.importImages,
  );

  // Build fresh local add-ons & remap IDs
  const localAddonIdMap = new Map<string, string>();
  const nextLocalAddons: Array<Record<string, unknown>> = [];
  bundle.localAddons.forEach((addon, idx) => {
    const newId = `addon_${crypto.randomUUID().slice(0, 10)}`;
    localAddonIdMap.set(addon.id, newId);
    const avatarId = addon.avatarImageKey ? uploaded.get(addon.avatarImageKey) : undefined;
    const cropId = addon.avatarCropImageKey ? uploaded.get(addon.avatarCropImageKey) : undefined;
    nextLocalAddons.push({
      id: newId,
      label: addon.label,
      content: addon.content,
      enabled: addon.enabled,
      sort_order: typeof addon.sort_order === "number" ? addon.sort_order : idx,
      ...(addon.outlet_name !== undefined ? { outlet_name: addon.outlet_name } : {}),
      ...(avatarId ? { avatar_image_id: avatarId } : {}),
      ...(cropId ? { avatar_crop_image_id: cropId } : {}),
    });
  });

  // Match attached global add-ons against existing user global add-ons;
  // fall back to creating persona-local add-ons so nothing is ever lost!
  let existingGlobals: GlobalAddonDTO[] = [];
  try {
    const gRes = await spindle.global_addons.list({ limit: 500, userId });
    existingGlobals = gRes.data;
  } catch {
    existingGlobals = [];
  }

  const globalTargetMap = new Map<string, { kind: "local" | "global"; id: string }>();
  const nextAttachedGlobals: Array<Record<string, unknown>> = [];
  let linkedGlobalCount = 0;
  let convertedGlobalCount = 0;

  for (const g of bundle.attachedGlobalAddons) {
    const matched =
      existingGlobals.find((ex) => ex.id === g.originalId)
      ?? existingGlobals.find(
        (ex) =>
          ex.label.trim().toLowerCase() === g.label.trim().toLowerCase()
          && (ex.content ?? "") === (g.content ?? ""),
      );
    const avatarId = g.avatarImageKey ? uploaded.get(g.avatarImageKey) : undefined;
    const cropId = g.avatarCropImageKey ? uploaded.get(g.avatarCropImageKey) : undefined;

    if (matched) {
      nextAttachedGlobals.push({
        id: matched.id,
        enabled: g.enabled,
        ...(avatarId ? { avatar_image_id: avatarId } : {}),
        ...(cropId ? { avatar_crop_image_id: cropId } : {}),
      });
      globalTargetMap.set(g.originalId, { kind: "global", id: matched.id });
      linkedGlobalCount += 1;
    } else {
      const fallbackLocalId = `addon_${crypto.randomUUID().slice(0, 10)}`;
      nextLocalAddons.push({
        id: fallbackLocalId,
        label: g.label,
        content: g.content,
        enabled: g.enabled,
        sort_order: nextLocalAddons.length,
        ...(avatarId ? { avatar_image_id: avatarId } : {}),
        ...(cropId ? { avatar_crop_image_id: cropId } : {}),
      });
      globalTargetMap.set(g.originalId, { kind: "local", id: fallbackLocalId });
      convertedGlobalCount += 1;
    }
  }

  const metadata: Record<string, unknown> = {
    ...bundle.persona.metadataExtras,
    addons: nextLocalAddons,
    ...(nextAttachedGlobals.length > 0 ? { attached_global_addons: nextAttachedGlobals } : {}),
  };

  const createInput: PersonaCreateDTO = {
    name: bundle.persona.name,
    title: bundle.persona.title,
    description: bundle.persona.description,
    folder: bundle.persona.folder,
    is_default: false,
    metadata,
  };
  // Pass extended Lumiverse fields when present (safe on older hosts which ignore extra keys)
  const extInput = createInput as unknown as Record<string, unknown>;
  if (bundle.persona.subjective_pronoun) extInput.subjective_pronoun = bundle.persona.subjective_pronoun;
  if (bundle.persona.objective_pronoun) extInput.objective_pronoun = bundle.persona.objective_pronoun;
  if (bundle.persona.possessive_pronoun) extInput.possessive_pronoun = bundle.persona.possessive_pronoun;
  if (bundle.persona.reflexive_pronoun) extInput.reflexive_pronoun = bundle.persona.reflexive_pronoun;
  if (bundle.persona.possessive_pronoun_standalone) {
    extInput.possessive_pronoun_standalone = bundle.persona.possessive_pronoun_standalone;
  }
  if (bundle.persona.is_narrator) extInput.is_narrator = true;

  const created = await spindle.personas.create(createInput, userId);

  let skippedRegexes = 0;
  let baseAvatarAsAlt = false;
  let skippedStudioImages = 0;

  await storeManager.mutate(userId, (store) => {
    const baseData = options.importStudioData && bundle.studioData
      ? (() => {
          const remapped = remapImportedStudioData(
            bundle.studioData,
            uploaded,
            localAddonIdMap,
            globalTargetMap,
          );
          skippedRegexes = remapped.skippedRegexes;
          skippedStudioImages = remapped.skippedImages;
          return remapped.studioData;
        })()
      : createEmptyPersonaData();

    // Spindle's personas API has no setAvatar method, so preserve the imported base avatar
    // as a default alternate avatar so it shows right away in chat & Persona Studio!
    const baseUploadedId = bundle.baseAvatarImageKey ? uploaded.get(bundle.baseAvatarImageKey) : undefined;
    if (baseUploadedId) {
      const alreadyAlt = baseData.altAvatars.find((a) => a.imageId === baseUploadedId);
      if (alreadyAlt) {
        if (!baseData.defaultAltAvatarId) baseData.defaultAltAvatarId = alreadyAlt.id;
      } else {
        const altId = `alt_${crypto.randomUUID().slice(0, 10)}`;
        baseData.altAvatars.unshift({
          id: altId,
          imageId: baseUploadedId,
          label: "Imported Avatar",
          createdAt: Date.now(),
        });
        if (!baseData.defaultAltAvatarId) {
          baseData.defaultAltAvatarId = altId;
        }
      }
      baseAvatarAsAlt = true;
    }

    store.personas[created.id] = baseData;
  });

  if (options.switchToImported) {
    await spindle.personas.switchActive(created.id, userId).catch(() => {});
  }

  const notes: string[] = [];
  if (nextLocalAddons.length > 0) notes.push(`${nextLocalAddons.length} add-on(s)`);
  if (linkedGlobalCount > 0) notes.push(`${linkedGlobalCount} global add-on(s) linked`);
  if (convertedGlobalCount > 0) notes.push(`${convertedGlobalCount} global add-on(s) imported as local`);
  if (options.importStudioData && bundle.studioData) {
    if (bundle.studioData.addonFolders.length > 0) notes.push(`${bundle.studioData.addonFolders.length} folder(s)`);
    const savedRegexes = bundle.studioData.regexRules.length - skippedRegexes;
    if (savedRegexes > 0) notes.push(`${savedRegexes} regex(es)`);
    if (bundle.studioData.messageStyle.enabled) notes.push("message style");
  }
  if (uploaded.size > 0) notes.push(`${uploaded.size} image(s)`);
  if (baseAvatarAsAlt) notes.push("avatar set as default alt");
  if (uploadSkipped > 0 || skippedStudioImages > 0) {
    notes.push(`${Math.max(uploadSkipped, skippedStudioImages)} image(s) skipped`);
  }
  if (skippedRegexes > 0) notes.push(`${skippedRegexes} invalid regex(es) skipped`);

  return {
    persona: created,
    summary: `Imported "${created.name}"` + (notes.length > 0 ? ` (${notes.join(", ")})` : "") + ".",
  };
}

async function importRawLumiversePersona(
  spindle: SpindleAPI,
  userId: string,
  item: LumiversePersonaExportItem,
  switchToImported: boolean,
): Promise<{ persona: PersonaDTO; summary: string }> {
  const rawMeta = item.metadata && typeof item.metadata === "object" ? item.metadata : {};
  const sanitizedMeta: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rawMeta)) {
    if (k === "avatar_crop_image_id" || k === "original_image_id" || k === "persona_studio") continue;
    sanitizedMeta[k] = JSON.parse(JSON.stringify(v));
  }
  const createInput: PersonaCreateDTO = {
    name: item.name,
    title: item.title ?? "",
    description: item.description ?? "",
    folder: item.folder ?? "",
    is_default: false,
    metadata: sanitizedMeta,
  };
  const extInput = createInput as unknown as Record<string, unknown>;
  if (item.subjective_pronoun) extInput.subjective_pronoun = item.subjective_pronoun;
  if (item.objective_pronoun) extInput.objective_pronoun = item.objective_pronoun;
  if (item.possessive_pronoun) extInput.possessive_pronoun = item.possessive_pronoun;
  if (item.reflexive_pronoun) extInput.reflexive_pronoun = item.reflexive_pronoun;
  if (item.possessive_pronoun_standalone) {
    extInput.possessive_pronoun_standalone = item.possessive_pronoun_standalone;
  }
  if (item.is_narrator) extInput.is_narrator = true;

  const created = await spindle.personas.create(createInput, userId);
  if (switchToImported) {
    await spindle.personas.switchActive(created.id, userId).catch(() => {});
  }
  const addonCount = Array.isArray(sanitizedMeta.addons) ? sanitizedMeta.addons.length : 0;
  return {
    persona: created,
    summary: `Imported "${created.name}"` + (addonCount > 0 ? ` (${addonCount} local add-on(s))` : "") + ".",
  };
}

async function importFromParsedCard(
  spindle: SpindleAPI,
  storeManager: PerUserStoreManager,
  userId: string,
  card: ParsedCardFields,
  options: {
    cardFieldMode: CardFieldImportMode;
    switchToImported: boolean;
    avatarImageId?: string | null;
  },
): Promise<{ persona: PersonaDTO; summary: string }> {
  const converted = buildPersonaFromCharacterCard(card, options.cardFieldMode);
  const metadata: Record<string, unknown> = {};
  if (converted.localAddons.length > 0) {
    metadata.addons = converted.localAddons;
  }
  const created = await spindle.personas.create(
    {
      name: converted.name,
      title: "",
      description: converted.description,
      is_default: false,
      metadata,
    },
    userId,
  );

  let copiedAvatar = false;
  if (options.avatarImageId && spindle.permissions.has("images")) {
    try {
      const [bytes, meta] = await Promise.all([
        spindle.images.readBinary(options.avatarImageId, userId),
        spindle.images.get(options.avatarImageId, userId).catch(() => null),
      ]);
      if (bytes && bytes.length > 0) {
        const dataUrl = bytesToImageDataUrl(bytes, meta?.mime_type || undefined);
        const uploaded = await spindle.images.uploadFromDataUrl(dataUrl, {
          originalFilename: meta?.original_filename || `${converted.name}-avatar.png`,
          userId,
        });
        await storeManager.mutate(userId, (s) => {
          const data = createEmptyPersonaData();
          const altId = `alt_${crypto.randomUUID().slice(0, 10)}`;
          data.altAvatars.push({
            id: altId,
            imageId: uploaded.id,
            label: "Character Avatar",
            createdAt: Date.now(),
          });
          data.defaultAltAvatarId = altId;
          s.personas[created.id] = data;
        });
        copiedAvatar = true;
      }
    } catch {
      // Ignore avatar copy failure; persona text is already imported
    }
  }

  if (options.switchToImported) {
    await spindle.personas.switchActive(created.id, userId).catch(() => {});
  }

  const bits: string[] = [];
  if (converted.localAddons.length > 0) {
    bits.push(`${converted.localAddons.length} card field(s) saved as add-ons`);
  } else if (getNonEmptyExtraCardFields(card).length > 0) {
    bits.push("card fields merged into Description");
  }
  if (copiedAvatar) bits.push("avatar set as default alt");

  return {
    persona: created,
    summary: `Converted card "${created.name}" to persona` + (bits.length > 0 ? ` (${bits.join(", ")})` : "") + ".",
  };
}

export async function importPersonaJsonText(
  spindle: SpindleAPI,
  storeManager: PerUserStoreManager,
  userId: string,
  jsonText: string,
  options: {
    cardFieldMode: CardFieldImportMode;
    importImages: boolean;
    importStudioData: boolean;
    switchToImported: boolean;
  },
): Promise<{ createdPersonaIds: string[]; summary: string }> {
  if (!spindle.permissions.has("personas")) {
    throw new Error('Grant the "personas" permission to import personas.');
  }
  const parsed = parseImportedPersonaFile(jsonText);
  const createdIds: string[] = [];
  const summaries: string[] = [];

  for (let i = 0; i < parsed.entries.length; i += 1) {
    const entry = parsed.entries[i];
    const shouldSwitch = options.switchToImported && i === parsed.entries.length - 1;
    if (entry.kind === "bundle" && entry.bundle) {
      const res = await importPortableBundle(spindle, storeManager, userId, entry.bundle, {
        importImages: options.importImages,
        importStudioData: options.importStudioData,
        switchToImported: shouldSwitch,
      });
      createdIds.push(res.persona.id);
      summaries.push(res.summary);
    } else if (entry.kind === "lumiverse_raw" && entry.lumiverseRaw) {
      const res = await importRawLumiversePersona(spindle, userId, entry.lumiverseRaw, shouldSwitch);
      createdIds.push(res.persona.id);
      summaries.push(res.summary);
    } else if (entry.kind === "character_card" && entry.card) {
      const res = await importFromParsedCard(spindle, storeManager, userId, entry.card, {
        cardFieldMode: options.cardFieldMode,
        switchToImported: shouldSwitch,
      });
      createdIds.push(res.persona.id);
      summaries.push(res.summary);
    }
  }

  return {
    createdPersonaIds: createdIds,
    summary:
      summaries.length === 1
        ? summaries[0]
        : `Imported ${createdIds.length} personas from ${parsed.formatLabel}.`,
  };
}

export async function importPersonaFromCharacterLibrary(
  spindle: SpindleAPI,
  storeManager: PerUserStoreManager,
  userId: string,
  characterId: string,
  options: {
    cardFieldMode: CardFieldImportMode;
    importAvatar: boolean;
    switchToImported: boolean;
  },
): Promise<{ createdPersonaId: string; summary: string }> {
  if (!spindle.permissions.has("personas")) {
    throw new Error('Grant the "personas" permission to create personas.');
  }
  if (!spindle.permissions.has("characters")) {
    throw new Error('Grant the "characters" permission to read character cards.');
  }
  const character = await spindle.characters.get(characterId, userId);
  if (!character) throw new Error("Character card not found.");

  // If this character was originally exported from Persona Studio, restore its embedded studio bundle!
  const ext = character.extensions && typeof character.extensions === "object"
    ? (character.extensions as Record<string, unknown>)
    : {};
  if (ext.persona_studio) {
    try {
      const parsed = parseImportedPersonaFile(
        JSON.stringify({ spec: "chara_card_v2", spec_version: "2.0", data: { ...character, extensions: ext } }),
      );
      if (parsed.entries[0]?.kind === "bundle" && parsed.entries[0].bundle) {
        const res = await importPortableBundle(spindle, storeManager, userId, parsed.entries[0].bundle, {
          importImages: false,
          importStudioData: true,
          switchToImported: options.switchToImported,
        });
        // Copy live character avatar as default alt avatar if requested
        if (options.importAvatar && character.image_id && spindle.permissions.has("images")) {
          try {
            const [bytes, meta] = await Promise.all([
              spindle.images.readBinary(character.image_id, userId),
              spindle.images.get(character.image_id, userId).catch(() => null),
            ]);
            if (bytes && bytes.length > 0) {
              const dataUrl = bytesToImageDataUrl(bytes, meta?.mime_type || undefined);
              const uploaded = await spindle.images.uploadFromDataUrl(dataUrl, {
                originalFilename: meta?.original_filename || `${res.persona.name}-avatar.png`,
                userId,
              });
              await storeManager.mutate(userId, (s) => {
                const data = s.personas[res.persona.id] ?? createEmptyPersonaData();
                const altId = `alt_${crypto.randomUUID().slice(0, 10)}`;
                data.altAvatars.unshift({
                  id: altId,
                  imageId: uploaded.id,
                  label: "Character Avatar",
                  createdAt: Date.now(),
                });
                data.defaultAltAvatarId = altId;
                s.personas[res.persona.id] = data;
              });
            }
          } catch {
            // Keep imported persona even if avatar copy fails
          }
        }
        return { createdPersonaId: res.persona.id, summary: res.summary };
      }
    } catch {
      // Fall through to plain character card conversion
    }
  }

  const card = characterDtoToParsedCard(character);
  const res = await importFromParsedCard(spindle, storeManager, userId, card, {
    cardFieldMode: options.cardFieldMode,
    switchToImported: options.switchToImported,
    avatarImageId: options.importAvatar ? character.image_id : null,
  });
  return { createdPersonaId: res.persona.id, summary: res.summary };
}
