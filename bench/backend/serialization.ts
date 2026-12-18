export class NonSerializablePayloadError extends Error {
  readonly contextLabel: string;
  readonly reason: string;

  constructor(contextLabel: string, reason: string) {
    super(`IPC payload is not safely JSON-serializable in ${contextLabel}: ${reason}`);
    this.name = "NonSerializablePayloadError";
    this.contextLabel = contextLabel;
    this.reason = reason;
  }
}

function inspectSerializable(
  value: unknown,
  path: string,
  ancestors: Set<object>,
  contextLabel: string,
): void {
  if (value === null || value === undefined) return;
  const t = typeof value;
  if (t === "string" || t === "boolean") return;
  if (t === "number") {
    if (!Number.isFinite(value)) {
      throw new NonSerializablePayloadError(
        contextLabel,
        `${path} is ${String(value)} (becomes null across JSON IPC)`,
      );
    }
    return;
  }
  if (t === "bigint") {
    throw new NonSerializablePayloadError(contextLabel, `${path} is BigInt (JSON.stringify throws)`);
  }
  if (t === "function") {
    throw new NonSerializablePayloadError(contextLabel, `${path} is a function (dropped by JSON IPC)`);
  }
  if (t === "symbol") {
    throw new NonSerializablePayloadError(contextLabel, `${path} is a Symbol (dropped by JSON IPC)`);
  }

  if (typeof value === "object") {
    if (ancestors.has(value)) {
      throw new NonSerializablePayloadError(contextLabel, `${path} has a circular reference`);
    }
    if (value instanceof Date || value instanceof RegExp || value instanceof Map || value instanceof Set || value instanceof Error) {
      throw new NonSerializablePayloadError(
        contextLabel,
        `${path} is an instance of ${value.constructor.name} which loses type across JSON IPC`,
      );
    }
    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
      throw new NonSerializablePayloadError(
        contextLabel,
        `${path} is binary data (${value.constructor.name}); use dedicated binary/upload APIs instead of JSON IPC`,
      );
    }

    ancestors.add(value);
    try {
      if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i += 1) {
          if (value[i] === undefined) {
            throw new NonSerializablePayloadError(
              contextLabel,
              `${path}[${i}] is undefined (becomes null in JSON arrays)`,
            );
          }
          inspectSerializable(value[i], `${path}[${i}]`, ancestors, contextLabel);
        }
        return;
      }

      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) {
        throw new NonSerializablePayloadError(
          contextLabel,
          `${path} has non-plain prototype (${proto?.constructor?.name ?? "unknown"})`,
        );
      }

      for (const [key, entry] of Object.entries(value)) {
        if (typeof entry === "function" || typeof entry === "symbol") {
          throw new NonSerializablePayloadError(
            contextLabel,
            `${path}.${key} is a ${typeof entry} (dropped across JSON IPC)`,
          );
        }
        if (entry === undefined) continue; // omitted like standard JSON
        inspectSerializable(entry, `${path}.${key}`, ancestors, contextLabel);
      }
    } finally {
      ancestors.delete(value);
    }
  }
}

export function assertJsonSerializable(value: unknown, contextLabel: string): void {
  if (value === undefined) return;
  inspectSerializable(value, "$", new Set(), contextLabel);
}

export function cloneIpcPayload<T>(value: T, contextLabel: string): T {
  if (value === undefined) return undefined as T;
  assertJsonSerializable(value, contextLabel);
  const serialized = JSON.stringify(value);
  return (serialized === undefined ? undefined : JSON.parse(serialized)) as T;
}
