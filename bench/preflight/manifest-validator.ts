import { existsSync, realpathSync } from "node:fs";
import { resolve, sep } from "node:path";
import {
  ALL_CAPABILITIES,
  ALL_PERMISSIONS,
  isValidCapability,
  isValidPermission,
  validateIdentifier,
  type SpindleCapability,
  type SpindleManifest,
  type SpindlePermission,
} from "lumiverse-spindle-types";

export const PRIVILEGED_PERMISSIONS: ReadonlySet<string> = new Set([
  "screen_capture",
  "screen_recording",
  "system_audio",
  "app_manipulation",
  "cors_proxy",
  "generation",
  "interceptor",
  "context_handler",
  "macro_interceptor",
  "characters",
  "chats",
  "world_books",
  "presets",
  "regex_scripts",
  "regex_scripts_unrestricted",
  "databanks",
  "personas",
  "push_notification",
  "image_gen",
  "images",
  "web_search",
  "unsafe_eval",
  "final_response",
  "native_execution",
  "providers.embedding.register",
  "providers.tts.register",
  "providers.stt.register",
  "providers.sidecar.register",
  "mcp_servers",
  "mcp_servers.create",
]);

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

export interface ManifestValidationReport {
  valid: boolean;
  errors: string[];
  warnings: string[];
  manifest?: SpindleManifest;
  privilegedPermissions: string[];
  freeGrantPermissions: string[];
  declaredCapabilities: SpindleCapability[];
}

export function resolveWithin(base: string, requestedPath: string, label: string): string {
  if (!requestedPath || typeof requestedPath !== "string" || requestedPath.trim().length === 0) {
    throw new Error(`Empty path in ${label}`);
  }
  const baseAbs = resolve(base);
  const resolved = resolve(baseAbs, requestedPath);
  const inside = resolved === baseAbs || resolved.startsWith(`${baseAbs}${sep}`);
  if (!inside) {
    throw new Error(`Path traversal detected in ${label}: ${requestedPath}`);
  }
  if (existsSync(baseAbs) && existsSync(resolved)) {
    const realBase = realpathSync(baseAbs);
    const realTarget = realpathSync(resolved);
    if (realTarget !== realBase && !realTarget.startsWith(`${realBase}${sep}`)) {
      throw new Error(`Symlink escapes repository boundary in ${label}: ${requestedPath}`);
    }
  }
  return resolved;
}

export function normalizeSpindleHttpsUrl(
  rawUrl: unknown,
  fieldName: string,
  options?: { required?: boolean },
): string {
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed) {
    if (options?.required) {
      throw new Error(`Missing ${fieldName} in spindle.json`);
    }
    return "";
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid ${fieldName} URL in spindle.json: "${trimmed}"`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`${fieldName} URL must use https:// (got "${parsed.protocol}")`);
  }
  return parsed.toString();
}

