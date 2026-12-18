import type {
  RegexScriptCreateDTO,
  RegexScriptDTO,
  RegexScriptUpdateDTO,
  SpindleAPI,
} from "lumiverse-spindle-types";
import {
  getOrCreatePersonaData,
  type LibraryRegexSummary,
  type PersonaRegexRule,
  type PersonaStudioUserStore,
} from "../shared/types";

export const MANAGED_FLAG_KEY = "persona_studio_managed";
export const MANAGED_PERSONA_KEY = "persona_studio_persona_id";
export const MANAGED_RULE_KEY = "persona_studio_rule_id";

export function isManagedPersonaStudioScript(script: RegexScriptDTO): boolean {
  return Boolean(
    script.metadata
    && script.metadata[MANAGED_FLAG_KEY] === true
    && typeof script.metadata[MANAGED_PERSONA_KEY] === "string"
    && typeof script.metadata[MANAGED_RULE_KEY] === "string",
  );
}

export function buildManagedRegexFolderName(personaName?: string | null): string {
  const trimmed = (personaName ?? "").trim();
  return trimmed ? `Persona: ${trimmed}` : "Persona Studio";
}

function buildCreateDtoFromRule(
  rule: PersonaRegexRule,
  chatId: string,
  personaId: string,
  personaName?: string | null,
): RegexScriptCreateDTO {
  return {
    name: rule.name,
    find_regex: rule.findRegex,
    replace_string: rule.replaceString,
    flags: rule.flags ?? "g",
    placement: rule.placement.length > 0 ? [...rule.placement] as RegexScriptCreateDTO["placement"] : ["user_input", "ai_output"],
    scope: "chat",
    scope_id: chatId,
    target: (rule.target || "display") as RegexScriptCreateDTO["target"],
    min_depth: rule.minDepth,
    max_depth: rule.maxDepth,
    trim_strings: [...rule.trimStrings],
    run_on_edit: Boolean(rule.runOnEdit),
    substitute_macros: rule.substituteMacros || "none",
    disabled: false,
    sort_order: rule.sortOrder,
    description: rule.description || `Managed by Persona Studio (${personaName || personaId})`,
    folder: rule.folder?.trim() || buildManagedRegexFolderName(personaName),
    metadata: {
      [MANAGED_FLAG_KEY]: true,
      [MANAGED_PERSONA_KEY]: personaId,
      [MANAGED_RULE_KEY]: rule.id,
    },
  };
}

function needsScriptUpdate(existing: RegexScriptDTO, desired: RegexScriptCreateDTO): boolean {
  return (
    existing.name !== desired.name
    || existing.find_regex !== desired.find_regex
    || existing.replace_string !== (desired.replace_string ?? "")
    || existing.flags !== (desired.flags ?? "g")
    || [existing.target].flat().join(",") !== [desired.target ?? "display"].flat().join(",")
    || existing.min_depth !== (desired.min_depth ?? null)
    || existing.max_depth !== (desired.max_depth ?? null)
    || existing.run_on_edit !== Boolean(desired.run_on_edit)
    || existing.substitute_macros !== (desired.substitute_macros ?? "none")
    || existing.disabled !== Boolean(desired.disabled)
    || existing.sort_order !== (desired.sort_order ?? 0)
    || existing.description !== (desired.description ?? "")
    || existing.folder !== (desired.folder ?? "")
    || JSON.stringify(existing.placement) !== JSON.stringify(desired.placement ?? [])
    || JSON.stringify(existing.trim_strings) !== JSON.stringify(desired.trim_strings ?? [])
  );
}

export interface SyncRegexResult {
  syncedCount: number;
  created: number;
  updated: number;
  deleted: number;
  skipped: boolean;
}

/**
 * Reconciles Persona Studio's extension-owned `scope: "chat"` regex scripts for `(userId, chatId)`.
 *
 * Security & Ownership Guarantees:
 * - Uses ONLY `"regex_scripts"` permission (never requires `"regex_scripts_unrestricted"`).
 * - Only updates or deletes rows where `can_mutate === true` AND `metadata.persona_studio_managed === true`.
 * - Never touches user-owned or other extensions' regex scripts.
 */
