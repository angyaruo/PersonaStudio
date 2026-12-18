import type { SpindleManifest } from "lumiverse-spindle-types";
import {
  createSpindleBackendBench,
  type SentFrontendRecord,
  type SpindleBackendBench,
  type SpindleBackendBenchOptions,
} from "../backend/mock-spindle-host";
import {
  createSpindleFrontendBench,
  type SpindleFrontendBench,
  type SpindleFrontendBenchOptions,
  type TeardownAuditReport,
} from "../frontend/mock-frontend-host";

export interface FullStackBenchOptions {
  manifest: SpindleManifest;
  repoDir?: string;
  installScope?: "operator" | "user";
  ownerUserId?: string;
  initialGrantMode?: SpindleBackendBenchOptions["initialGrantMode"];
  strictManifestPermissions?: boolean;
  strictUserRouting?: boolean;
  strictSanitization?: boolean;
  mocks?: SpindleBackendBenchOptions["mocks"];
}

export interface OpenFrontendSessionOptions {
  userId?: string;
  sessionId?: string;
  frontendModulePath?: string;
  activeChat?: SpindleFrontendBenchOptions["activeChat"];
  initialMessages?: SpindleFrontendBenchOptions["initialMessages"];
  /** If true (default), opening another primary session for the same user unloads the previous tab just like Lumiverse. */
  supersedeExistingPrimary?: boolean;
}

export interface FullStackSpindleBench {
  readonly backend: SpindleBackendBench;
  readonly sessions: Map<string, SpindleFrontendBench>;

  loadBackend(modulePath: string): Promise<void>;
  openSession(opts?: OpenFrontendSessionOptions): Promise<SpindleFrontendBench>;
  closeSession(sessionId: string): Promise<TeardownAuditReport | null>;
  flush(): Promise<void>;

  grantPermission(permission: string): void;
  revokePermission(permission: string): void;
  shutdown(): Promise<Map<string, TeardownAuditReport>>;
}

export function createFullStackSpindleBench(options: FullStackBenchOptions): FullStackSpindleBench {
  const sessions = new Map<string, SpindleFrontendBench>();
  const primarySessionByUser = new Map<string, string>();
  const pendingDeliveries = new Set<Promise<void>>();
  const installScope = options.installScope ?? "operator";
  const ownerUserId = options.ownerUserId ?? "user-owner";

  const relayToFrontend = (record: SentFrontendRecord) => {
    for (const [sid, fe] of sessions) {
      if (!fe.isActive()) continue;
      if (record.frontendSessionId) {
        if (sid === record.frontendSessionId && (!record.userId || fe.userId === record.userId)) {
          fe.deliverBackendMessage(record.payload);
        }
        continue;
      }
      if (record.broadcast) {
        fe.deliverBackendMessage(record.payload);
        continue;
      }
      if (installScope === "user" || fe.userId === record.userId) {
        fe.deliverBackendMessage(record.payload);
      }
    }
  };

  const backend = createSpindleBackendBench({
    manifest: options.manifest,
    repoDir: options.repoDir,
    installScope,
    ownerUserId,
    initialGrantMode: options.initialGrantMode,
    strictManifestPermissions: options.strictManifestPermissions,
    strictUserRouting: options.strictUserRouting,
    mocks: options.mocks,
    onSendToFrontend: relayToFrontend,
  });

  async function closeSession(sessionId: string): Promise<TeardownAuditReport | null> {
    const fe = sessions.get(sessionId);
    if (!fe) return null;
    const report = await fe.unload();
    sessions.delete(sessionId);
    if (primarySessionByUser.get(fe.userId) === sessionId) {
      primarySessionByUser.delete(fe.userId);
    }
    backend.closeFrontendSession(fe.userId, sessionId);
    return report;
  }

  async function openSession(opts: OpenFrontendSessionOptions = {}): Promise<SpindleFrontendBench> {
    const userId = installScope === "user" ? ownerUserId : (opts.userId ?? ownerUserId);
    const sessionId = opts.sessionId ?? `tab-${crypto.randomUUID()}`;

    if (opts.supersedeExistingPrimary !== false) {
      const prevPrimary = primarySessionByUser.get(userId);
      if (prevPrimary && sessions.has(prevPrimary)) {
        await closeSession(prevPrimary);
      }
    }

    const fe = createSpindleFrontendBench({
      manifest: options.manifest,
      userId,
      frontendSessionId: sessionId,
      initialGrantedPermissions: backend.getGrantedPermissions(),
      strictSanitization: options.strictSanitization ?? true,
      strictManifestPermissions: options.strictManifestPermissions ?? true,
      activeChat: opts.activeChat,
      initialMessages: opts.initialMessages,
      onSendToBackend: (payload) => {
        const p = backend.deliverFrontendMessage(payload, userId, sessionId).finally(() => {
          pendingDeliveries.delete(p);
        });
        pendingDeliveries.add(p);
      },
    });

    sessions.set(sessionId, fe);
    primarySessionByUser.set(userId, sessionId);
    backend.registerActiveFrontendSession(userId, sessionId);

    if (opts.frontendModulePath) {
      await fe.loadFrontendModule(opts.frontendModulePath);
    }
    return fe;
  }

  async function flush(): Promise<void> {
    while (pendingDeliveries.size > 0) {
      await Promise.all([...pendingDeliveries]);
    }
  }

  return {
    backend,
    sessions,

    async loadBackend(modulePath: string) {
      await backend.loadBackendModule(modulePath);
    },

    openSession,
    closeSession,
    flush,

    grantPermission(permission: string) {
      backend.grantPermission(permission);
      for (const fe of sessions.values()) {
        fe.grantPermission(permission);
      }
    },

    revokePermission(permission: string) {
      backend.revokePermission(permission);
      for (const fe of sessions.values()) {
        fe.revokePermission(permission);
      }
    },

    async shutdown() {
      await flush();
      const reports = new Map<string, TeardownAuditReport>();
      for (const [sid] of [...sessions]) {
        const rep = await closeSession(sid);
        if (rep) reports.set(sid, rep);
      }
      await backend.shutdown();
      return reports;
    },
  };
}
