# Lumiverse Spindle Extension Developer Reference

Synthesized from the official Lumiverse developer documentation (`docs.lumiverse.chat`) and the Spindle runtime source (`prolix-oc/Lumiverse` `src/spindle/*`, `frontend/src/lib/spindle/*`, and `lumiverse-spindle-types@0.6.88`).

---

## 1. Architecture & Runtime Modes

Spindle extensions consist of up to three compiled JavaScript entrypoints declared in `spindle.json`:

| Module | Default Entry | Build Target | Execution Environment |
|---|---|---|---|
| **Backend** | `dist/backend.js` | `--target bun` | Isolated Bun subprocess (`process`, default), Seatbelt-sandboxed subprocess (`sandbox`, macOS), or legacy Bun worker thread (`worker`). |
| **Frontend** | `dist/frontend.js` | `--target browser` | Dynamically imported ES module inside the user's browser/Tauri WebView; receives `SpindleFrontendContext` (`ctx`). |
| **Widget Pop-out (Optional)** | `dist/widget.js` (`entry_frontend_widget`) | `--target browser --minify` | Lightweight entry loaded inside native Lumiverse Desktop floating-widget pop-out WebViews; exports `setupWidget(ctx, target)`. |

### Key Lifecycle Rules
- **Decoupled Startup:** Backend runtime startup and frontend module import run asynchronously and independently. Never assume the frontend is mounted at the instant backend top-level code executes.
- **Active Primary Tab Ownership:** Opening a second primary browser tab for the same account & origin unloads the previous tab's frontend extensions. Any retained `ctx` rejects subsequent mutations via `assertActive()`. Native floating widget windows remain independent.
- **Backend Top-Level Import:** In `worker-runtime.ts`, `initializeSandbox()` runs *before* `await import(entry_backend)`. Any top-level error is caught and logged as `Failed to load extension: ...` while `__worker_ready__` still fires — always keep initialization resilient and verified by pre-flight smoke tests.

---

## 2. Manifest (`spindle.json`) & Permissions

### Required & Optional Fields
- `version` (required): Valid semver string (e.g. `"0.1.0"`).
- `name` (required): Display name shown in Extensions panel.
- `identifier` (required): Unique ID matching `/^[a-z][a-z0-9_]*$/`.
- `author` (required): Author name.
- `github` (required): Must parse as an `https://` URL.
- `homepage` (recommended/docs-required): Must parse as an `https://` URL if non-empty.
- `permissions` (required): Array of `SpindlePermission` strings (may be `[]`).
- `requested_capabilities` (optional): Array of `"dynamic_code_execution"` or `"base64_decode"` (note: Lumiverse silently drops unknown entries and keeps the scanner active!).
- `entry_backend` / `entry_frontend` / `entry_frontend_widget` / `frontend_assets_dir` (optional): Relative paths contained inside the repo root (no `..` traversal or external symlinks).
- `storage_seed_files` (optional): Array of `{ from, to?, overwrite?, required? }`.
- `interceptorTimeoutMs` (optional): Wall-clock ms budget for pre-generation interceptors, clamped to `[1000, 300000]` (default `10000`).
- `minimum_lumiverse_version` (optional): Semver string.

### Free Tier vs. Gated & Privileged Permissions

**Free Tier (no declaration required):**
`spindle.on(...)` events (except generation stream events which require `generation`), `spindle.storage.*`, `spindle.userStorage.*`, `spindle.enclave.*`, `spindle.rpcPool.*`, `spindle.variables.*`, `spindle.registerMacro` / `updateMacroValue`, `spindle.log.*`, `spindle.toast.*`, `spindle.modal.*`, `spindle.prompt.*`, `spindle.commands.*`, `spindle.users.*`, `spindle.version.*`, `spindle.uuid.*`, `spindle.sendToFrontend` / `onFrontendMessage`, `spindle.frontendProcesses.*`, `spindle.backendProcesses.*`, `ctx.dom.*`, `ctx.ui.registerDrawerTab`, `ctx.ui.registerInputBarAction`, `ctx.ui.showModal`, `ctx.ui.showConfirm`, `ctx.ui.showContextMenu`, `ctx.components.*`.

