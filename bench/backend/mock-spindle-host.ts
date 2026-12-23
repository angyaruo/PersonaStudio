import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, readFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import {
  PERMISSION_DENIED_PREFIX,
  SPINDLE_HOST_CAPABILITIES,
  type CharacterDTO,
  type ChatDTO,
  type ChatMessageDTO,
  type ConnectionProfileDTO,
  type CouncilMemberContext,
  type GlobalAddonDTO,
  type GlobalAddonUpdateDTO,
  type ImageDTO,
  type ImageListOptionsDTO,
  type ImageUploadDTO,
  type ImageUploadFromDataUrlOptionsDTO,
  type InterceptorContextDTO,
  type InterceptorMatchDTO,
  type InterceptorRegistrationMatchOptions,
  type InterceptorRegistrationOptions,
  type InterceptorResultDTO,
  type LlmMessageDTO,
  type LumiaItemDTO,
  type MacroDefinitionDTO,
  type MacroInvocationContextDTO,
  type MessageContentProcessorCtxDTO,
  type MessageContentProcessorResultDTO,
  type PermissionChangedDetail,
  type PermissionDeniedDetail,
  type PersonaCreateDTO,
  type PersonaDTO,
  type PersonaUpdateDTO,
  type RegexScriptCreateDTO,
  type RegexScriptDTO,
  type RegexScriptListOptionsDTO,
  type RegexScriptUpdateDTO,
  type SharedRpcEndpointPolicyDTO,
  type SharedRpcRequestContextDTO,
  type SpindleAPI,
  type SpindleHostDescriptorV1,
  type SpindleManifest,
  type ToolInvocationPayloadDTO,
  type ToolRegistrationDTO,
  type WorldBookDTO,
} from "lumiverse-spindle-types";
import { PRIVILEGED_PERMISSIONS, resolveWithin } from "../preflight/manifest-validator";
import { installBackendRuntimeSandbox } from "./sandbox-guard";
import { cloneIpcPayload } from "./serialization";

export class UndeclaredPermissionError extends Error {
  readonly permission: string;
  readonly operation: string;

  constructor(permission: string, operation: string) {
    super(
      `Permission "${permission}" used by ${operation} is NOT declared in spindle.json.permissions`,
    );
    this.name = "UndeclaredPermissionError";
    this.permission = permission;
    this.operation = operation;
  }
}

export class BroadcastSafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BroadcastSafetyError";
  }
}

export interface SpindleBackendBenchOptions {
  manifest: SpindleManifest;
  repoDir?: string;
  installScope?: "operator" | "user";
  ownerUserId?: string;
  /** Default: "all_declared". Use "non_privileged" or "none" for cold-start permission tests. */
  initialGrantMode?: "all_declared" | "non_privileged" | "none";
  initialGrantedPermissions?: string[];
  /** Fail if extension checks or invokes a permission not declared in spindle.json (default: true). */
  strictManifestPermissions?: boolean;
  /** Fail if operator-scoped extension calls sendToFrontend(payload) without userId inside a user message handler (default: true). */
  strictUserRouting?: boolean;
  /** Simulated user roles by userId. */
  userRoles?: Record<string, "operator" | "admin" | "user">;
  /** Simulated active visible sessions by userId. */
  userVisibility?: Record<string, boolean>;
  /** Optional listener invoked whenever backend calls spindle.sendToFrontend(). */
  onSendToFrontend?: (record: SentFrontendRecord) => void;
  /** Custom handlers for external subsystems. */
  mocks?: {
    generateQuiet?: (input: unknown, userId?: string) => Promise<{ content: string; finish_reason?: string; reasoning?: string }>;
    generateRaw?: (input: unknown, userId?: string) => Promise<{ content: string; finish_reason?: string; reasoning?: string }>;
    cors?: (url: string, options?: unknown) => Promise<unknown>;
    webSearch?: (req: unknown) => Promise<unknown>;
  };
}

interface RegisteredMacro {
  def: MacroDefinitionDTO;
  pushedValue?: string;
  hasPushedValue: boolean;
}

interface RegisteredInterceptor {
  id: string;
  priority: number;
  match?: InterceptorMatchDTO;
  handler: (messages: LlmMessageDTO[], ctx: InterceptorContextDTO) => Promise<LlmMessageDTO[] | InterceptorResultDTO>;
}

interface RegisteredContextHandler {
  id: string;
  priority: number;
  timeoutMs: number;
  required: boolean;
  handler: (ctx: unknown, signal?: AbortSignal) => Promise<unknown>;
}

interface EphemeralEntry {
  data: string | Uint8Array;
  createdAt: string;
  expiresAtMs?: number;
}

function isSsrfTarget(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return true;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return true;
  const host = parsed.hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]" || host.endsWith(".local")) {
    return true;
  }
  if (/^10\.\d+\.\d+\.\d+$/.test(host)) return true;
  if (/^192\.168\.\d+\.\d+$/.test(host)) return true;
  if (/^169\.254\.\d+\.\d+$/.test(host)) return true;
  const m172 = host.match(/^172\.(\d+)\.\d+\.\d+$/);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return false;
}

function resolveVirtualPath(path: string, label: string): string {
  const cleaned = path.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!cleaned || cleaned.split("/").some((seg) => seg === "..")) {
    throw new Error(`Path traversal detected in ${label}: ${path}`);
  }
  return cleaned;
}

function readSeedDirectory(
  repoDir: string,
  srcAbs: string,
  destPrefix: string,
  out: Map<string, Uint8Array>,
): void {
  const { readdirSync, statSync } = require("node:fs") as typeof import("node:fs");
  const stat = statSync(srcAbs);
  if (stat.isFile()) {
    out.set(resolveVirtualPath(destPrefix, "storage_seed_files.to"), readFileSync(srcAbs));
    return;
  }
  if (stat.isDirectory()) {
    for (const entry of readdirSync(srcAbs)) {
      readSeedDirectory(
        repoDir,
        resolve(srcAbs, entry),
        `${destPrefix.replace(/\/$/, "")}/${entry}`,
        out,
      );
    }
  }
}

export interface SentFrontendRecord {
  payload: unknown;
  userId?: string;
  frontendSessionId?: string;
  broadcast: boolean;
}

export interface SpindleBackendBench {
  readonly spindle: SpindleAPI;
  readonly manifest: SpindleManifest;
  readonly logs: Array<{ level: string; message: string; args: unknown[] }>;
  readonly toasts: Array<{ level: string; message: string; title?: string; userId?: string }>;
  readonly sentToFrontend: SentFrontendRecord[];
  readonly permissionDenials: PermissionDeniedDetail[];
  readonly trackedEvents: Array<{ id: string; ts: string; eventName: string; level: string; chatId?: string; payload?: Record<string, unknown> }>;
  readonly registeredTools: Map<string, ToolRegistrationDTO>;

  loadBackendModule(modulePath: string, options?: { keepSandbox?: boolean }): Promise<void>;
  shutdown(): Promise<void>;

  grantPermission(permission: string): void;
  revokePermission(permission: string): void;
  getGrantedPermissions(): string[];

  emitEvent(event: string, payload: unknown, userId?: string): void;
  deliverFrontendMessage(payload: unknown, userId: string, frontendSessionId?: string): Promise<void>;
  registerActiveFrontendSession(userId: string, sessionId: string): void;
  closeFrontendSession(userId: string, sessionId: string): void;

  resolveMacro(name: string, options?: { commit?: boolean; chatId?: string; args?: string[] }): Promise<string>;
  runContextHandlers(context: Record<string, unknown>): Promise<Record<string, unknown>>;
  runInterceptors(
    messages: LlmMessageDTO[],
    context?: Partial<InterceptorContextDTO> & Record<string, unknown>,
  ): Promise<{
    messages: LlmMessageDTO[];
    parameters?: Record<string, unknown>;
    breakdown: Array<{ messageIndex: number; name: string; role: LlmMessageDTO["role"]; content: string; extensionId: string; extensionName: string }>;
    warnings: string[];
  }>;
  invokeTool(
    name: string,
    args: Record<string, unknown>,
    options?: { userId?: string; councilMember?: CouncilMemberContext; contextMessages?: LlmMessageDTO[] },
  ): Promise<string>;
  runMessageContentProcessors(
    ctx: MessageContentProcessorCtxDTO,
  ): Promise<{ content: string; extra?: Record<string, unknown> }>;

  registerPeerRpcEndpoint(
    endpoint: string,
    handlerOrValue: ((ctx: SharedRpcRequestContextDTO) => unknown | Promise<unknown>) | unknown,
    options?: {
      ownerExtensionId?: string;
      ownerPermissions?: string[];
      policy?: SharedRpcEndpointPolicyDTO;
    },
  ): void;
  unregisterPeerRpcEndpoint(endpoint: string): void;
  dialRpcAsExtension<T = unknown>(
    endpoint: string,
    options?: {
      requesterExtensionId?: string;
      grantedPermissions?: string[];
    },
  ): Promise<T>;
  listRegisteredRpcEndpoints(): Array<{
    endpoint: string;
    kind: "state" | "handler";
    ownerExtensionId: string;
    policy?: SharedRpcEndpointPolicyDTO;
  }>;

  // Direct data seeders & inspectors for tests
  seedConnection(profile: ConnectionProfileDTO): void;
  seedCharacter(character: CharacterDTO): void;
  seedChat(chat: ChatDTO, messages?: ChatMessageDTO[]): void;
  seedWorldBook(wb: WorldBookDTO): void;
  seedPersona(persona: PersonaDTO): void;
  seedGlobalAddon(addon: GlobalAddonDTO): void;
  seedRegexScript(script: Omit<RegexScriptDTO, "can_mutate"> & { owner_extension_identifier?: string | null }): void;
  seedImage(image: ImageDTO, bytes?: Uint8Array): void;
  setActivePersona(personaId: string | null): void;
  setActiveChat(chatId: string | null): void;
  listRegexScriptsSnapshot(): RegexScriptDTO[];
  listImagesSnapshot(): ImageDTO[];
  seedCouncilMembers(members: CouncilMemberContext[], lumiaItems?: LumiaItemDTO[]): void;
}

let loadSeq = 0;