export function validateManifestObject(
  raw: unknown,
  options?: { repoDir?: string },
): ManifestValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const privilegedPermissions: string[] = [];
  const freeGrantPermissions: string[] = [];
  const declaredCapabilities: SpindleCapability[] = [];

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      valid: false,
      errors: ["spindle.json root must be a JSON object"],
      warnings,
      privilegedPermissions,
      freeGrantPermissions,
      declaredCapabilities,
    };
  }

  const obj = raw as Record<string, unknown>;

  // Required string fields
  if (typeof obj.identifier !== "string" || !validateIdentifier(obj.identifier)) {
    errors.push(
      `Invalid identifier "${String(obj.identifier ?? "")}". Must match /^[a-z][a-z0-9_]*$/`,
    );
  }

  if (typeof obj.version !== "string" || obj.version.trim().length === 0) {
    errors.push("Missing version in spindle.json");
  } else if (!SEMVER_RE.test(obj.version.trim())) {
    errors.push(`Invalid semver version "${obj.version}" in spindle.json`);
  }

  if (typeof obj.name !== "string" || obj.name.trim().length === 0) {
    errors.push("Missing name in spindle.json");
  }

  if (typeof obj.author !== "string" || obj.author.trim().length === 0) {
    errors.push("Missing author in spindle.json");
  }

  try {
    normalizeSpindleHttpsUrl(obj.github, "github", { required: true });
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  try {
    const homepage = normalizeSpindleHttpsUrl(obj.homepage, "homepage", { required: false });
    if (!homepage) {
      warnings.push('Missing "homepage" URL in spindle.json (docs mark it required; runtime allows empty)');
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  if (obj.minimum_lumiverse_version !== undefined) {
    if (
      typeof obj.minimum_lumiverse_version !== "string"
      || !SEMVER_RE.test(obj.minimum_lumiverse_version.trim())
    ) {
      errors.push(
        `Invalid minimum_lumiverse_version "${String(obj.minimum_lumiverse_version)}" (expected semver)`,
      );
    }
  }

  // Permissions
  const seenPermissions = new Set<string>();
  if (!Array.isArray(obj.permissions)) {
    errors.push('Missing or non-array "permissions" field in spindle.json (may be [])');
  } else {
    for (const perm of obj.permissions) {
      if (typeof perm !== "string" || !isValidPermission(perm)) {
        errors.push(
          `Unknown permission "${String(perm)}" in spindle.json. Valid permissions: ${ALL_PERMISSIONS.join(", ")}`,
        );
        continue;
      }
      if (seenPermissions.has(perm)) {
        warnings.push(`Duplicate permission "${perm}" in spindle.json`);
        continue;
      }
      seenPermissions.add(perm);
      if (PRIVILEGED_PERMISSIONS.has(perm)) {
        privilegedPermissions.push(perm);
      } else {
        freeGrantPermissions.push(perm);
      }
    }

    // Additive permission dependency rules
    if (seenPermissions.has("regex_scripts_unrestricted") && !seenPermissions.has("regex_scripts")) {
      errors.push('Permission "regex_scripts_unrestricted" requires "regex_scripts" to also be declared');
    }
    if (seenPermissions.has("generation_parameters") && !seenPermissions.has("interceptor")) {
      warnings.push('Permission "generation_parameters" has no effect without "interceptor"');
    }
    if (seenPermissions.has("mcp_servers.create") && !seenPermissions.has("mcp_servers")) {
      errors.push('Permission "mcp_servers.create" requires "mcp_servers" to also be declared');
    }
  }

  // Requested capabilities
  if (obj.requested_capabilities !== undefined) {
    if (!Array.isArray(obj.requested_capabilities)) {
      errors.push('"requested_capabilities" must be an array of strings if specified');
    } else {
      const seenCaps = new Set<SpindleCapability>();
      for (const cap of obj.requested_capabilities) {
        if (typeof cap !== "string" || !isValidCapability(cap)) {
          errors.push(
            `Unknown requested_capability "${String(cap)}" (Lumiverse silently ignores invalid entries). Valid capabilities: ${ALL_CAPABILITIES.join(", ")}`,
          );
          continue;
        }
        if (!seenCaps.has(cap)) {
          seenCaps.add(cap);
          declaredCapabilities.push(cap);
        }
      }
    }
  }

  // Interceptor timeout
  if (obj.interceptorTimeoutMs !== undefined) {
    if (typeof obj.interceptorTimeoutMs !== "number" || !Number.isFinite(obj.interceptorTimeoutMs)) {
      errors.push('"interceptorTimeoutMs" must be a finite number');
    } else {
      if (obj.interceptorTimeoutMs < 1000 || obj.interceptorTimeoutMs > 300_000) {
        errors.push(
          `"interceptorTimeoutMs" (${obj.interceptorTimeoutMs}) must be within [1000, 300000] ms`,
        );
      }
      if (!seenPermissions.has("interceptor")) {
        warnings.push('"interceptorTimeoutMs" is set in spindle.json, but "interceptor" is not in permissions');
      }
    }
  }

  // Path containment checks
  const repoDir = options?.repoDir;
  const entryFields = ["entry_backend", "entry_frontend", "entry_frontend_widget", "frontend_assets_dir"] as const;
  for (const field of entryFields) {
    const val = obj[field];
    if (val === undefined) continue;
    if (typeof val !== "string" || val.trim().length === 0) {
      errors.push(`"${field}" must be a non-empty relative path string`);
      continue;
    }
    if (repoDir) {
      try {
        resolveWithin(repoDir, val, field);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    } else if (val.startsWith("/") || val.includes("..")) {
      errors.push(`Unsafe path in "${field}": ${val}`);
    }
  }

  // Native runners require native_execution
  if (obj.native_runners !== undefined) {
    if (!seenPermissions.has("native_execution")) {
      errors.push('"native_runners" declared without "native_execution" permission');
    }
    if (typeof obj.native_runners !== "object" || obj.native_runners === null || Array.isArray(obj.native_runners)) {
      errors.push('"native_runners" must be an object mapping runner IDs to dist paths');
    } else if (repoDir) {
      for (const [runnerId, runnerPath] of Object.entries(obj.native_runners as Record<string, unknown>)) {
        if (typeof runnerPath !== "string") {
          errors.push(`native_runners["${runnerId}"] must be a path string`);
          continue;
        }
        try {
          resolveWithin(repoDir, runnerPath, `native_runners.${runnerId}`);
        } catch (err) {
          errors.push(err instanceof Error ? err.message : String(err));
        }
      }
    }
  }

  // Storage seed files
  if (obj.storage_seed_files !== undefined) {
    if (!Array.isArray(obj.storage_seed_files)) {
      errors.push('"storage_seed_files" must be an array');
    } else {
      obj.storage_seed_files.forEach((seed, idx) => {
        if (!seed || typeof seed !== "object" || Array.isArray(seed)) {
          errors.push(`storage_seed_files[${idx}] must be an object`);
          return;
        }
        const s = seed as Record<string, unknown>;
        if (typeof s.from !== "string" || s.from.trim().length === 0) {
          errors.push(`storage_seed_files[${idx}].from must be a non-empty string`);
          return;
        }
        const to = typeof s.to === "string" && s.to.trim().length > 0 ? s.to.trim() : s.from.trim();
        if (repoDir) {
          try {
            const resolvedFrom = resolveWithin(repoDir, s.from.trim(), `storage_seed_files[${idx}].from`);
            if (s.required === true && !existsSync(resolvedFrom)) {
              errors.push(`Required storage seed file missing: ${s.from}`);
            }
            resolveWithin(resolve(repoDir, ".__virtual_storage__"), to, `storage_seed_files[${idx}].to`);
          } catch (err) {
            errors.push(err instanceof Error ? err.message : String(err));
          }
        } else if (s.from.includes("..") || to.includes("..")) {
          errors.push(`Path traversal in storage_seed_files[${idx}]`);
        }
      });
    }
  }

  // Ensure at least one entry exists on disk if repoDir is provided
  if (repoDir) {
    const backendEntry = typeof obj.entry_backend === "string" ? obj.entry_backend : "dist/backend.js";
    const frontendEntry = typeof obj.entry_frontend === "string" ? obj.entry_frontend : "dist/frontend.js";
    const hasSrcBackend = existsSync(resolve(repoDir, "src/backend.ts"));
    const hasSrcFrontend = existsSync(resolve(repoDir, "src/frontend.ts"));
    const hasDistBackend = existsSync(resolve(repoDir, backendEntry));
    const hasDistFrontend = existsSync(resolve(repoDir, frontendEntry));
    if (!hasSrcBackend && !hasSrcFrontend && !hasDistBackend && !hasDistFrontend) {
      errors.push("Extension must have at least one backend or frontend entry (src/ or dist/)");
    }
  }

  const valid = errors.length === 0;
  return {
    valid,
    errors,
    warnings,
    manifest: valid ? (obj as unknown as SpindleManifest) : undefined,
    privilegedPermissions,
    freeGrantPermissions,
    declaredCapabilities,
  };
}

export async function validateManifestFile(repoDir: string): Promise<ManifestValidationReport> {
  const candidates = ["spindle.json", "spindlefile", "spindlefile.json"].map((f) => resolve(repoDir, f));
  let manifestPath: string | undefined;
  for (const p of candidates) {
    if (existsSync(p)) {
      manifestPath = p;
      break;
    }
  }
  if (!manifestPath) {
    return {
      valid: false,
      errors: [`No spindle.json manifest found in ${repoDir}`],
      warnings: [],
      privilegedPermissions: [],
      freeGrantPermissions: [],
      declaredCapabilities: [],
    };
  }
  try {
    const raw = JSON.parse(await Bun.file(manifestPath).text());
    return validateManifestObject(raw, { repoDir });
  } catch (err) {
    return {
      valid: false,
      errors: [`Failed to parse manifest JSON (${manifestPath}): ${err instanceof Error ? err.message : String(err)}`],
      warnings: [],
      privilegedPermissions: [],
      freeGrantPermissions: [],
      declaredCapabilities: [],
    };
  }
}

export function isValidPermissionName(value: string): value is SpindlePermission {
  return isValidPermission(value);
}