**Gated Permissions (must declare in `permissions`):**
- **Auto-granted on install (non-privileged):** `tools`, `ephemeral_storage`, `chat_mutation`, `event_tracking`, `ui_panels`, `oauth`, `memories`, `media`, `decisions`, `embeddings`, `final_response`. *(Wait: check `PRIVILEGED_PERMISSIONS` in `src/spindle/manager.service.ts` — our validator tracks the exact set!)*
- **Privileged (require explicit admin/user approval before granting):** `screen_capture`, `screen_recording`, `system_audio`, `app_manipulation`, `cors_proxy`, `generation`, `interceptor`, `context_handler`, `macro_interceptor`, `characters`, `chats`, `world_books`, `presets`, `regex_scripts`, `regex_scripts_unrestricted`, `databanks`, `personas`, `push_notification`, `image_gen`, `images`, `web_search`, `unsafe_eval`, `native_execution`, `providers.embedding.register`, `providers.tts.register`, `providers.stt.register`, `providers.sidecar.register`, `mcp_servers`, `mcp_servers.create`.

**Additive Permission Dependencies:**
- `"regex_scripts_unrestricted"` requires `"regex_scripts"`
- `"generation_parameters"` requires `"interceptor"` to have effect
- `"mcp_servers.create"` requires `"mcp_servers"`

### Live Permission Reactivity
Permission grants/revokes take effect immediately without restarting the extension:
- Synchronous cache: `spindle.permissions.has("generation")`
- Authoritative async query: `await spindle.permissions.getGranted()`
- Live toggle listener: `spindle.permissions.onChanged(({ permission, granted, allGranted }) => ...)` or `spindle.on("PERMISSION_CHANGED", ...)`
- Denied fire-and-forget registrations: `spindle.permissions.onDenied(({ permission, operation }) => ...)`
- Request/response gated APIs reject with an error prefixed by `"PERMISSION_DENIED:"`.

---

## 3. Core Backend & Frontend Patterns

### Backend Global Declaration
Never import `spindle` at runtime. Declare its type from `lumiverse-spindle-types`:
```ts
declare const spindle: import("lumiverse-spindle-types").SpindleAPI;
```

### Multi-User & Tab-Session Routing
On operator-scoped installs, `spindle.sendToFrontend(payload)` **without** `userId` broadcasts to **every connected user**. Always pass `userId` and optionally `{ frontendSessionId }`:
```ts
spindle.onFrontendMessage(async (payload, userId, frontendSessionId) => {
  const data = await spindle.userStorage.getJson("state.json", { fallback: {}, userId });
  spindle.sendToFrontend(
    { type: "state", data },
    userId,
    frontendSessionId ? { frontendSessionId } : undefined,
  );
});
```

### Pipeline Hooks Comparison
| Hook | Permission | Phase | Timeout | Cancellation / Control |
|---|---|---|---|---|
| **Context Handler** (`registerContextHandler`) | `context_handler` | Pre-assembly | 10s default (`1000..120000` ms) | Receives `(context, signal?: AbortSignal)`; return `{ ...context, cancelGeneration: true }` to abort; `{ required: true }` aborts generation on error/timeout. |
| **Macro** (`registerMacro` + `updateMacroValue`) | Free | Assembly | 5s for pull RPC; 0ms for pushed value | Push model (`handler: ""` + `updateMacroValue`) avoids RPC stalls. Pull handlers receive `ctx.commit` (`false` on dry runs). |
| **Macro Interceptor** (`registerMacroInterceptor`) | `macro_interceptor` | Pre-macro parse | — | Set `{ handlesOwnedSources: true }` to resolve extension-owned regex templates verbatim. |
| **Prompt Interceptor** (`registerInterceptor`) | `interceptor` (+ `generation_parameters` for params) | Post-assembly | 10s default (`interceptorTimeoutMs` `1000..300000` ms) | Return `LlmMessageDTO[]` or `{ messages, parameters?, breakdown? }`. `breakdown[].messageIndex` must be a valid integer index into `messages`. |
| **LLM / Council Tool** (`registerTool` + `on("TOOL_INVOCATION")`) | `tools` | Tool / Council cycle | Deadline in `args.__deadlineMs` | `payload` has `toolName`, `args` (with `__userId`/`__user_id`/`userId` stripped by host), `requestId`, `councilMember`, `contextMessages`. |

---

## 4. Source-Level Gotchas & Hidden Traps (Caught by This Bench)