export function createSpindleBackendBench(options: SpindleBackendBenchOptions): SpindleBackendBench {
  const manifest = structuredClone(options.manifest);
  const installScope = options.installScope ?? "operator";
  const ownerUserId = options.ownerUserId ?? "user-owner";
  const strictManifestPermissions = options.strictManifestPermissions ?? true;
  const strictUserRouting = options.strictUserRouting ?? true;
  const declaredPermissions = new Set<string>(manifest.permissions ?? []);

  const grantedPermissions = new Set<string>();
  if (options.initialGrantedPermissions) {
    for (const p of options.initialGrantedPermissions) {
      if (declaredPermissions.has(p)) grantedPermissions.add(p);
    }
  } else {
    const mode = options.initialGrantMode ?? "all_declared";
    for (const p of declaredPermissions) {
      if (mode === "all_declared") grantedPermissions.add(p);
      else if (mode === "non_privileged" && !PRIVILEGED_PERMISSIONS.has(p)) grantedPermissions.add(p);
    }
  }

  const logs: SpindleBackendBench["logs"] = [];
  const toasts: SpindleBackendBench["toasts"] = [];
  const sentToFrontend: SentFrontendRecord[] = [];
  const permissionDenials: PermissionDeniedDetail[] = [];
  const trackedEvents: SpindleBackendBench["trackedEvents"] = [];

  const eventListeners = new Map<string, Set<(payload: unknown, userId?: string) => void>>();
  const permChangedListeners = new Set<(detail: PermissionChangedDetail) => void>();
  const permDeniedListeners = new Set<(detail: PermissionDeniedDetail) => void>();
  const frontendMsgHandlers = new Set<(payload: unknown, userId: string, frontendSessionId?: string) => void>();

  // Storage stores
  const sharedStorage = new Map<string, Uint8Array>();
  if (options.repoDir && Array.isArray(manifest.storage_seed_files)) {
    for (const seed of manifest.storage_seed_files) {
      const fromRel = seed.from?.trim();
      if (!fromRel) continue;
      const toRel = seed.to?.trim() || fromRel;
      const srcAbs = resolveWithin(options.repoDir, fromRel, "storage_seed_files.from");
      if (existsSync(srcAbs)) {
        readSeedDirectory(options.repoDir, srcAbs, toRel, sharedStorage);
      } else if (seed.required) {
        throw new Error(`Required storage seed file missing: ${fromRel}`);
      }
    }
  }

  const userStorages = new Map<string, Map<string, Uint8Array>>();
  const userEnclaves = new Map<string, Map<string, string>>();
  const ephemeralFiles = new Map<string, EphemeralEntry>();
  const localVars = new Map<string, Map<string, unknown>>();
  const globalVars = new Map<string, unknown>();

  interface RegisteredRpcStateEntry {
    ownerExtensionId: string;
    ownerPermissions: string[];
    policy?: SharedRpcEndpointPolicyDTO;
    value: unknown;
  }
  interface RegisteredRpcHandlerEntry {
    ownerExtensionId: string;
    ownerPermissions: string[];
    policy?: SharedRpcEndpointPolicyDTO;
    handler: (ctx: SharedRpcRequestContextDTO) => unknown | Promise<unknown>;
  }
  const delegatedRpcPermissions = new AsyncLocalStorage<ReadonlySet<string>>();
  const rpcStates = new Map<string, RegisteredRpcStateEntry>();
  const rpcHandlers = new Map<string, RegisteredRpcHandlerEntry>();

  function normalizeOwnedRpcEndpoint(endpoint: string): string {
    const trimmed = endpoint.trim();
    if (!trimmed.includes(".")) return `${manifest.identifier}.${trimmed}`;
    if (!trimmed.startsWith(`${manifest.identifier}.`)) {
      throw new Error(`RPC endpoint "${trimmed}" must belong to extension "${manifest.identifier}"`);
    }
    return trimmed;
  }

  async function readRpcEndpoint(
    endpoint: string,
    requesterExtensionId: string,
    requesterPermissions: readonly string[],
  ): Promise<unknown> {
    const fq = endpoint.trim();
    const requesterSet = new Set(requesterPermissions);
    const handlerEntry = rpcHandlers.get(fq);
    if (handlerEntry) {
      const ownerEffective =
        handlerEntry.ownerExtensionId === manifest.identifier
          ? [...grantedPermissions]
          : handlerEntry.ownerPermissions.length > 0
            ? handlerEntry.ownerPermissions
            : [...(handlerEntry.policy?.requires ?? [])];
      const ownerSet = new Set(ownerEffective);
      if (handlerEntry.policy?.requires) {
        const missingOwner = handlerEntry.policy.requires.filter((p) => !ownerSet.has(p));
        if (missingOwner.length > 0) {
          throw new Error(
            `Shared RPC endpoint "${fq}" requires owner "${handlerEntry.ownerExtensionId}" permissions: ${missingOwner.join(", ")}`,
          );
        }
      }
      const required = handlerEntry.policy?.requires ?? ownerEffective;
      const missing = required.filter((p) => !requesterSet.has(p));
      if (missing.length > 0) {
        throw new Error(
          `Shared RPC endpoint "${fq}" requires requester "${requesterExtensionId}" permissions: ${missing.join(", ")}`,
        );
      }
      const effectivePermissions = handlerEntry.policy?.requires
        ? handlerEntry.policy.requires.filter((p) => ownerSet.has(p) && requesterSet.has(p))
        : ownerEffective.filter((p) => requesterSet.has(p));
      const invoke = () =>
        handlerEntry.handler({
          endpoint: fq,
          requesterExtensionId,
          effectivePermissions,
        });
      const res =
        handlerEntry.ownerExtensionId === manifest.identifier
          ? await delegatedRpcPermissions.run(new Set(effectivePermissions), invoke)
          : await invoke();
      return res === undefined ? undefined : cloneIpcPayload(res, `rpcPool.read("${fq}")`);
    }
    const stateEntry = rpcStates.get(fq);
    if (!stateEntry) return undefined;
    const ownerEffective =
      stateEntry.ownerExtensionId === manifest.identifier
        ? [...grantedPermissions]
        : stateEntry.ownerPermissions.length > 0
          ? stateEntry.ownerPermissions
          : [...(stateEntry.policy?.requires ?? [])];
    const ownerSet = new Set(ownerEffective);
    if (stateEntry.policy?.requires) {
      const missingOwner = stateEntry.policy.requires.filter((p) => !ownerSet.has(p));
      if (missingOwner.length > 0) {
        throw new Error(
          `Shared RPC endpoint "${fq}" requires owner "${stateEntry.ownerExtensionId}" permissions: ${missingOwner.join(", ")}`,
        );
      }
    }
    const required = stateEntry.policy?.requires ?? ownerEffective;
    const missing = required.filter((p) => !requesterSet.has(p));
    if (missing.length > 0) {
      throw new Error(
        `Shared RPC endpoint "${fq}" requires requester "${requesterExtensionId}" permissions: ${missing.join(", ")}`,
      );
    }
    return stateEntry.value === undefined ? undefined : cloneIpcPayload(stateEntry.value, `rpcPool.read("${fq}")`);
  }

  const registeredMacros = new Map<string, RegisteredMacro>();
  const registeredTools = new Map<string, ToolRegistrationDTO>();
  const interceptors: RegisteredInterceptor[] = [];
  const contextHandlers: RegisteredContextHandler[] = [];
  let macroInterceptor: ((ctx: unknown) => Promise<unknown>) | null = null;
  let worldInfoInterceptor: ((ctx: unknown) => Promise<unknown>) | null = null;
  let messageContentProcessor: ((ctx: unknown) => Promise<unknown>) | null = null;

  const activeFrontendSessions = new Map<string, Set<string>>();
  const connections: ConnectionProfileDTO[] = [];
  const characters = new Map<string, CharacterDTO>();
  const chats = new Map<string, { chat: ChatDTO; messages: ChatMessageDTO[] }>();
  const worldBooks = new Map<string, WorldBookDTO>();
  const personas = new Map<string, PersonaDTO>();
  const globalAddons = new Map<string, GlobalAddonDTO>();
  const regexScripts = new Map<string, { dto: Omit<RegexScriptDTO, "can_mutate">; ownerExtensionIdentifier: string | null }>();
  const storedImages = new Map<string, { dto: ImageDTO; bytes: Uint8Array }>();
  let activeChatId: string | null = null;
  let activePersonaId: string | null = null;
  let councilMembers: CouncilMemberContext[] = [];
  let lumiaItems: LumiaItemDTO[] = [];
  const globalWorldBookIds: string[] = [];

  let activeFrontendMessageUserId: string | null = null;
  let activeSandboxRestore: (() => void) | null = null;

  function resolveUserId(explicitUserId?: string): string {
    if (installScope === "user") return ownerUserId;
    return explicitUserId ?? ownerUserId;
  }

  function getUserStorageMap(userId?: string): Map<string, Uint8Array> {
    const uid = resolveUserId(userId);
    let m = userStorages.get(uid);
    if (!m) {
      m = new Map<string, Uint8Array>();
      userStorages.set(uid, m);
    }
    return m;
  }

  function getUserEnclaveMap(userId?: string): Map<string, string> {
    const uid = resolveUserId(userId);
    let m = userEnclaves.get(uid);
    if (!m) {
      m = new Map<string, string>();
      userEnclaves.set(uid, m);
    }
    return m;
  }

  function activePermissionSet(): ReadonlySet<string> {
    return delegatedRpcPermissions.getStore() ?? grantedPermissions;
  }

  function assertDeclaredPermission(perm: string, operation: string): void {
    if (strictManifestPermissions && !declaredPermissions.has(perm)) {
      throw new UndeclaredPermissionError(perm, operation);
    }
  }

  function requirePermission(perm: string, operation: string): void {
    assertDeclaredPermission(perm, operation);
    if (!activePermissionSet().has(perm)) {
      throw new Error(`${PERMISSION_DENIED_PREFIX} ${perm} (${operation})`);
    }
  }

  function checkFireAndForgetPermission(perm: string, operation: string): boolean {
    assertDeclaredPermission(perm, operation);
    if (activePermissionSet().has(perm)) return true;
    const detail: PermissionDeniedDetail = {
      permission: perm,
      operation,
    };
    permissionDenials.push(detail);
    for (const cb of permDeniedListeners) {
      cb(detail);
    }
    return false;
  }

  function emitLocalEvent(event: string, payload: unknown, userId?: string): void {
    const set = eventListeners.get(event);
    if (!set) return;
    for (const fn of [...set]) {
      fn(payload, userId);
    }
  }

  function notifyPermissionChange(permission: string, granted: boolean): void {
    const detail: PermissionChangedDetail = {
      permission,
      granted,
      allGranted: [...grantedPermissions],
      extensionId: manifest.identifier,
    };
    for (const cb of [...permChangedListeners]) cb(detail);
    emitLocalEvent("PERMISSION_CHANGED", detail);
  }

  const hostDescriptor: SpindleHostDescriptorV1 = Object.freeze({
    descriptorVersion: 1,
    lumiverseVersion: "1.4.5",
    capabilities: Object.freeze({
      ...SPINDLE_HOST_CAPABILITIES,
      "frontend-session-routing-v1": 1,
      "frontend-session-origin-v1": 1,
      "required-context-handlers-v1": 1,
      "chat-metadata-patch-v1": 1,
      "chat-lean-messages-v1": 1,
      "chat-swipe-reasoning-v1": 1,
      "account-scoped-rpc-pool-v1": 1,
    }),
    extensionInstallationId: `bench_${manifest.identifier}`,
  });

  function makeStorageSurface(getStore: (userId?: string) => Map<string, Uint8Array>) {
    return {
      async read(path: string, userId?: string): Promise<string> {
        const key = resolveVirtualPath(path, "storage.read");
        const bytes = getStore(userId).get(key);
        if (!bytes) throw new Error(`File not found in storage: ${key}`);
        return new TextDecoder().decode(bytes);
      },
      async write(path: string, data: string, userId?: string): Promise<void> {
        const key = resolveVirtualPath(path, "storage.write");
        getStore(userId).set(key, new TextEncoder().encode(String(data)));
      },
      async readBinary(path: string, userId?: string): Promise<Uint8Array> {
        const key = resolveVirtualPath(path, "storage.readBinary");
        const bytes = getStore(userId).get(key);
        if (!bytes) throw new Error(`Binary file not found in storage: ${key}`);
        return new Uint8Array(bytes);
      },
      async writeBinary(path: string, data: Uint8Array, userId?: string): Promise<void> {
        const key = resolveVirtualPath(path, "storage.writeBinary");
        getStore(userId).set(key, new Uint8Array(data));
      },
      async delete(path: string, userId?: string): Promise<void> {
        const key = resolveVirtualPath(path, "storage.delete");
        getStore(userId).delete(key);
      },
      async list(prefix?: string, userId?: string): Promise<string[]> {
        const store = getStore(userId);
        const norm = prefix ? resolveVirtualPath(prefix, "storage.list") : "";
        return [...store.keys()].filter((k) => (!norm ? true : k.startsWith(norm))).sort();
      },
      async exists(path: string, userId?: string): Promise<boolean> {
        const key = resolveVirtualPath(path, "storage.exists");
        return getStore(userId).has(key);
      },
      async mkdir(_path: string, _userId?: string): Promise<void> {
        resolveVirtualPath(_path, "storage.mkdir");
      },
      async move(from: string, to: string, userId?: string): Promise<void> {
        const fromKey = resolveVirtualPath(from, "storage.move.from");
        const toKey = resolveVirtualPath(to, "storage.move.to");
        const store = getStore(userId);
        const data = store.get(fromKey);
        if (!data) throw new Error(`Source file not found: ${fromKey}`);
        store.set(toKey, data);
        store.delete(fromKey);
      },
      async stat(path: string, userId?: string) {
        const key = resolveVirtualPath(path, "storage.stat");
        const data = getStore(userId).get(key);
        return {
          exists: Boolean(data),
          isFile: Boolean(data),
          isDirectory: false,
          sizeBytes: data?.byteLength ?? 0,
          modifiedAt: new Date().toISOString(),
        };
      },
      async getJson<T>(path: string, opts?: { fallback?: T; userId?: string }): Promise<T> {
        const key = resolveVirtualPath(path, "storage.getJson");
        const data = getStore(userIdFrom(opts)).get(key);
        if (!data) {
          if (opts && "fallback" in opts) return structuredClone(opts.fallback) as T;
          throw new Error(`JSON file not found in storage: ${key}`);
        }
        return JSON.parse(new TextDecoder().decode(data)) as T;
      },
      async setJson(
        path: string,
        value: unknown,
        opts?: { indent?: number; userId?: string },
      ): Promise<void> {
        const key = resolveVirtualPath(path, "storage.setJson");
        const cloned = cloneIpcPayload(value, `storage.setJson("${key}")`);
        const text = JSON.stringify(cloned, null, opts?.indent ?? 2);
        getStore(opts?.userId).set(key, new TextEncoder().encode(text));
      },
    };
  }

  function userIdFrom(opts?: { userId?: string }): string | undefined {
    return opts?.userId;
  }

  function getLocalVarMap(chatId: string): Map<string, unknown> {
    let map = localVars.get(chatId);
    if (!map) {
      map = new Map<string, unknown>();
      localVars.set(chatId, map);
    }
    return map;
  }

  const spindleApi: Record<string, unknown> = {
    manifest,
    host: hostDescriptor,
    contracts: Object.freeze({
      preAssemblyGenerationContext: 1,
      worldInfoActivationCapture: 1,
      worldInfoOutputOrdering: 1,
      worldInfoRuntimePlacement: 1,
    }),
    frontendCapabilities: {
      declare() {
        return () => {};
      },
    },
    uuid: {
      v4: () => crypto.randomUUID(),
      v7: () => crypto.randomUUID(),
    },
    version: {
      getBackend: async () => "1.4.5",
      getFrontend: async () => "1.4.5",
      getCommit: async () => "bench000",
      getBranch: async () => "main",
      getInfo: async () => ({
        backend: "1.4.5",
        frontend: "1.4.5",
        commit: "bench000",
        branch: "main",
      }),
    },
    log: {
      info(msg: string, ...args: unknown[]) {
        logs.push({ level: "info", message: String(msg), args });
      },
      warn(msg: string, ...args: unknown[]) {
        logs.push({ level: "warn", message: String(msg), args });
      },
      error(msg: string, ...args: unknown[]) {
        logs.push({ level: "error", message: String(msg), args });
      },
      debug(msg: string, ...args: unknown[]) {
        logs.push({ level: "debug", message: String(msg), args });
      },
    },
    toast: {
      info(message: string, opts?: { title?: string; userId?: string }) {
        toasts.push({ level: "info", message, title: opts?.title, userId: opts?.userId });
      },
      success(message: string, opts?: { title?: string; userId?: string }) {
        toasts.push({ level: "success", message, title: opts?.title, userId: opts?.userId });
      },
      warning(message: string, opts?: { title?: string; userId?: string }) {
        toasts.push({ level: "warning", message, title: opts?.title, userId: opts?.userId });
      },
      error(message: string, opts?: { title?: string; userId?: string }) {
        toasts.push({ level: "error", message, title: opts?.title, userId: opts?.userId });
      },
    },
    permissions: {
      async getGranted(): Promise<string[]> {
        return [...activePermissionSet()];
      },
      has(permission: string): boolean {
        assertDeclaredPermission(permission, `spindle.permissions.has("${permission}")`);
        return activePermissionSet().has(permission);
      },
      onDenied(handler: (detail: PermissionDeniedDetail) => void): () => void {
        permDeniedListeners.add(handler);
        return () => permDeniedListeners.delete(handler);
      },
      onChanged(handler: (detail: PermissionChangedDetail) => void): () => void {
        permChangedListeners.add(handler);
        return () => permChangedListeners.delete(handler);
      },
    },
    on(event: string, handler: (payload: unknown, userId?: string) => void): () => void {
      if (
        event === "GENERATION_STARTED"
        || event === "STREAM_TOKEN_RECEIVED"
        || event === "GENERATION_ENDED"
        || event === "GENERATION_STOPPED"
      ) {
        assertDeclaredPermission("generation", `spindle.on("${event}")`);
      }
      let set = eventListeners.get(event);
      if (!set) {
        set = new Set();
        eventListeners.set(event, set);
      }
      set.add(handler);
      return () => {
        set?.delete(handler);
      };
    },
    registerMacro(def: MacroDefinitionDTO): void {
      if (!def?.name || typeof def.name !== "string") {
        throw new Error("Macro name is required");
      }
      registeredMacros.set(def.name, { def, hasPushedValue: false });
    },
    unregisterMacro(name: string): void {
      registeredMacros.delete(name);
    },
    updateMacroValue(name: string, value: string): void {
      const existing = registeredMacros.get(name);
      if (!existing) {
        throw new Error(`Cannot update unregistered macro "${name}"`);
      }
      existing.pushedValue = String(value);
      existing.hasPushedValue = true;
    },
    registerInterceptor(
      handler: (messages: LlmMessageDTO[], ctx: InterceptorContextDTO) => Promise<LlmMessageDTO[] | InterceptorResultDTO>,
      priorityOrOptions?: number | InterceptorRegistrationOptions,
      maybeOptions?: InterceptorRegistrationMatchOptions,
    ) {
      if (!checkFireAndForgetPermission("interceptor", "spindle.registerInterceptor")) {
        return () => {};
      }
      const priority = typeof priorityOrOptions === "number"
        ? priorityOrOptions
        : (priorityOrOptions?.priority ?? 100);
      const match = typeof priorityOrOptions === "object"
        ? priorityOrOptions?.match
        : maybeOptions?.match;
      const entry: RegisteredInterceptor = {
        id: crypto.randomUUID(),
        priority,
        match,
        handler,
      };
      interceptors.push(entry);
      interceptors.sort((a, b) => a.priority - b.priority);
      return () => {
        const idx = interceptors.indexOf(entry);
        if (idx !== -1) interceptors.splice(idx, 1);
      };
    },
    registerContextHandler(
      handler: (context: unknown, signal?: AbortSignal) => Promise<unknown>,
      priority = 100,
      opts?: { timeoutMs?: number; required?: boolean },
    ): void {
      if (!checkFireAndForgetPermission("context_handler", "spindle.registerContextHandler")) return;
      const rawTimeout = opts?.timeoutMs ?? 10_000;
      const clampedTimeout = Math.max(1000, Math.min(120_000, rawTimeout));
      contextHandlers.push({
        id: crypto.randomUUID(),
        priority,
        timeoutMs: clampedTimeout,
        required: opts?.required === true,
        handler,
      });
      contextHandlers.sort((a, b) => a.priority - b.priority);
    },
    registerMacroInterceptor(handler: (ctx: unknown) => Promise<unknown>): void {
      if (!checkFireAndForgetPermission("macro_interceptor", "spindle.registerMacroInterceptor")) return;
      macroInterceptor = handler;
    },
    registerWorldInfoInterceptor(handler: (ctx: unknown) => Promise<unknown>): void {
      if (!checkFireAndForgetPermission("generation", "spindle.registerWorldInfoInterceptor")) return;
      worldInfoInterceptor = handler;
    },
    registerMessageContentProcessor(handler: (ctx: unknown) => Promise<unknown>): void {
      if (!checkFireAndForgetPermission("chat_mutation", "spindle.registerMessageContentProcessor")) return;
      messageContentProcessor = handler;
    },
    registerTool(tool: ToolRegistrationDTO): void {
      if (!checkFireAndForgetPermission("tools", "spindle.registerTool")) return;
      registeredTools.set(tool.name, tool);
    },
    unregisterTool(name: string): void {
      registeredTools.delete(name);
    },
    storage: makeStorageSurface(() => sharedStorage),
    userStorage: makeStorageSurface((uid) => getUserStorageMap(uid)),
    enclave: {
      async put(key: string, value: string, userId?: string) {
        getUserEnclaveMap(userId).set(key, String(value));
      },
      async get(key: string, userId?: string) {
        return getUserEnclaveMap(userId).get(key) ?? null;
      },
      async delete(key: string, userId?: string) {
        return getUserEnclaveMap(userId).delete(key);
      },
      async has(key: string, userId?: string) {
        return getUserEnclaveMap(userId).has(key);
      },
      async list(userId?: string) {
        return [...getUserEnclaveMap(userId).keys()].sort();
      },
    },
    ephemeral: {
      async read(path: string): Promise<string> {
        requirePermission("ephemeral_storage", "spindle.ephemeral.read");
        const key = resolveVirtualPath(path, "ephemeral.read");
        const entry = ephemeralFiles.get(key);
        if (!entry || (entry.expiresAtMs !== undefined && Date.now() > entry.expiresAtMs)) {
          ephemeralFiles.delete(key);
          throw new Error(`Ephemeral file not found or expired: ${key}`);
        }
        return typeof entry.data === "string" ? entry.data : new TextDecoder().decode(entry.data);
      },
      async write(path: string, data: string, opts?: { ttlMs?: number }) {
        requirePermission("ephemeral_storage", "spindle.ephemeral.write");
        const key = resolveVirtualPath(path, "ephemeral.write");
        ephemeralFiles.set(key, {
          data: String(data),
          createdAt: new Date().toISOString(),
          expiresAtMs: opts?.ttlMs ? Date.now() + opts.ttlMs : undefined,
        });
      },
      async readBinary(path: string): Promise<Uint8Array> {
        requirePermission("ephemeral_storage", "spindle.ephemeral.readBinary");
        const key = resolveVirtualPath(path, "ephemeral.readBinary");
        const entry = ephemeralFiles.get(key);
        if (!entry || (entry.expiresAtMs !== undefined && Date.now() > entry.expiresAtMs)) {
          ephemeralFiles.delete(key);
          throw new Error(`Ephemeral file not found or expired: ${key}`);
        }
        return typeof entry.data === "string" ? new TextEncoder().encode(entry.data) : new Uint8Array(entry.data);
      },
      async writeBinary(path: string, data: Uint8Array, opts?: { ttlMs?: number }) {
        requirePermission("ephemeral_storage", "spindle.ephemeral.writeBinary");
        const key = resolveVirtualPath(path, "ephemeral.writeBinary");
        ephemeralFiles.set(key, {
          data: new Uint8Array(data),
          createdAt: new Date().toISOString(),
          expiresAtMs: opts?.ttlMs ? Date.now() + opts.ttlMs : undefined,
        });
      },
      async delete(path: string) {
        requirePermission("ephemeral_storage", "spindle.ephemeral.delete");
        ephemeralFiles.delete(resolveVirtualPath(path, "ephemeral.delete"));
      },
      async list(prefix?: string) {
        requirePermission("ephemeral_storage", "spindle.ephemeral.list");
        const now = Date.now();
        const norm = prefix ? resolveVirtualPath(prefix, "ephemeral.list") : "";
        return [...ephemeralFiles.entries()]
          .filter(([, e]) => e.expiresAtMs === undefined || e.expiresAtMs > now)
          .map(([k]) => k)
          .filter((k) => (!norm ? true : k.startsWith(norm)))
          .sort();
      },
      async stat(path: string) {
        requirePermission("ephemeral_storage", "spindle.ephemeral.stat");
        const key = resolveVirtualPath(path, "ephemeral.stat");
        const entry = ephemeralFiles.get(key);
        if (!entry) throw new Error(`Ephemeral file not found: ${key}`);
        return {
          sizeBytes: typeof entry.data === "string" ? entry.data.length : entry.data.byteLength,
          createdAt: entry.createdAt,
          expiresAt: entry.expiresAtMs ? new Date(entry.expiresAtMs).toISOString() : undefined,
        };
      },
      async clearExpired() {
        requirePermission("ephemeral_storage", "spindle.ephemeral.clearExpired");
        const now = Date.now();
        let removed = 0;
        for (const [k, e] of ephemeralFiles) {
          if (e.expiresAtMs !== undefined && now > e.expiresAtMs) {
            ephemeralFiles.delete(k);
            removed += 1;
          }
        }
        return removed;
      },
      async getPoolStatus() {
        requirePermission("ephemeral_storage", "spindle.ephemeral.getPoolStatus");
        return {
          globalMaxBytes: 64 * 1024 * 1024,
          globalUsedBytes: 0,
          globalReservedBytes: 0,
          globalAvailableBytes: 64 * 1024 * 1024,
          extensionMaxBytes: 16 * 1024 * 1024,
          extensionUsedBytes: 0,
          extensionReservedBytes: 0,
          extensionAvailableBytes: 16 * 1024 * 1024,
          fileCount: ephemeralFiles.size,
          fileCountMax: 500,
        };
      },
      async requestBlock(sizeBytes: number) {
        requirePermission("ephemeral_storage", "spindle.ephemeral.requestBlock");
        return {
          reservationId: crypto.randomUUID(),
          sizeBytes,
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        };
      },
      async releaseBlock() {
        requirePermission("ephemeral_storage", "spindle.ephemeral.releaseBlock");
      },
    },
    variables: {
      local: {
        async get(chatId: string, key: string) {
          return getLocalVarMap(chatId).get(key) ?? null;
        },
        async set(chatId: string, key: string, value: unknown) {
          getLocalVarMap(chatId).set(key, cloneIpcPayload(value, "variables.local.set"));
        },
        async delete(chatId: string, key: string) {
          return getLocalVarMap(chatId).delete(key);
        },
        async list(chatId: string) {
          return Object.fromEntries(getLocalVarMap(chatId).entries());
        },
      },
      global: {
        async get(key: string) {
          return globalVars.get(key) ?? null;
        },
        async set(key: string, value: unknown) {
          globalVars.set(key, cloneIpcPayload(value, "variables.global.set"));
        },
        async delete(key: string) {
          return globalVars.delete(key);
        },
        async list() {
          return Object.fromEntries(globalVars.entries());
        },
      },
    },
    rpcPool: {
      sync(endpoint: string, value: unknown, policy?: SharedRpcEndpointPolicyDTO) {
        const fq = normalizeOwnedRpcEndpoint(endpoint);
        rpcHandlers.delete(fq);
        rpcStates.set(fq, {
          ownerExtensionId: manifest.identifier,
          ownerPermissions: [...grantedPermissions],
          policy: policy ? { requires: policy.requires ? [...policy.requires] : undefined } : undefined,
          value: value === undefined ? undefined : cloneIpcPayload(value, `rpcPool.sync("${fq}")`),
        });
        return fq;
      },
      handle(
        endpoint: string,
        handler: (ctx: SharedRpcRequestContextDTO) => unknown | Promise<unknown>,
        policy?: SharedRpcEndpointPolicyDTO,
      ) {
        const fq = normalizeOwnedRpcEndpoint(endpoint);
        rpcStates.delete(fq);
        rpcHandlers.set(fq, {
          ownerExtensionId: manifest.identifier,
          ownerPermissions: [...grantedPermissions],
          policy: policy ? { requires: policy.requires ? [...policy.requires] : undefined } : undefined,
          handler,
        });
        return fq;
      },
      async read<T = unknown>(endpoint: string): Promise<T> {
        return (await readRpcEndpoint(endpoint, manifest.identifier, [...activePermissionSet()])) as T;
      },
      unregister(endpoint: string) {
        const fq = normalizeOwnedRpcEndpoint(endpoint);
        rpcStates.delete(fq);
        rpcHandlers.delete(fq);
      },
    },
    sendToFrontend(payload: unknown, userId?: string, opts?: { frontendSessionId?: string }): void {
      const cloned = cloneIpcPayload(payload, "spindle.sendToFrontend");
      if (
        strictUserRouting
        && installScope === "operator"
        && activeFrontendMessageUserId !== null
        && !userId
      ) {
        throw new BroadcastSafetyError(
          `Operator-scoped extension called spindle.sendToFrontend(payload) without userId while responding to user "${activeFrontendMessageUserId}" — this broadcasts to every connected user!`,
        );
      }

      if (opts?.frontendSessionId && userId) {
        const knownSessions = activeFrontendSessions.get(userId);
        if (knownSessions && !knownSessions.has(opts.frontendSessionId)) {
          emitLocalEvent("FRONTEND_SESSION_CLOSED", { frontendSessionId: opts.frontendSessionId }, userId);
        }
      }

      const record: SentFrontendRecord = {
        payload: cloned,
        userId,
        frontendSessionId: opts?.frontendSessionId,
        broadcast: !userId,
      };
      sentToFrontend.push(record);
      options.onSendToFrontend?.(record);
    },
    onFrontendMessage(
      handler: (payload: unknown, userId: string, frontendSessionId?: string) => void,
    ): () => void {
      frontendMsgHandlers.add(handler);
      return () => frontendMsgHandlers.delete(handler);
    },
    async cors(url: string, init?: unknown) {
      requirePermission("cors_proxy", "spindle.cors");
      if (isSsrfTarget(url)) {
        throw new Error(`CORS proxy blocked SSRF / invalid target URL: ${url}`);
      }
      if (options.mocks?.cors) {
        return options.mocks.cors(url, init);
      }
      return { status: 200, ok: true, headers: {}, body: "" };
    },
    generate: {
      async quiet(input: unknown, userId?: string) {
        requirePermission("generation", "spindle.generate.quiet");
        if (options.mocks?.generateQuiet) return options.mocks.generateQuiet(input, userId);
        return { content: "[mock quiet generation]", finish_reason: "stop" };
      },
      async raw(input: unknown, userId?: string) {
        requirePermission("generation", "spindle.generate.raw");
        if (options.mocks?.generateRaw) return options.mocks.generateRaw(input, userId);
        return { content: "[mock raw generation]", finish_reason: "stop" };
      },
      async batch(inputs: unknown[], userId?: string) {
        requirePermission("generation", "spindle.generate.batch");
        return Promise.all(
          inputs.map((item) =>
            options.mocks?.generateQuiet
              ? options.mocks.generateQuiet(item, userId)
              : Promise.resolve({ content: "[mock batch generation]", finish_reason: "stop" }),
          ),
        );
      },
      async dryRun() {
        requirePermission("generation", "spindle.generate.dryRun");
        return { messages: [], totalTokens: 0, breakdown: [] };
      },
    },
    connections: {
      async list() {
        requirePermission("generation", "spindle.connections.list");
        return structuredClone(connections);
      },
      async get(connectionId: string) {
        requirePermission("generation", "spindle.connections.get");
        return structuredClone(connections.find((c) => c.id === connectionId) ?? null);
      },
      async getModels(connectionId: string) {
        requirePermission("generation", "spindle.connections.getModels");
        const found = connections.find((c) => c.id === connectionId);
        if (!found) throw new Error(`Connection not found: ${connectionId}`);
        return [{ id: found.model || "mock-model", label: found.model || "Mock Model" }];
      },
      async resolveDispatch() {
        requirePermission("generation", "spindle.connections.resolveDispatch");
        return null;
      },
    },
    characters: {
      async list(opts?: { limit?: number; offset?: number }) {
        requirePermission("characters", "spindle.characters.list");
        const all = structuredClone([...characters.values()]);
        const offset = opts?.offset ?? 0;
        const limit = opts?.limit ?? 200;
        return { data: all.slice(offset, offset + limit), total: all.length };
      },
      async get(id: string) {
        requirePermission("characters", "spindle.characters.get");
        return structuredClone(characters.get(id) ?? null);
      },
      async create(input: Record<string, unknown>) {
        requirePermission("characters", "spindle.characters.create");
        const id = crypto.randomUUID();
        const created = {
          id,
          name: String(input.name ?? "Unnamed"),
          description: "",
          personality: "",
          scenario: "",
          first_mes: "",
          mes_example: "",
          creator_notes: "",
          system_prompt: "",
          post_history_instructions: "",
          tags: [],
          alternate_greetings: [],
          creator: "",
          image_id: null,
          world_book_ids: [],
          extensions: {},
          created_at: Math.floor(Date.now() / 1000),
          updated_at: Math.floor(Date.now() / 1000),
          ...input,
        } as unknown as CharacterDTO;
        characters.set(id, created);
        return structuredClone(created);
      },
      async setAvatar(id: string, avatar: { data: Uint8Array; filename?: string; mime_type?: string }) {
        requirePermission("characters", "spindle.characters.setAvatar");
        const prev = characters.get(id);
        if (!prev) throw new Error(`Character not found: ${id}`);
        const imageId = `img_${crypto.randomUUID().slice(0, 8)}`;
        const dto: ImageDTO = {
          id: imageId,
          original_filename: avatar.filename ?? `${imageId}.png`,
          mime_type: avatar.mime_type ?? "image/png",
          width: 512,
          height: 512,
          has_thumbnail: true,
          url: `/api/v1/images/${imageId}`,
          specificity: "full",
          owner_extension_identifier: manifest.identifier,
          owner_character_id: id,
          owner_chat_id: null,
          created_at: Math.floor(Date.now() / 1000),
        };
        storedImages.set(imageId, { dto, bytes: new Uint8Array(avatar.data) });
        const next = { ...prev, image_id: imageId, updated_at: Math.floor(Date.now() / 1000) } as CharacterDTO;
        characters.set(id, next);
        return structuredClone(next);
      },
      async update(id: string, input: Record<string, unknown>) {
        requirePermission("characters", "spindle.characters.update");
        const prev = characters.get(id);
        if (!prev) throw new Error(`Character not found: ${id}`);
        const next = { ...prev, ...input } as CharacterDTO;
        characters.set(id, next);
        return structuredClone(next);
      },
      async delete(id: string) {
        requirePermission("characters", "spindle.characters.delete");
        return characters.delete(id);
      },
    },
    chats: {
      async list() {
        requirePermission("chats", "spindle.chats.list");
        return structuredClone([...chats.values()].map((c) => c.chat));
      },
      async get(chatId: string) {
        requirePermission("chats", "spindle.chats.get");
        return structuredClone(chats.get(chatId)?.chat ?? null);
      },
      async getActive() {
        requirePermission("chats", "spindle.chats.getActive");
        return activeChatId ? structuredClone(chats.get(activeChatId)?.chat ?? null) : null;
      },
      async update(chatId: string, patch: Record<string, unknown>) {
        requirePermission("chats", "spindle.chats.update");
        const entry = chats.get(chatId);
        if (!entry) throw new Error(`Chat not found: ${chatId}`);
        entry.chat = { ...entry.chat, ...patch } as ChatDTO;
        return structuredClone(entry.chat);
      },
      async delete(chatId: string) {
        requirePermission("chats", "spindle.chats.delete");
        return chats.delete(chatId);
      },
    },
    chat: {
      async getMessages(chatId: string) {
        requirePermission("chat_mutation", "spindle.chat.getMessages");
        return structuredClone(chats.get(chatId)?.messages ?? []);
      },
      async appendMessage(chatId: string, message: Record<string, unknown>) {
        requirePermission("chat_mutation", "spindle.chat.appendMessage");
        const entry = chats.get(chatId);
        if (!entry) throw new Error(`Chat not found: ${chatId}`);
        const id = crypto.randomUUID();
        entry.messages.push({ id, ...message } as unknown as ChatMessageDTO);
        return { id };
      },
      async updateMessage(chatId: string, messageId: string, patch: Record<string, unknown>) {
        requirePermission("chat_mutation", "spindle.chat.updateMessage");
        const entry = chats.get(chatId);
        const msg = entry?.messages.find((m) => m.id === messageId);
        if (!msg) throw new Error(`Message not found: ${messageId}`);
        Object.assign(msg, patch);
      },
      async deleteMessage(chatId: string, messageId: string) {
        requirePermission("chat_mutation", "spindle.chat.deleteMessage");
        const entry = chats.get(chatId);
        if (!entry) return;
        entry.messages = entry.messages.filter((m) => m.id !== messageId);
      },
      async setMessageHidden(chatId: string, messageId: string, hidden: boolean) {
        requirePermission("chat_mutation", "spindle.chat.setMessageHidden");
        const msg = chats.get(chatId)?.messages.find((m) => m.id === messageId) as unknown as Record<string, unknown> | undefined;
        if (msg) msg.hidden = hidden;
      },
      async setMessagesHidden(chatId: string, messageIds: string[], hidden: boolean) {
        requirePermission("chat_mutation", "spindle.chat.setMessagesHidden");
        if (messageIds.length > 500) {
          throw new Error("setMessagesHidden supports at most 500 message IDs per call");
        }
        const entry = chats.get(chatId);
        if (!entry) return;
        const set = new Set(messageIds);
        for (const m of entry.messages as unknown as Array<Record<string, unknown>>) {
          if (set.has(String(m.id))) m.hidden = hidden;
        }
      },
      async isMessageHidden(chatId: string, messageId: string) {
        requirePermission("chat_mutation", "spindle.chat.isMessageHidden");
        const msg = chats.get(chatId)?.messages.find((m) => m.id === messageId) as unknown as Record<string, unknown> | undefined;
        return Boolean(msg?.hidden);
      },
      async setStyleMode(_chatId: string, _mode: "bounded" | "extension-relaxed") {
        requirePermission("app_manipulation", "spindle.chat.setStyleMode");
      },
    },
    world_books: {
      async list() {
        requirePermission("world_books", "spindle.world_books.list");
        return structuredClone([...worldBooks.values()]);
      },
      async get(id: string) {
        requirePermission("world_books", "spindle.world_books.get");
        return structuredClone(worldBooks.get(id) ?? null);
      },
      async getGlobal() {
        requirePermission("world_books", "spindle.world_books.getGlobal");
        return [...globalWorldBookIds];
      },
      async setGlobal(ids: string[]) {
        requirePermission("world_books", "spindle.world_books.setGlobal");
        globalWorldBookIds.splice(0, globalWorldBookIds.length, ...ids.filter((id) => worldBooks.has(id)));
        return [...globalWorldBookIds];
      },
      async activateGlobal(id: string) {
        requirePermission("world_books", "spindle.world_books.activateGlobal");
        if (!worldBooks.has(id)) throw new Error(`World book not found: ${id}`);
        if (!globalWorldBookIds.includes(id)) globalWorldBookIds.push(id);
        return [...globalWorldBookIds];
      },
      async deactivateGlobal(id: string) {
        requirePermission("world_books", "spindle.world_books.deactivateGlobal");
        const idx = globalWorldBookIds.indexOf(id);
        if (idx !== -1) globalWorldBookIds.splice(idx, 1);
        return [...globalWorldBookIds];
      },
    },
    presets: {
      async list() {
        requirePermission("presets", "spindle.presets.list");
        return [];
      },
    },
    regex_scripts: {
      async list(opts?: RegexScriptListOptionsDTO) {
        requirePermission("regex_scripts", "spindle.regex_scripts.list");
        const hasUnrestricted = grantedPermissions.has("regex_scripts_unrestricted");
        let items = [...regexScripts.values()].map((entry): RegexScriptDTO => ({
          ...structuredClone(entry.dto),
          can_mutate: hasUnrestricted || entry.ownerExtensionIdentifier === manifest.identifier,
        }));
        if (opts?.scope) items = items.filter((s) => s.scope === opts.scope);
        if (opts?.scopeId !== undefined) items = items.filter((s) => s.scope_id === opts.scopeId);
        if (opts?.target) items = items.filter((s) => s.target === opts.target);
        const total = items.length;
        const offset = opts?.offset ?? 0;
        const limit = opts?.limit ?? 200;
        return { data: items.slice(offset, offset + limit), total };
      },
      async get(scriptId: string) {
        requirePermission("regex_scripts", "spindle.regex_scripts.get");
        const entry = regexScripts.get(scriptId);
        if (!entry) return null;
        const hasUnrestricted = grantedPermissions.has("regex_scripts_unrestricted");
        return {
          ...structuredClone(entry.dto),
          can_mutate: hasUnrestricted || entry.ownerExtensionIdentifier === manifest.identifier,
        } satisfies RegexScriptDTO;
      },
      async create(input: RegexScriptCreateDTO) {
        requirePermission("regex_scripts", "spindle.regex_scripts.create");
        const now = Math.floor(Date.now() / 1000);
        const id = crypto.randomUUID();
        const dto: Omit<RegexScriptDTO, "can_mutate"> = {
          id,
          name: input.name,
          script_id: input.script_id || id,
          find_regex: input.find_regex,
          replace_string: input.replace_string ?? "",
          flags: input.flags ?? "g",
          placement: input.placement ?? ["user_input", "ai_output"],
          scope: input.scope ?? "global",
          scope_id: input.scope_id ?? null,
          target: input.target ?? "display",
          min_depth: input.min_depth ?? null,
          max_depth: input.max_depth ?? null,
          trim_strings: input.trim_strings ?? [],
          run_on_edit: input.run_on_edit ?? false,
          substitute_macros: input.substitute_macros ?? "none",
          disabled: input.disabled ?? false,
          sort_order: input.sort_order ?? regexScripts.size,
          description: input.description ?? "",
          folder: input.folder ?? "",
          preset_id: input.preset_id ?? null,
          folder_version: input.folder_version ?? null,
          metadata: input.metadata ? cloneIpcPayload(input.metadata, "regex_scripts.create.metadata") : {},
          created_at: now,
          updated_at: now,
        };
        regexScripts.set(id, { dto, ownerExtensionIdentifier: manifest.identifier });
        return { ...structuredClone(dto), can_mutate: true } satisfies RegexScriptDTO;
      },
      async update(scriptId: string, input: RegexScriptUpdateDTO) {
        requirePermission("regex_scripts", "spindle.regex_scripts.update");
        const entry = regexScripts.get(scriptId);
        if (!entry) throw new Error(`Regex script not found: ${scriptId}`);
        const hasUnrestricted = grantedPermissions.has("regex_scripts_unrestricted");
        if (!hasUnrestricted && entry.ownerExtensionIdentifier !== manifest.identifier) {
          throw new Error(
            `${PERMISSION_DENIED_PREFIX} regex_scripts_unrestricted (cannot mutate non-owned regex script "${scriptId}")`,
          );
        }
        entry.dto = {
          ...entry.dto,
          ...cloneIpcPayload(input, "regex_scripts.update"),
          updated_at: Math.floor(Date.now() / 1000),
        };
        return { ...structuredClone(entry.dto), can_mutate: true } satisfies RegexScriptDTO;
      },
      async delete(scriptId: string) {
        requirePermission("regex_scripts", "spindle.regex_scripts.delete");
        const entry = regexScripts.get(scriptId);
        if (!entry) return false;
        const hasUnrestricted = grantedPermissions.has("regex_scripts_unrestricted");
        if (!hasUnrestricted && entry.ownerExtensionIdentifier !== manifest.identifier) {
          throw new Error(
            `${PERMISSION_DENIED_PREFIX} regex_scripts_unrestricted (cannot delete non-owned regex script "${scriptId}")`,
          );
        }
        return regexScripts.delete(scriptId);
      },
      async getActive(opts: { target: string; characterId?: string; chatId?: string }) {
        requirePermission("regex_scripts", "spindle.regex_scripts.getActive");
        const hasUnrestricted = grantedPermissions.has("regex_scripts_unrestricted");
        return [...regexScripts.values()]
          .filter((e) => !e.dto.disabled && e.dto.target === opts.target)
          .filter(
            (e) =>
              e.dto.scope === "global"
              || (e.dto.scope === "character" && e.dto.scope_id === opts.characterId)
              || (e.dto.scope === "chat" && e.dto.scope_id === opts.chatId),
          )
          .map((e): RegexScriptDTO => ({
            ...structuredClone(e.dto),
            can_mutate: hasUnrestricted || e.ownerExtensionIdentifier === manifest.identifier,
          }));
      },
    },
    databanks: {
      async list() {
        requirePermission("databanks", "spindle.databanks.list");
        return { data: [], total: 0 };
      },
    },
    memories: {
      cortex: {
        async query() {
          requirePermission("memories", "spindle.memories.cortex.query");
          return { entities: [], relations: [], chunks: [] };
        },
      },
      chatMemory: {
        async get() {
          requirePermission("memories", "spindle.memories.chatMemory.get");
          return { chunks: [] };
        },
      },
    },
    personas: {
      async list(opts?: { limit?: number; offset?: number; userId?: string }) {
        requirePermission("personas", "spindle.personas.list");
        const all = structuredClone([...personas.values()]);
        const offset = opts?.offset ?? 0;
        const limit = opts?.limit ?? 200;
        return { data: all.slice(offset, offset + limit), total: all.length };
      },
      async get(id: string) {
        requirePermission("personas", "spindle.personas.get");
        return structuredClone(personas.get(id) ?? null);
      },
      async getDefault() {
        requirePermission("personas", "spindle.personas.getDefault");
        const found = [...personas.values()].find((p) => p.is_default) ?? null;
        return structuredClone(found);
      },
      async getActive() {
        requirePermission("personas", "spindle.personas.getActive");
        return activePersonaId ? structuredClone(personas.get(activePersonaId) ?? null) : null;
      },
      async create(input: PersonaCreateDTO) {
        requirePermission("personas", "spindle.personas.create");
        const now = Math.floor(Date.now() / 1000);
        const created: PersonaDTO = {
          id: crypto.randomUUID(),
          name: input.name,
          title: input.title ?? "",
          description: input.description ?? "",
          image_id: null,
          attached_world_book_id: input.attached_world_book_id ?? null,
          folder: input.folder ?? "",
          is_default: Boolean(input.is_default),
          metadata: input.metadata ? cloneIpcPayload(input.metadata, "personas.create.metadata") : {},
          created_at: now,
          updated_at: now,
        };
        personas.set(created.id, created);
        return structuredClone(created);
      },
      async update(id: string, input: PersonaUpdateDTO) {
        requirePermission("personas", "spindle.personas.update");
        const existing = personas.get(id);
        if (!existing) throw new Error(`Persona not found: ${id}`);
        const updated: PersonaDTO = {
          ...existing,
          ...cloneIpcPayload(input, "personas.update"),
          updated_at: Math.floor(Date.now() / 1000),
        };
        personas.set(id, updated);
        return structuredClone(updated);
      },
      async delete(id: string) {
        requirePermission("personas", "spindle.personas.delete");
        return personas.delete(id);
      },
      async switchActive(personaId: string | null) {
        requirePermission("personas", "spindle.personas.switchActive");
        activePersonaId = personaId;
      },
      async getWorldBook(personaId: string) {
        requirePermission("personas", "spindle.personas.getWorldBook");
        const p = personas.get(personaId);
        if (!p?.attached_world_book_id) return null;
        return structuredClone(worldBooks.get(p.attached_world_book_id) ?? null);
      },
    },
    global_addons: {
      async list(opts?: { limit?: number; offset?: number; userId?: string }) {
        requirePermission("personas", "spindle.global_addons.list");
        const all = structuredClone([...globalAddons.values()]);
        const offset = opts?.offset ?? 0;
        const limit = opts?.limit ?? 200;
        return { data: all.slice(offset, offset + limit), total: all.length };
      },
      async get(addonId: string) {
        requirePermission("personas", "spindle.global_addons.get");
        return structuredClone(globalAddons.get(addonId) ?? null);
      },
      async update(addonId: string, input: GlobalAddonUpdateDTO) {
        requirePermission("personas", "spindle.global_addons.update");
        const existing = globalAddons.get(addonId);
        if (!existing) throw new Error(`Global add-on not found: ${addonId}`);
        const updated: GlobalAddonDTO = {
          ...existing,
          ...cloneIpcPayload(input, "global_addons.update"),
          updated_at: Math.floor(Date.now() / 1000),
        };
        globalAddons.set(addonId, updated);
        return structuredClone(updated);
      },
    },
    council: {
      async getSettings() {
        return { enabled: councilMembers.length > 0, members: structuredClone(councilMembers) };
      },
      async getMembers() {
        return structuredClone(councilMembers);
      },
      async getAvailableLumiaItems() {
        return structuredClone(lumiaItems);
      },
    },
    dlc: {
      async getCatalog() {
        return { packs: [], lumiaItems: structuredClone(lumiaItems) };
      },
    },
    events: {
      async track(
        eventName: string,
        payload?: Record<string, unknown>,
        opts?: { level?: "debug" | "info" | "warn" | "error"; chatId?: string },
      ) {
        requirePermission("event_tracking", "spindle.events.track");
        trackedEvents.push({
          id: crypto.randomUUID(),
          ts: new Date().toISOString(),
          eventName,
          level: opts?.level ?? "info",
          chatId: opts?.chatId,
          payload: payload ? cloneIpcPayload(payload, "spindle.events.track") : undefined,
        });
      },
      async query() {
        requirePermission("event_tracking", "spindle.events.query");
        return structuredClone(trackedEvents);
      },
      async replay() {
        requirePermission("event_tracking", "spindle.events.replay");
        return structuredClone(trackedEvents);
      },
      async getLatestState() {
        requirePermission("event_tracking", "spindle.events.getLatestState");
        return {};
      },
    },
    users: {
      async isVisible(userId?: string): Promise<boolean> {
        const uid = resolveUserId(userId);
        return options.userVisibility?.[uid] ?? true;
      },
      async getRole(userId?: string): Promise<"operator" | "admin" | "user"> {
        const uid = resolveUserId(userId);
        return options.userRoles?.[uid] ?? (uid === ownerUserId ? "operator" : "user");
      },
    },
    webSearch: {
      async search(req: unknown) {
        requirePermission("web_search", "spindle.webSearch.search");
        if (options.mocks?.webSearch) return options.mocks.webSearch(req);
        return { results: [], query: (req as { query?: string })?.query ?? "" };
      },
    },
    push: {
      async send() {
        requirePermission("push_notification", "spindle.push.send");
      },
    },
    decisions: {
      async listConnections() {
        requirePermission("decisions", "spindle.decisions.listConnections");
        return [];
      },
      async evaluate() {
        requirePermission("decisions", "spindle.decisions.evaluate");
        return { answers: [] };
      },
    },
    embeddings: {
      async listConnections() {
        requirePermission("embeddings", "spindle.embeddings.listConnections");
        return [];
      },
      async embed() {
        requirePermission("embeddings", "spindle.embeddings.embed");
        return { embeddings: [] };
      },
    },
    images: {
      async list(opts?: ImageListOptionsDTO) {
        requirePermission("images", "spindle.images.list");
        let items = [...storedImages.values()].map((e) => structuredClone(e.dto));
        if (opts?.onlyOwned) {
          items = items.filter((img) => img.owner_extension_identifier === manifest.identifier);
        }
        const total = items.length;
        const offset = opts?.offset ?? 0;
        const limit = opts?.limit ?? 100;
        return { data: items.slice(offset, offset + limit), total };
      },
      async get(imageId: string) {
        requirePermission("images", "spindle.images.get");
        return structuredClone(storedImages.get(imageId)?.dto ?? null);
      },
      async readBinary(imageId: string) {
        requirePermission("images", "spindle.images.readBinary");
        const item = storedImages.get(imageId);
        if (!item) throw new Error(`Image not found: ${imageId}`);
        return new Uint8Array(item.bytes);
      },
      async upload(input: ImageUploadDTO) {
        requirePermission("images", "spindle.images.upload");
        const id = `img_${crypto.randomUUID().slice(0, 8)}`;
        const dto: ImageDTO = {
          id,
          original_filename: input.filename ?? `${id}.png`,
          mime_type: input.mime_type ?? "image/png",
          width: 512,
          height: 512,
          has_thumbnail: !input.skip_thumbnail_processing,
          url: `/api/v1/images/${id}`,
          specificity: "full",
          owner_extension_identifier: manifest.identifier,
          owner_character_id: input.owner_character_id ?? null,
          owner_chat_id: input.owner_chat_id ?? null,
          created_at: Math.floor(Date.now() / 1000),
        };
        storedImages.set(id, { dto, bytes: new Uint8Array(input.data) });
        return structuredClone(dto);
      },
      async uploadFromDataUrl(
        dataUrl: string,
        originalFilenameOrOpts?: string | ImageUploadFromDataUrlOptionsDTO,
      ) {
        requirePermission("images", "spindle.images.uploadFromDataUrl");
        if (!dataUrl.startsWith("data:")) {
          throw new Error("Invalid data URL passed to spindle.images.uploadFromDataUrl");
        }
        const mimeMatch = dataUrl.match(/^data:([^;,]+)/);
        const mimeType = mimeMatch?.[1] ?? "image/png";
        const filename = typeof originalFilenameOrOpts === "string"
          ? originalFilenameOrOpts
          : originalFilenameOrOpts?.originalFilename ?? "upload.png";
        const id = `img_${crypto.randomUUID().slice(0, 8)}`;
        const dto: ImageDTO = {
          id,
          original_filename: filename,
          mime_type: mimeType,
          width: 512,
          height: 512,
          has_thumbnail: true,
          url: `/api/v1/images/${id}`,
          specificity: "full",
          owner_extension_identifier: manifest.identifier,
          owner_character_id: null,
          owner_chat_id: null,
          created_at: Math.floor(Date.now() / 1000),
        };
        const commaIdx = dataUrl.indexOf(",");
        const rawBytes =
          commaIdx !== -1 && dataUrl.slice(0, commaIdx).includes(";base64")
            ? new Uint8Array(Buffer.from(dataUrl.slice(commaIdx + 1), "base64"))
            : new TextEncoder().encode(dataUrl);
        storedImages.set(id, { dto, bytes: rawBytes });
        return structuredClone(dto);
      },
      async delete(imageId: string) {
        requirePermission("images", "spindle.images.delete");
        return storedImages.delete(imageId);
      },
      async deleteMany(imageIds: string[]) {
        requirePermission("images", "spindle.images.deleteMany");
        let count = 0;
        for (const id of imageIds) {
          if (storedImages.delete(id)) count += 1;
        }
        return count;
      },
    },
    imageGen: {
      async listProviders() {
        requirePermission("image_gen", "spindle.imageGen.listProviders");
        return [];
      },
    },
    media: {
      async convertAudio() {
        requirePermission("media", "spindle.media.convertAudio");
        return { path: "", mimeType: "audio/mpeg", sizeBytes: 0 };
      },
    },
    theme: {
      async applyPalette() {
        requirePermission("app_manipulation", "spindle.theme.applyPalette");
      },
    },
    oauth: {
      registerCallback() {
        requirePermission("oauth", "spindle.oauth.registerCallback");
        return () => {};
      },
    },
    tokens: {
      async count(text: string) {
        return { tokens: Math.ceil(String(text).length / 4), source: "mock" };
      },
    },
    macros: {
      async resolve(template: string) {
        return { text: template, volatile: false };
      },
    },
    commands: {
      register() {
        return () => {};
      },
    },
    modal: {
      async open() {
        return { openRequestId: crypto.randomUUID(), dismissedBy: "user" as const };
      },
      async close() {},
      async confirm() {
        return { confirmed: true };
      },
    },
    prompt: {
      async input() {
        return { value: null, cancelled: true };
      },
    },
    ui: {
      async listTabs() {
        return [];
      },
    },
    textEditor: {
      async open() {
        return { content: "", saved: false };
      },
    },
    frontendProcesses: {
      async spawn() {
        throw new Error("frontendProcesses.spawn is not mocked in unit backend bench");
      },
      async list() {
        return [];
      },
    },
    backendProcesses: {
      async spawn() {
        throw new Error("backendProcesses.spawn is not mocked in unit backend bench");
      },
      async list() {
        return [];
      },
    },
    promptRegex: {
      registerHandledChat() {
        return () => {};
      },
    },
    runtimeState: {
      async getChatState() {
        return null;
      },
    },
    async assemble() {
      requirePermission("generation", "spindle.assemble");
      return { messages: [], breakdown: [] };
    },
  };

  return {
    spindle: spindleApi as unknown as SpindleAPI,
    manifest,
    logs,
    toasts,
    sentToFrontend,
    permissionDenials,
    trackedEvents,
    registeredTools,
    registerPeerRpcEndpoint(endpoint, handlerOrValue, opts) {
      const fq = endpoint.trim();
      const ownerExtensionId = opts?.ownerExtensionId ?? (fq.includes(".") ? fq.split(".")[0]! : "peer_extension");
      const ownerPermissions = [...(opts?.ownerPermissions ?? opts?.policy?.requires ?? [])];
      if (typeof handlerOrValue === "function") {
        rpcStates.delete(fq);
        rpcHandlers.set(fq, {
          ownerExtensionId,
          ownerPermissions,
          policy: opts?.policy ? { requires: opts.policy.requires ? [...opts.policy.requires] : undefined } : undefined,
          handler: handlerOrValue as (ctx: SharedRpcRequestContextDTO) => unknown | Promise<unknown>,
        });
      } else {
        rpcHandlers.delete(fq);
        rpcStates.set(fq, {
          ownerExtensionId,
          ownerPermissions,
          policy: opts?.policy ? { requires: opts.policy.requires ? [...opts.policy.requires] : undefined } : undefined,
          value: handlerOrValue === undefined ? undefined : cloneIpcPayload(handlerOrValue, `registerPeerRpcEndpoint("${fq}")`),
        });
      }
    },
    unregisterPeerRpcEndpoint(endpoint) {
      const fq = endpoint.trim();
      rpcStates.delete(fq);
      rpcHandlers.delete(fq);
    },
    async dialRpcAsExtension<T = unknown>(
      endpoint: string,
      opts?: { requesterExtensionId?: string; grantedPermissions?: string[] },
    ): Promise<T> {
      return (await readRpcEndpoint(
        endpoint,
        opts?.requesterExtensionId ?? "lumiagent",
        opts?.grantedPermissions ?? ["characters", "personas", "chats", "regex_scripts"],
      )) as T;
    },
    listRegisteredRpcEndpoints() {
      const out: Array<{
        endpoint: string;
        kind: "state" | "handler";
        ownerExtensionId: string;
        policy?: SharedRpcEndpointPolicyDTO;
      }> = [];
      for (const [endpoint, entry] of rpcHandlers) {
        out.push({ endpoint, kind: "handler", ownerExtensionId: entry.ownerExtensionId, policy: entry.policy });
      }
      for (const [endpoint, entry] of rpcStates) {
        out.push({ endpoint, kind: "state", ownerExtensionId: entry.ownerExtensionId, policy: entry.policy });
      }
      return out.sort((a, b) => a.endpoint.localeCompare(b.endpoint));
    },

    async loadBackendModule(modulePath: string, opts?: { keepSandbox?: boolean }) {
      activeSandboxRestore?.();
      activeSandboxRestore = null;
      (globalThis as Record<string, unknown>).spindle = spindleApi;
      const sandbox = installBackendRuntimeSandbox();
      try {
        loadSeq += 1;
        const abs = resolve(modulePath);
        await import(`${abs}?spindle_bench=${loadSeq}`);
        if (opts?.keepSandbox) {
          activeSandboxRestore = sandbox.restore;
        } else {
          sandbox.restore();
        }
      } catch (err) {
        sandbox.restore();
        throw err;
      }
    },

    async shutdown() {
      activeSandboxRestore?.();
      activeSandboxRestore = null;
      registeredMacros.clear();
      registeredTools.clear();
      interceptors.length = 0;
      contextHandlers.length = 0;
      macroInterceptor = null;
      worldInfoInterceptor = null;
      messageContentProcessor = null;
      eventListeners.clear();
      permChangedListeners.clear();
      permDeniedListeners.clear();
      frontendMsgHandlers.clear();
    },

    grantPermission(permission: string) {
      assertDeclaredPermission(permission, `bench.grantPermission("${permission}")`);
      if (grantedPermissions.has(permission)) return;
      grantedPermissions.add(permission);
      notifyPermissionChange(permission, true);
    },

    revokePermission(permission: string) {
      if (!grantedPermissions.has(permission)) return;
      grantedPermissions.delete(permission);
      notifyPermissionChange(permission, false);
    },

    getGrantedPermissions() {
      return [...grantedPermissions];
    },

    emitEvent(event: string, payload: unknown, userId?: string) {
      emitLocalEvent(event, payload, userId);
    },

    async deliverFrontendMessage(payload: unknown, userId: string, frontendSessionId?: string) {
      const cloned = cloneIpcPayload(payload, "ctx.sendToBackend");
      if (frontendSessionId) {
        let sessions = activeFrontendSessions.get(userId);
        if (!sessions) {
          sessions = new Set();
          activeFrontendSessions.set(userId, sessions);
        }
        sessions.add(frontendSessionId);
      }
      activeFrontendMessageUserId = userId;
      try {
        for (const handler of [...frontendMsgHandlers]) {
          await handler(cloned, userId, frontendSessionId);
        }
      } finally {
        activeFrontendMessageUserId = null;
      }
    },

    registerActiveFrontendSession(userId: string, sessionId: string) {
      let set = activeFrontendSessions.get(userId);
      if (!set) {
        set = new Set();
        activeFrontendSessions.set(userId, set);
      }
      set.add(sessionId);
    },

    closeFrontendSession(userId: string, sessionId: string) {
      activeFrontendSessions.get(userId)?.delete(sessionId);
      emitLocalEvent("FRONTEND_SESSION_CLOSED", { frontendSessionId: sessionId }, userId);
    },

    async resolveMacro(name: string, opts?: { commit?: boolean; chatId?: string; args?: string[] }): Promise<string> {
      const reg = registeredMacros.get(name);
      if (!reg) {
        throw new Error(`Macro "${name}" is not registered`);
      }
      if (reg.hasPushedValue) {
        return reg.pushedValue ?? "";
      }
      const handler = reg.def.handler as unknown;
      if (typeof handler === "function") {
        const ctx: MacroInvocationContextDTO = {
          commit: opts?.commit ?? true,
          chatId: opts?.chatId,
          args: opts?.args ?? [],
        };
        const out = await Promise.race([
          Promise.resolve((handler as (c: MacroInvocationContextDTO) => unknown)(ctx)),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`Pull macro "${name}" exceeded 5000ms timeout`)), 5000),
          ),
        ]);
        return out == null ? "" : String(out);
      }
      return typeof handler === "string" ? handler : "";
    },

    async runContextHandlers(context: Record<string, unknown>): Promise<Record<string, unknown>> {
      let current = cloneIpcPayload(context, "contextHandler.input");
      for (const ch of contextHandlers) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(new Error("Context handler timed out")), ch.timeoutMs);
        try {
          const result = await Promise.race([
            ch.handler(current, controller.signal),
            new Promise<never>((_, reject) => {
              controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
            }),
          ]);
          if (result && typeof result === "object") {
            current = cloneIpcPayload(result as Record<string, unknown>, "contextHandler.output");
            if ((current as { cancelGeneration?: boolean }).cancelGeneration === true) {
              return current;
            }
          }
        } catch (err) {
          if (ch.required) throw err;
        } finally {
          clearTimeout(timer);
        }
      }
      return current;
    },

    async runInterceptors(
      messages: LlmMessageDTO[],
      ctx?: Partial<InterceptorContextDTO> & Record<string, unknown>,
    ) {
      let currentMessages = cloneIpcPayload(messages, "interceptor.input.messages");
      let mergedParameters: Record<string, unknown> | undefined;
      const breakdown: Array<{
        messageIndex: number;
        name: string;
        role: LlmMessageDTO["role"];
        content: string;
        extensionId: string;
        extensionName: string;
      }> = [];
      const warnings: string[] = [];

      const fullContext = {
        chatId: ctx?.chatId ?? "chat-1",
        generationType: ctx?.generationType ?? "normal",
        isDryRun: ctx?.isDryRun ?? false,
        ...ctx,
      } as InterceptorContextDTO;

      const rawBudget = manifest.interceptorTimeoutMs ?? 10_000;
      const timeoutMs = Math.max(1000, Math.min(300_000, rawBudget));

      for (const item of interceptors) {
        if (item.match?.generationTypes?.length) {
          if (!item.match.generationTypes.includes(fullContext.generationType as never)) continue;
        }
        if (item.match?.isDryRun !== undefined && fullContext.isDryRun !== item.match.isDryRun) {
          continue;
        }

        const out = await Promise.race([
          item.handler(structuredClone(currentMessages), fullContext),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`Interceptor exceeded timeout (${timeoutMs}ms)`)), timeoutMs),
          ),
        ]);

        if (Array.isArray(out)) {
          currentMessages = cloneIpcPayload(out, "interceptor.return.messages");
          continue;
        }
        if (!out || typeof out !== "object" || !Array.isArray(out.messages)) {
          throw new Error("Interceptor must return LlmMessageDTO[] or InterceptorResultDTO");
        }
        currentMessages = cloneIpcPayload(out.messages, "interceptor.return.messages");

        if (out.parameters !== undefined) {
          if (grantedPermissions.has("generation_parameters")) {
            mergedParameters = {
              ...(mergedParameters ?? {}),
              ...cloneIpcPayload(out.parameters, "interceptor.return.parameters"),
            };
          } else {
            warnings.push(
              'Interceptor returned "parameters" without granted "generation_parameters" permission — parameters were stripped by host.',
            );
          }
        }

        if (Array.isArray(out.breakdown)) {
          for (const entry of out.breakdown) {
            if (
              typeof entry.messageIndex !== "number"
              || !Number.isInteger(entry.messageIndex)
              || entry.messageIndex < 0
              || entry.messageIndex >= currentMessages.length
            ) {
              throw new Error(
                `Invalid interceptor breakdown.messageIndex (${entry.messageIndex}) for messages length ${currentMessages.length}`,
              );
            }
            const targetMsg = currentMessages[entry.messageIndex];
            breakdown.push({
              messageIndex: entry.messageIndex,
              name: entry.name || manifest.name,
              role: targetMsg.role,
              content:
                typeof targetMsg.content === "string"
                  ? targetMsg.content
                  : JSON.stringify(targetMsg.content),
              extensionId: manifest.identifier,
              extensionName: manifest.name,
            });
          }
        }
      }

      return {
        messages: currentMessages,
        parameters: mergedParameters,
        breakdown,
        warnings,
      };
    },

    async invokeTool(
      name: string,
      args: Record<string, unknown>,
      opts?: { userId?: string; councilMember?: CouncilMemberContext; contextMessages?: LlmMessageDTO[] },
    ): Promise<string> {
      const tool = registeredTools.get(name);
      if (!tool) throw new Error(`Tool "${name}" is not registered`);

      // Match Lumiverse worker-host stripping of spoofing userId fields from args
      const sanitizedArgs = cloneIpcPayload(args, `tool("${name}").args`);
      delete sanitizedArgs.__userId;
      delete sanitizedArgs.__user_id;
      delete sanitizedArgs.userId;

      const payload: ToolInvocationPayloadDTO = {
        toolName: name,
        args: sanitizedArgs,
        requestId: crypto.randomUUID(),
        councilMember: opts?.councilMember,
        contextMessages: opts?.contextMessages,
      };

      const handlers = eventListeners.get("TOOL_INVOCATION");
      if (!handlers || handlers.size === 0) {
        throw new Error(`No TOOL_INVOCATION listener registered for tool "${name}"`);
      }

      let lastResult = "";
      for (const h of [...handlers]) {
        const res = await (h as (p: ToolInvocationPayloadDTO, uid?: string) => unknown)(
          payload,
          opts?.userId ?? ownerUserId,
        );
        if (res !== undefined && res !== null) {
          lastResult = String(res);
        }
      }
      return lastResult;
    },

    async runMessageContentProcessors(
      ctx: MessageContentProcessorCtxDTO,
    ): Promise<{ content: string; extra?: Record<string, unknown> }> {
      let content = ctx.content;
      let extra = ctx.extra ? structuredClone(ctx.extra) : undefined;
      if (messageContentProcessor) {
        const res = (await messageContentProcessor({ ...ctx, content, extra })) as
          | MessageContentProcessorResultDTO
          | void
          | undefined;
        if (res && typeof res === "object") {
          if (typeof res.content === "string") content = res.content;
          if (res.extra && typeof res.extra === "object" && ctx.origin !== "render" && ctx.origin !== "swipe_add" && ctx.origin !== "swipe_update") {
            extra = cloneIpcPayload(res.extra, "messageContentProcessor.extra");
          }
        }
      }
      return { content, extra };
    },

    seedConnection(profile: ConnectionProfileDTO) {
      connections.push(structuredClone(profile));
    },
    seedCharacter(character: CharacterDTO) {
      characters.set(character.id, structuredClone(character));
    },
    seedChat(chat: ChatDTO, messages: ChatMessageDTO[] = []) {
      chats.set(chat.id, { chat: structuredClone(chat), messages: structuredClone(messages) });
      if (!activeChatId) activeChatId = chat.id;
    },
    seedWorldBook(wb: WorldBookDTO) {
      worldBooks.set(wb.id, structuredClone(wb));
    },
    seedPersona(persona: PersonaDTO) {
      personas.set(persona.id, structuredClone(persona));
      if (!activePersonaId) activePersonaId = persona.id;
    },
    seedGlobalAddon(addon: GlobalAddonDTO) {
      globalAddons.set(addon.id, structuredClone(addon));
    },
    seedRegexScript(
      script: Omit<RegexScriptDTO, "can_mutate"> & { owner_extension_identifier?: string | null },
    ) {
      const { owner_extension_identifier, ...dto } = script;
      regexScripts.set(dto.id, {
        dto: structuredClone(dto),
        ownerExtensionIdentifier: owner_extension_identifier ?? null,
      });
    },
    seedImage(image: ImageDTO, bytes: Uint8Array = new Uint8Array([137, 80, 78, 71])) {
      storedImages.set(image.id, { dto: structuredClone(image), bytes: new Uint8Array(bytes) });
    },
    setActivePersona(personaId: string | null) {
      activePersonaId = personaId;
    },
    setActiveChat(chatId: string | null) {
      activeChatId = chatId;
    },
    listRegexScriptsSnapshot(): RegexScriptDTO[] {
      const hasUnrestricted = grantedPermissions.has("regex_scripts_unrestricted");
      return [...regexScripts.values()].map((e) => ({
        ...structuredClone(e.dto),
        can_mutate: hasUnrestricted || e.ownerExtensionIdentifier === manifest.identifier,
      }));
    },
    listImagesSnapshot(): ImageDTO[] {
      return [...storedImages.values()].map((e) => structuredClone(e.dto));
    },
    seedCouncilMembers(members: CouncilMemberContext[], items: LumiaItemDTO[] = []) {
      councilMembers = structuredClone(members);
      lumiaItems = structuredClone(items);
    },
  };
}