export async function syncPersonaRegexesForChat(
  spindle: SpindleAPI,
  params: {
    userId: string;
    chatId: string | null;
    activePersonaId: string | null;
    activePersonaName?: string | null;
    store: PersonaStudioUserStore;
  },
): Promise<SyncRegexResult> {
  if (!params.chatId || !spindle.permissions.has("regex_scripts")) {
    return { syncedCount: 0, created: 0, updated: 0, deleted: 0, skipped: true };
  }

  const listRes = await spindle.regex_scripts.list({
    scope: "chat",
    scopeId: params.chatId,
    limit: 500,
    userId: params.userId,
  });

  // Only consider scripts owned by Persona Studio and explicitly mutable
  const managedExisting = listRes.data.filter(
    (s) => s.can_mutate && isManagedPersonaStudioScript(s),
  );

  const desiredRules: PersonaRegexRule[] = params.activePersonaId
    ? (params.store.personas[params.activePersonaId]?.regexRules ?? []).filter(
        (r) => !r.disabled && r.findRegex.trim().length > 0,
      )
    : [];

  const desiredByRuleKey = new Map<string, PersonaRegexRule>();
  if (params.activePersonaId) {
    for (const rule of desiredRules) {
      desiredByRuleKey.set(`${params.activePersonaId}::${rule.id}`, rule);
    }
  }

  const matchedKeys = new Set<string>();
  let created = 0;
  let updated = 0;
  let deleted = 0;

  for (const existing of managedExisting) {
    const pId = String(existing.metadata[MANAGED_PERSONA_KEY] ?? "");
    const rId = String(existing.metadata[MANAGED_RULE_KEY] ?? "");
    const compositeKey = `${pId}::${rId}`;
    const desiredRule = desiredByRuleKey.get(compositeKey);

    if (!desiredRule || !params.activePersonaId || matchedKeys.has(compositeKey)) {
      await spindle.regex_scripts.delete(existing.id, params.userId);
      deleted += 1;
      continue;
    }

    matchedKeys.add(compositeKey);
    const dto = buildCreateDtoFromRule(
      desiredRule,
      params.chatId,
      params.activePersonaId,
      params.activePersonaName,
    );
    if (needsScriptUpdate(existing, dto)) {
      const updatePatch: RegexScriptUpdateDTO = {
        name: dto.name,
        find_regex: dto.find_regex,
        replace_string: dto.replace_string,
        flags: dto.flags,
        placement: dto.placement,
        target: dto.target,
        min_depth: dto.min_depth,
        max_depth: dto.max_depth,
        trim_strings: dto.trim_strings,
        run_on_edit: dto.run_on_edit,
        substitute_macros: dto.substitute_macros,
        disabled: dto.disabled,
        sort_order: dto.sort_order,
        description: dto.description,
        folder: dto.folder,
        metadata: dto.metadata,
      };
      await spindle.regex_scripts.update(existing.id, updatePatch, params.userId);
      updated += 1;
    }
  }

  if (params.activePersonaId) {
    for (const rule of desiredRules) {
      const compositeKey = `${params.activePersonaId}::${rule.id}`;
      if (matchedKeys.has(compositeKey)) continue;
      const dto = buildCreateDtoFromRule(
        rule,
        params.chatId,
        params.activePersonaId,
        params.activePersonaName,
      );
      await spindle.regex_scripts.create(dto, params.userId);
      created += 1;
    }
  }

  return {
    syncedCount: desiredRules.length,
    created,
    updated,
    deleted,
    skipped: false,
  };
}

/**
 * Lists user's existing regex scripts (read-only) so they can import a copy
 * into any persona's dedicated rule list without mutating the original script.
 */
export async function listLibraryRegexes(
  spindle: SpindleAPI,
  userId: string,
): Promise<LibraryRegexSummary[]> {
  if (!spindle.permissions.has("regex_scripts")) return [];
  const res = await spindle.regex_scripts.list({ limit: 250, userId });
  return res.data.map((s) => ({
    id: s.id,
    name: s.name,
    findRegex: s.find_regex,
    replaceString: s.replace_string,
    flags: s.flags,
    scope: s.scope,
    target: s.target,
    placement: [...s.placement],
    folder: s.folder,
    description: s.description,
    canMutate: s.can_mutate,
    managedByPersonaStudio: isManagedPersonaStudioScript(s),
  }));
}

/**
 * Imports a copy of an existing library regex script into a persona's dedicated rules.
 * Never modifies or deletes the original library script.
 */
export async function createRuleFromLibraryScript(
  spindle: SpindleAPI,
  userId: string,
  personaId: string,
  sourceScriptId: string,
  store: PersonaStudioUserStore,
): Promise<PersonaRegexRule> {
  const source = await spindle.regex_scripts.get(sourceScriptId, userId);
  if (!source) {
    throw new Error(`Regex script "${sourceScriptId}" not found.`);
  }
  const now = Date.now();
  const data = getOrCreatePersonaData(store, personaId);
  const rule: PersonaRegexRule = {
    id: `prx_${crypto.randomUUID().slice(0, 10)}`,
    name: source.name,
    findRegex: source.find_regex,
    replaceString: source.replace_string,
    flags: source.flags ?? "g",
    placement: source.placement.length > 0 ? [...source.placement] : ["user_input", "ai_output"],
    target: source.target || "display",
    minDepth: source.min_depth,
    maxDepth: source.max_depth,
    trimStrings: [...source.trim_strings],
    runOnEdit: Boolean(source.run_on_edit),
    substituteMacros: source.substitute_macros || "none",
    disabled: false,
    sortOrder: data.regexRules.length,
    description: source.description || `Imported copy from "${source.name}"`,
    sourceScriptId: source.id,
    createdAt: now,
    updatedAt: now,
  };
  data.regexRules.push(rule);
  return rule;
}
