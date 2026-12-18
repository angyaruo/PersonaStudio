import type { SpindleAPI } from "lumiverse-spindle-types";
import {
  USER_STORE_FILE,
  createDefaultUserStore,
  normalizeUserStore,
  type PersonaStudioUserStore,
} from "../shared/types";

export class PerUserStoreManager {
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly activeChatByUser = new Map<string, string | null>();
  private readonly activePersonaByUser = new Map<string, string | null>();
  private readonly knownUsers = new Set<string>();

  constructor(private readonly spindle: SpindleAPI) {}

  trackUser(userId: string): void {
    if (userId) this.knownUsers.add(userId);
  }

  listTrackedUsers(): string[] {
    return [...this.knownUsers];
  }

  getActiveChatId(userId: string): string | null {
    return this.activeChatByUser.get(userId) ?? null;
  }

  setActiveChatId(userId: string, chatId: string | null): void {
    this.trackUser(userId);
    this.activeChatByUser.set(userId, chatId);
  }

  getActivePersonaId(userId: string): string | null {
    return this.activePersonaByUser.get(userId) ?? null;
  }

  setActivePersonaId(userId: string, personaId: string | null): void {
    this.trackUser(userId);
    this.activePersonaByUser.set(userId, personaId);
  }

  private enqueue<T>(userId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(userId) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    const settled = next.then(
      () => undefined,
      () => undefined,
    );
    this.queues.set(userId, settled);
    return next;
  }

  async read(userId: string): Promise<PersonaStudioUserStore> {
    this.trackUser(userId);
    const raw = await this.spindle.userStorage.getJson<unknown>(USER_STORE_FILE, {
      fallback: createDefaultUserStore(),
      userId,
    });
    return normalizeUserStore(raw);
  }

  async mutate<T>(
    userId: string,
    mutator: (store: PersonaStudioUserStore) => T | Promise<T>,
  ): Promise<{ store: PersonaStudioUserStore; result: T }> {
    this.trackUser(userId);
    return this.enqueue(userId, async () => {
      const store = await this.read(userId);
      const result = await mutator(store);
      await this.spindle.userStorage.setJson(USER_STORE_FILE, store, {
        indent: 2,
        userId,
      });
      return { store, result };
    });
  }
}
