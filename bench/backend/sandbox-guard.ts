const BLOCKED_BUN_APIS = [
  "file",
  "write",
  "spawn",
  "spawnSync",
  "serve",
  "connect",
  "listen",
  "openInEditor",
  "fetch",
] as const;

const BLOCKED_PROCESS_APIS = [
  "exit",
  "kill",
  "chdir",
  "dlopen",
  "abort",
] as const;

const SENSITIVE_ENV_PATTERNS = [
  /^LUMIVERSE_/i,
  /^AUTH_/i,
  /SECRET/i,
  /PASSWORD/i,
  /PRIVATE_KEY/i,
  /ENCRYPTION_KEY/i,
  /API_KEY/i,
  /TOKEN/i,
  /^HOME$/i,
  /^USERPROFILE$/i,
  /^SSH_/i,
];

function isSensitiveEnvKey(key: string): boolean {
  return SENSITIVE_ENV_PATTERNS.some((pattern) => pattern.test(key));
}

function createMaskedEnv(rawEnv: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return new Proxy(rawEnv, {
    get(target, prop) {
      if (typeof prop === "string" && isSensitiveEnvKey(prop)) {
        return undefined;
      }
      return (target as Record<string | symbol, unknown>)[prop];
    },
    set(target, prop, value) {
      if (typeof prop === "string" && isSensitiveEnvKey(prop)) {
        throw new Error(`Setting sensitive env var '${prop}' is blocked in extension context`);
      }
      (target as Record<string | symbol, unknown>)[prop] = value;
      return true;
    },
    ownKeys(target) {
      return Reflect.ownKeys(target).filter((k) => typeof k !== "string" || !isSensitiveEnvKey(k));
    },
    getOwnPropertyDescriptor(target, prop) {
      if (typeof prop === "string" && isSensitiveEnvKey(prop)) {
        return undefined;
      }
      return Reflect.getOwnPropertyDescriptor(target, prop);
    },
  });
}

export interface SandboxGuardHandle {
  restore(): void;
}

/**
 * Installs a reversible cooperative runtime sandbox matching Lumiverse's
 * `worker-runtime-sandbox.ts`. Uses configurable descriptors so tests can
 * cleanly restore globals via `restore()`.
 */
export function installBackendRuntimeSandbox(): SandboxGuardHandle {
  const restorerList: Array<() => void> = [];

  const patchProperty = (
    target: object,
    prop: string | symbol,
    value: unknown,
  ): void => {
    const prev = Object.getOwnPropertyDescriptor(target, prop);
    try {
      Object.defineProperty(target, prop, {
        value,
        writable: true,
        configurable: true,
        enumerable: prev?.enumerable ?? false,
      });
      restorerList.push(() => {
        try {
          if (prev) {
            Object.defineProperty(target, prop, prev);
          } else {
            delete (target as Record<string | symbol, unknown>)[prop];
          }
        } catch {
          // ignore if host environment locked property
        }
      });
    } catch {
      // non-configurable in host runtime
    }
  };

  // 1. Block native fetch
  patchProperty(globalThis, "fetch", function blockedFetch(): never {
    throw new Error("fetch is disabled in extension context; use spindle.cors() instead");
  });

  // 2. Block eval
  patchProperty(globalThis, "eval", function blockedEval(): never {
    throw new Error("eval is disabled in extension context");
  });

  // 3. Block Function constructor while preserving Function.prototype methods
  const originalFunction = globalThis.Function;
  const originalProtoCtorDesc = Object.getOwnPropertyDescriptor(Function.prototype, "constructor");
  const blockedFunction = function blockedFunctionCtor(): never {
    throw new Error("Function constructor is disabled in extension context");
  };
  try {
    const blockedProto = Object.create(Object.getPrototypeOf(originalFunction.prototype));
    Object.defineProperties(blockedProto, Object.getOwnPropertyDescriptors(originalFunction.prototype));
    Object.defineProperty(blockedProto, "constructor", {
      value: blockedFunction,
      writable: true,
      configurable: true,
    });
    blockedFunction.prototype = blockedProto;
    patchProperty(globalThis, "Function", blockedFunction);
    Object.defineProperty(originalFunction.prototype, "constructor", {
      value: blockedFunction,
      writable: true,
      configurable: true,
    });
    restorerList.push(() => {
      try {
        if (originalProtoCtorDesc) {
          Object.defineProperty(originalFunction.prototype, "constructor", originalProtoCtorDesc);
        }
      } catch {
        // ignore
      }
    });
  } catch {
    // ignore
  }

  // 4. Block dangerous Bun APIs
  if (typeof Bun !== "undefined") {
    for (const api of BLOCKED_BUN_APIS) {
      if (api in Bun) {
        patchProperty(Bun, api, function blockedBunApi(): never {
          throw new Error(`Bun.${api} is disabled in extension context`);
        });
      }
    }
  }

  // 5. Block dangerous process APIs + mask env
  if (typeof process !== "undefined") {
    for (const api of BLOCKED_PROCESS_APIS) {
      if (api in process) {
        patchProperty(process, api, function blockedProcessApi(): never {
          throw new Error(`process.${api} is disabled in extension context`);
        });
      }
    }
    patchProperty(process, "env", createMaskedEnv(process.env));
  }

  let restored = false;
  return {
    restore() {
      if (restored) return;
      restored = true;
      for (let i = restorerList.length - 1; i >= 0; i -= 1) {
        restorerList[i]();
      }
    },
  };
}

export async function withBackendRuntimeSandbox<T>(fn: () => Promise<T> | T): Promise<T> {
  const guard = installBackendRuntimeSandbox();
  try {
    return await fn();
  } finally {
    guard.restore();
  }
}