1. **Direct `fetch()` is hard-blocked in the backend scanner (`manager.service.ts`):**
   Even though `capabilities.md` omits it from its summary table, `detectDangerousBackendCapabilities` hard-blocks bare `fetch(...)`, `fetch.call/apply/bind(...)`, `globalThis.fetch` / `global.fetch` / `self.fetch`, and `node-fetch` / `undici` / `cross-fetch` with **no capability opt-in**. Always use `spindle.cors(url, opts)` with `"cors_proxy"`.
2. **Dynamic `import(expr)` / `require(expr)` is fail-closed:**
   Any bare `import(...)` or `require(...)` whose specifier is not a provably-constant string literal, `+` chain of literals, or integer-literal `String.fromCharCode(...)` is hard-blocked as `"dynamic module access"`.
3. **Runtime `initializeSandbox()` still throws even when `requested_capabilities` suppresses install-time blocks:**
   Declaring `"dynamic_code_execution"` prevents the install scanner from rejecting vendored libraries like Zod (`new Function("")`), *but* `worker-runtime-sandbox.ts` still patches `globalThis.eval` and `globalThis.Function` at runtime to throw errors!
4. **The `git ls-files dist` Prebuilt Trap:**
   On install/update, Lumiverse runs `git ls-files dist`. If **any** file in `dist/` is tracked in git, Lumiverse sets `prebuilt = true` and **skips `bun build` completely** for all entrypoints (`backend`, `frontend`, `widget`) — AND skips devDependency installation. Either never commit `dist/` to git, or always rebuild and commit **every** entry bundle in `dist/` together via `bun run check`.
5. **DOMPurify strips `<form>` and `formaction` in `ctx.dom.inject()`:**
   `dom-helper.ts` passes `FORBID_TAGS: ['iframe', 'frame', 'object', 'embed', 'form']` and `FORBID_ATTR: ['formaction', 'data-spindle-ext', 'data-spindle-extension-root', 'data-spindle-extension-id', 'data-spindle-ext-id']` to DOMPurify. Never inject `<form>` elements or inline event handlers (`onclick="..."`); build interactive forms using `<div>` + `<input>` + `<button type="button">` + `addEventListener`.
6. **`ctx.dom.query(selector)` only matches descendants:**
   Lumiverse executes `document.querySelector('[data-spindle-ext="<extensionId>"] ' + selector)`. A selector targeting the stamped wrapper itself will always return `null`.
7. **CSS value validation (`validateCssValue`):**
   Values > 1024 chars, C0 controls, `<` `>`, `{` `}` `;`, `javascript:`, `vbscript:`, `data:text/html`, `expression(`, leading `@`, or non-`https:`/non-`data:image/*` `url()`/`image-set()` values are rejected. Global `ctx.dom.addStyle()` targeting bare `html`, `body`, `*`, or `:root` bleeds into Lumiverse host UI; prefer extension-prefixed classes or `{ scope: "root" }`.
8. **UI Placement Quotas (per extension):**
   - `registerDrawerTab`: max **8** (free)
   - `registerInputBarAction`: max **8** (free)
   - `createFloatWidget`: max **4** (`"ui_panels"`)
   - `requestDockPanel`: max **2 per edge** (`"ui_panels"`)
   - `mountApp`: max **2** (`"app_manipulation"`)
   - `registerCharacterEditorTab`: max **8** (`"characters"`)
   - `showModal` / `showConfirm`: max **2 stacked open modals** (free)
9. **Preset Editor Metadata Collision:**
   `ctx.ui.presetEditor.extension` isolates writes to `metadata.<manifest.identifier>`, and rejects manifest identifiers colliding with Loom-owned keys like `source` or `description`.

---

## 5. Using the 5-Layer Testing Bench

Run all checks before pushing to GitHub or installing in Lumiverse:
```bash
bun run check
```
Individual commands:
- `bun run typecheck` — runs `tsc --noEmit` against `lumiverse-spindle-types@0.6.88`.
- `bun run build` — compiles `src/backend.ts` (`--target bun`), `src/frontend.ts` (`--target browser`), and optional `src/widget.ts` (`--target browser --minify`).
- `bun run preflight` — validates `spindle.json`, checks bundle freshness & `git ls-files dist` consistency, runs the exact backend security scanner, smoke-tests `dist/backend.js` inside the runtime sandbox (0-perm start -> grant -> revoke -> re-grant), and smoke-tests `dist/frontend.js` under real JSDOM + DOMPurify with double load/unload leak auditing.
- `bun test` — executes unit & full-stack integration tests in `tests/`.
