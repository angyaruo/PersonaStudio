import { isValidCapability, type SpindleCapability, type SpindleManifest } from "lumiverse-spindle-types";

type BackendSafetyCheck = {
  label: string;
  regex: RegExp;
};

type SourceSpan = { start: number; end: number };
type ScannableSource = { text: string; ignoredSpans: SourceSpan[] };

const DANGEROUS_MODULE_LABELS = new Map<string, string>([
  ["fs", "filesystem module access"],
  ["fs/promises", "filesystem module access"],
  ["node:fs", "filesystem module access"],
  ["node:fs/promises", "filesystem module access"],
  ["child_process", "subprocess module access"],
  ["node:child_process", "subprocess module access"],
  ["net", "direct socket module access"],
  ["tls", "direct socket module access"],
  ["dgram", "direct socket module access"],
  ["http", "direct socket module access"],
  ["https", "direct socket module access"],
  ["node:net", "direct socket module access"],
  ["node:tls", "direct socket module access"],
  ["node:dgram", "direct socket module access"],
  ["node:http", "direct socket module access"],
  ["node:https", "direct socket module access"],
  ["worker_threads", "worker or cluster module access"],
  ["cluster", "worker or cluster module access"],
  ["node:worker_threads", "worker or cluster module access"],
  ["node:cluster", "worker or cluster module access"],
  ["bun:sqlite", "direct SQLite module access"],
  ["node:sqlite", "direct SQLite module access"],
  ["bun", "dangerous Bun system API usage"],
  ["node-fetch", "direct fetch API usage"],
  ["undici", "direct fetch API usage"],
  ["cross-fetch", "direct fetch API usage"],
]);

const DANGEROUS_BUN_PROPERTIES = new Set([
  "file",
  "write",
  "spawn",
  "spawnSync",
  "serve",
  "connect",
  "listen",
  "fetch",
]);
const DANGEROUS_PROCESS_PROPERTIES = new Set(["env", "exit", "kill", "chdir", "dlopen"]);
const FETCH_PROPERTIES = new Set(["fetch"]);
const FETCH_GLOBALS = ["globalThis", "global", "self"] as const;

const DANGEROUS_BACKEND_CHECKS: BackendSafetyCheck[] = [
  {
    label: "filesystem module access",
    regex:
      /(?:from\s*["'`](?:node:)?fs(?:\/promises)?["'`]|require\s*\(\s*["'`](?:node:)?fs(?:\/promises)?["'`]\s*\)|import\s*\(\s*["'`](?:node:)?fs(?:\/promises)?["'`]\s*\))/,
  },
  {
    label: "subprocess module access",
    regex:
      /(?:from\s*["'`](?:node:)?child_process["'`]|require\s*\(\s*["'`](?:node:)?child_process["'`]\s*\)|import\s*\(\s*["'`](?:node:)?child_process["'`]\s*\))/,
  },
  {
    label: "direct socket module access",
    regex:
      /(?:from\s*["'`](?:node:)?(?:net|tls|dgram|http|https)["'`]|require\s*\(\s*["'`](?:node:)?(?:net|tls|dgram|http|https)["'`]\s*\)|import\s*\(\s*["'`](?:node:)?(?:net|tls|dgram|http|https)["'`]\s*\))/,
  },
  {
    label: "worker or cluster module access",
    regex:
      /(?:from\s*["'`](?:node:)?(?:worker_threads|cluster)["'`]|require\s*\(\s*["'`](?:node:)?(?:worker_threads|cluster)["'`]\s*\)|import\s*\(\s*["'`](?:node:)?(?:worker_threads|cluster)["'`]\s*\))/,
  },
  {
    label: "direct SQLite module access",
    regex:
      /(?:from\s*["'`](?:bun:sqlite|node:sqlite)["'`]|require\s*\(\s*["'`](?:bun:sqlite|node:sqlite)["'`]\s*\)|import\s*\(\s*["'`](?:bun:sqlite|node:sqlite)["'`]\s*\))/,
  },
  {
    label: "dangerous Bun system API usage",
    regex: /\bBun\.(?:file|write|spawn|spawnSync|serve|connect|listen)\b/,
  },
  {
    label: "dangerous process API usage",
    regex: /\bprocess\.(?:env|exit|kill|chdir|dlopen)\b/,
  },
  {
    label: "direct fetch API usage",
    regex:
      /(?<![.\w$])fetch\s*(?:\?\.\s*)?\(|\b(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*fetch\b|(?<![.\w$])fetch\s*\.\s*(?:call|apply|bind)\s*\(/,
  },
  {
    label: "direct fetch API usage",
    regex: /(?:from\s*["'`](?:node-fetch|undici|cross-fetch)["'`]|import\s*["'`](?:node-fetch|undici|cross-fetch)["'`])/,
  },
  {
    label: "dangerous Bun system API usage",
    regex: /(?:from\s*["'`]bun["'`]|import\s*["'`]bun["'`])/,
  },
];

const LABEL_TO_CAPABILITY: ReadonlyMap<string, SpindleCapability> = new Map([
  ["dynamic code execution", "dynamic_code_execution"],
  ["base64 decoding", "base64_decode"],
]);

const EMPTY_FUNCTION_PROBE_RE = /\bFunction\s*\(\s*(?:""|''|``|)\s*\)/g;

function normalizeJavaScriptForSafetyScan(content: string): string {
  try {
    return new Bun.Transpiler({ loader: "js" }).transformSync(content);
  } catch {
    return content;
  }
}

function collectIgnoredSpans(source: string): SourceSpan[] {
  const spans: SourceSpan[] = [];
  const len = source.length;
  const addSpan = (start: number, end: number) => {
    if (end > start) spans.push({ start, end });
  };

  const skipQuoted = (start: number, quote: "'" | '"', end: number): number => {
    let i = start + 1;
    while (i < end) {
      if (source[i] === "\\") {
        i += 2;
        continue;
      }
      if (source[i] === quote) {
        addSpan(start, i + 1);
        return i + 1;
      }
      i += 1;
    }
    addSpan(start, end);
    return end;
  };

  const scanTemplate = (start: number, end: number): number => {
    let i = start + 1;
    let textStart = start;
    while (i < end) {
      if (source[i] === "\\") {
        i += 2;
        continue;
      }
      if (source[i] === "`") {
        addSpan(textStart, i + 1);
        return i + 1;
      }
      if (source[i] === "$" && source[i + 1] === "{") {
        addSpan(textStart, i + 2);
        i = scanCode(i + 2, end, true);
        if (source[i] !== "}") return i;
        textStart = i;
        i += 1;
        continue;
      }
      i += 1;
    }
    addSpan(textStart, end);
    return end;
  };

  const REGEX_CONTEXT_CHARS = new Set([
    "(", ",", "=", "!", "&", "|", "?", ":", ";", "{", "[", "}",
    "+", "-", "*", "%", "~", "^", "<", ">",
  ]);
  const REGEX_CONTEXT_KEYWORDS = new Set([
    "return", "typeof", "delete", "void", "throw", "new",
    "in", "of", "instanceof", "case", "do", "else", "yield", "await",
  ]);

  const isRegexContext = (pos: number): boolean => {
    let j = pos - 1;
    while (j >= 0 && /\s/.test(source[j])) j -= 1;
    if (j < 0) return true;
    const ch = source[j];
    if (REGEX_CONTEXT_CHARS.has(ch)) return true;
    if (/[A-Za-z_$]/.test(ch)) {
      let k = j;
      while (k >= 0 && /[A-Za-z0-9_$]/.test(source[k])) k -= 1;
      const word = source.slice(k + 1, j + 1);
      return REGEX_CONTEXT_KEYWORDS.has(word);
    }
    return false;
  };

  const scanRegex = (start: number, end: number): number => {
    let i = start + 1;
    let inClass = false;
    while (i < end) {
      const ch = source[i];
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === "[") {
        inClass = true;
        i += 1;
        continue;
      }
      if (ch === "]" && inClass) {
        inClass = false;
        i += 1;
        continue;
      }
      if (ch === "/" && !inClass) {
        i += 1;
        while (i < end && /[dgimsuy]/.test(source[i])) i += 1;
        addSpan(start, i);
        return i;
      }
      if (ch === "\n") {
        return start + 1;
      }
      i += 1;
    }
    addSpan(start, end);
    return end;
  };

  const scanCode = (start: number, end: number, stopOnTemplateBrace = false): number => {
    let i = start;
    while (i < end) {
      if (stopOnTemplateBrace && source[i] === "}") return i;
      if (source[i] === "/" && source[i + 1] === "/") {
        const lineEnd = source.indexOf("\n", i + 2);
        const commentEnd = lineEnd === -1 ? end : lineEnd;
        addSpan(i, commentEnd);
        i = commentEnd;
        continue;
      }
      if (source[i] === "/" && source[i + 1] === "*") {
        const blockEnd = source.indexOf("*/", i + 2);
        const commentEnd = blockEnd === -1 ? end : blockEnd + 2;
        addSpan(i, commentEnd);
        i = commentEnd;
        continue;
      }
      if (source[i] === "/" && isRegexContext(i)) {
        i = scanRegex(i, end);
        continue;
      }
      if (source[i] === '"' || source[i] === "'") {
        i = skipQuoted(i, source[i] as "'" | '"', end);
        continue;
      }
      if (source[i] === "`") {
        i = scanTemplate(i, end);
        continue;
      }
      i += 1;
    }
    return i;
  };

  scanCode(0, len);
  return spans.sort((a, b) => a.start - b.start);
}

function isIgnoredIndex(index: number | undefined, spans: SourceSpan[]): boolean {
  if (index === undefined || index < 0) return false;
  for (const span of spans) {
    if (index < span.start) return false;
    if (index >= span.start && index < span.end) return true;
  }
  return false;
}

function createScannableSources(content: string): ScannableSource[] {
  const normalized = normalizeJavaScriptForSafetyScan(content);
  const texts = normalized === content ? [content] : [content, normalized];
  return texts.map((text) => ({ text, ignoredSpans: collectIgnoredSpans(text) }));
}

function matchOutsideIgnored(source: ScannableSource, regex: RegExp): RegExpMatchArray[] {
  const flags = regex.flags.includes("g") ? regex.flags : `${regex.flags}g`;
  const globalRegex = new RegExp(regex.source, flags);
  const matches: RegExpMatchArray[] = [];
  for (const match of source.text.matchAll(globalRegex)) {
    if (!isIgnoredIndex(match.index, source.ignoredSpans)) {
      matches.push(match);
    }
  }
  return matches;
}

const SINGLE_QUOTED_LITERAL_RE = /^(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:[^`\\]|\\.)*`)$/;

function decodeQuotedLiteral(raw: string): string | null {
  const trimmed = raw.trim();
  if (!SINGLE_QUOTED_LITERAL_RE.test(trimmed)) return null;
  const quote = trimmed[0];
  const body = trimmed.slice(1, -1);
  if (quote === "`" && body.includes("${")) return null;
  if (quote === '"') {
    try {
      return JSON.parse(trimmed);
    } catch {
      return body;
    }
  }
  return body.replace(/\\'/g, "'").replace(/\\\\/g, "\\");
}

function decodeSimpleStringExpression(raw: string): string | null {
  const trimmed = raw.trim();
  const direct = decodeQuotedLiteral(trimmed);
  if (direct !== null) return direct;

  const charCode = trimmed.match(/^String\.fromCharCode\s*\(([^)]*)\)$/);
  if (charCode) {
    const chars = charCode[1]
      .split(",")
      .map((part) => Number(part.trim()))
      .filter((value) => Number.isInteger(value) && value >= 0 && value <= 0x10ffff);
    if (chars.length > 0) return String.fromCodePoint(...chars);
  }

  const literalParts = [
    ...trimmed.matchAll(/"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|`((?:\\.|[^`\\])*)`/g),
  ].map((match) => {
    if (match[3] !== undefined) return match[3].replace(/\$\{[^}]*\}/g, "");
    if (match[1] !== undefined) return decodeQuotedLiteral(`"${match[1]}"`) ?? "";
    return decodeQuotedLiteral(`'${match[2]}'`) ?? "";
  });
  return literalParts.length > 0 ? literalParts.join("") : null;
}

function resolveStaticModuleSpecifier(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const charCode = trimmed.match(/^String\.fromCharCode\s*\(([^)]*)\)$/);
  if (charCode) {
    const parts = charCode[1].split(",").map((p) => p.trim());
    if (parts.length === 0 || parts.some((p) => !/^\d+$/.test(p))) return null;
    const codes = parts.map(Number);
    if (codes.some((n) => !Number.isInteger(n) || n < 0 || n > 0x10ffff)) return null;
    return String.fromCodePoint(...codes);
  }

  const LITERAL = /^(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:[^`\\$]|\\.|\$(?!\{))*`)/;
  let rest = trimmed;
  let value = "";
  let matchedAny = false;
  while (rest) {
    const m = rest.match(LITERAL);
    if (!m) return null;
    const decoded = decodeQuotedLiteral(m[0]);
    if (decoded === null) return null;
    value += decoded;
    matchedAny = true;
    rest = rest.slice(m[0].length).replace(/^\s+/, "");
    if (!rest) break;
    if (rest[0] === ",") break;
    if (rest[0] !== "+") return null;
    rest = rest.slice(1).replace(/^\s+/, "");
    if (!rest) return null;
  }
  return matchedAny ? value : null;
}

function addDynamicModuleHits(source: ScannableSource, hits: Set<string>): void {
  for (const match of matchOutsideIgnored(source, /(?<![.\w$])(?:require|import)\s*\(([^;\n]{1,300})\)/)) {
    if (match.index !== undefined) {
      const tail = source.text.slice(match.index + match[0].length);
      if (/^\s*\{/.test(tail)) continue;
    }
    const resolved = resolveStaticModuleSpecifier(match[1]);
    if (resolved === null) {
      hits.add("dynamic module access");
      continue;
    }
    const label = DANGEROUS_MODULE_LABELS.get(resolved);
    if (label) hits.add(label);
  }
}

function addPropertyAccessHits(
  source: ScannableSource,
  objectName: string,
  properties: Set<string>,
  label: string,
  hits: Set<string>,
): void {
  const escapedObject = objectName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const dotAccess = new RegExp(`\\b${escapedObject}\\s*\\.\\s*([A-Za-z_$][\\w$]*)`, "g");
  for (const match of matchOutsideIgnored(source, dotAccess)) {
    if (properties.has(match[1])) hits.add(label);
  }

  const computedAccess = new RegExp(`\\b${escapedObject}\\s*\\[([^\\]]{1,300})\\]`, "g");
  for (const match of matchOutsideIgnored(source, computedAccess)) {
    const property = decodeSimpleStringExpression(match[1]);
    if (property && properties.has(property)) hits.add(label);
  }
}

function addAliasPropertyHits(source: ScannableSource, hits: Set<string>): void {
  const aliases = new Map<string, "Bun" | "process">();
  for (const match of matchOutsideIgnored(source, /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(Bun|process)\b/)) {
    aliases.set(match[1], match[2] as "Bun" | "process");
  }
  for (const [alias, aliasSource] of aliases) {
    addPropertyAccessHits(
      source,
      alias,
      aliasSource === "Bun" ? DANGEROUS_BUN_PROPERTIES : DANGEROUS_PROCESS_PROPERTIES,
      aliasSource === "Bun" ? "dangerous Bun system API usage" : "dangerous process API usage",
      hits,
    );
  }
}

function addDestructuringHits(source: ScannableSource, hits: Set<string>): void {
  for (const match of matchOutsideIgnored(source, /\b(?:const|let|var)\s*\{([^}]+)\}\s*=\s*Bun\b/)) {
    for (const prop of match[1].split(",")) {
      const name = prop.trim().split(/\s*:/, 1)[0]?.trim();
      if (DANGEROUS_BUN_PROPERTIES.has(name)) hits.add("dangerous Bun system API usage");
    }
  }
  for (const match of matchOutsideIgnored(source, /\b(?:const|let|var)\s*\{([^}]+)\}\s*=\s*process\b/)) {
    for (const prop of match[1].split(",")) {
      const name = prop.trim().split(/\s*:/, 1)[0]?.trim();
      if (DANGEROUS_PROCESS_PROPERTIES.has(name)) hits.add("dangerous process API usage");
    }
  }
}

function addNativeFetchHits(source: ScannableSource, hits: Set<string>): void {
  for (const objectName of FETCH_GLOBALS) {
    addPropertyAccessHits(source, objectName, FETCH_PROPERTIES, "direct fetch API usage", hits);
  }
  for (const match of matchOutsideIgnored(source, /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(globalThis|global|self)\b/)) {
    addPropertyAccessHits(source, match[1], FETCH_PROPERTIES, "direct fetch API usage", hits);
  }
  for (const match of matchOutsideIgnored(source, /\b(?:const|let|var)\s*\{([^}]+)\}\s*=\s*(?:globalThis|global|self)\b/)) {
    for (const prop of match[1].split(",")) {
      const name = prop.trim().split(/\s*:/, 1)[0]?.trim();
      if (name === "fetch") hits.add("direct fetch API usage");
    }
  }
}

function isEmptyFunctionProbe(source: ScannableSource, matchIndex: number): boolean {
  EMPTY_FUNCTION_PROBE_RE.lastIndex = 0;
  let probe: RegExpExecArray | null;
  while ((probe = EMPTY_FUNCTION_PROBE_RE.exec(source.text)) !== null) {
    if (probe.index === matchIndex) return true;
    if (probe.index > matchIndex) return false;
  }
  return false;
}

export function detectDangerousBackendCapabilities(
  content: string,
  declared: ReadonlySet<SpindleCapability> = new Set(),
): string[] {
  const hits = new Set<string>();
  for (const source of createScannableSources(content)) {
    for (const check of DANGEROUS_BACKEND_CHECKS) {
      if (matchOutsideIgnored(source, check.regex).length > 0) {
        hits.add(check.label);
      }
    }
    addDynamicModuleHits(source, hits);
    addPropertyAccessHits(source, "Bun", DANGEROUS_BUN_PROPERTIES, "dangerous Bun system API usage", hits);
    addPropertyAccessHits(source, "process", DANGEROUS_PROCESS_PROPERTIES, "dangerous process API usage", hits);
    addAliasPropertyHits(source, hits);
    addDestructuringHits(source, hits);
    addNativeFetchHits(source, hits);
    if (matchOutsideIgnored(source, /\bObject\.getOwnPropertyDescriptor\s*\(\s*process\s*,\s*["'`]env["'`]/).length > 0) {
      hits.add("dangerous process API usage");
    }

    const dynExecMatches = matchOutsideIgnored(source, /\beval\s*\(|\bFunction\s*\(/);
    for (const match of dynExecMatches) {
      if (match.index === undefined) continue;
      if (match[0].startsWith("Function") && isEmptyFunctionProbe(source, match.index)) continue;
      hits.add("dynamic code execution");
      break;
    }

    if (matchOutsideIgnored(source, /\bBuffer\.from\s*\([^)]*["'`]base64["'`]/).length > 0) {
      hits.add("base64 decoding");
    }
  }

  if (declared.size === 0) return [...hits];
  return [...hits].filter((label) => {
    const cap = LABEL_TO_CAPABILITY.get(label);
    return cap === undefined || !declared.has(cap);
  });
}

export function declaredCapabilitiesFromManifest(manifest: Partial<SpindleManifest>): Set<SpindleCapability> {
  const declared = new Set<SpindleCapability>();
  const raw = manifest.requested_capabilities;
  if (!Array.isArray(raw)) return declared;
  for (const entry of raw) {
    if (typeof entry === "string" && isValidCapability(entry)) declared.add(entry);
  }
  return declared;
}

export interface BackendScanReport {
  safe: boolean;
  rawHits: string[];
  blocked: string[];
  suppressedByCapabilities: string[];
  unusedDeclaredCapabilities: SpindleCapability[];
}

export function scanBackendBundle(content: string, manifest?: Partial<SpindleManifest>): BackendScanReport {
  const rawHits = detectDangerousBackendCapabilities(content, new Set());
  const declared = manifest ? declaredCapabilitiesFromManifest(manifest) : new Set<SpindleCapability>();
  const blocked = detectDangerousBackendCapabilities(content, declared);
  const blockedSet = new Set(blocked);
  const suppressedByCapabilities = rawHits.filter((hit) => !blockedSet.has(hit));

  const rawHitSet = new Set(rawHits);
  const unusedDeclaredCapabilities: SpindleCapability[] = [];
  for (const cap of declared) {
    const used = [...LABEL_TO_CAPABILITY.entries()].some(
      ([label, mappedCap]) => mappedCap === cap && rawHitSet.has(label),
    );
    if (!used) unusedDeclaredCapabilities.push(cap);
  }

  return {
    safe: blocked.length === 0,
    rawHits,
    blocked,
    suppressedByCapabilities,
    unusedDeclaredCapabilities,
  };
}
