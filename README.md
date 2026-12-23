# Persona Studio (`persona_studio`)

A Lumiverse **Spindle** quality-of-life extension that gives **Personas** the full character-card treatment.

## Features

1. **Dedicated Persona Image Galleries**
   - Multi-file gallery and expression uploads show progress and report failed filenames. The uploader sends one file at a time in small, acknowledged pieces so large selections fit through the Spindle WebSocket.
   - Double-click or press and hold an image or its name to rename it. You can also click the pencil. Press Enter to save or Escape to cancel. Gallery titles keep your spelling. Expression names keep their display spelling and use a unique, normalized label for detection and macros.
   - Every persona gets its own persistent image gallery (backed by `spindle.images` + per-user `spindle.userStorage`) with titles, captions, tags, favorites, and an inline lightbox preview.
   - Accessible directly in-chat by clicking your persona's avatar on a user message (character avatars continue opening Lumiverse's native preview untouched!), from Lumiverse's native **Personas** editor header (`persona_editor_tab`), or from the **Persona Studio** drawer tab.
   - One-click promote any gallery image into an Alternate Avatar or Expression sprite.

2. **Direct Alternate Avatars for Personas**
   - Rename an alternate avatar in the drawer or in-chat picker. Double-click or press and hold its image or name, or use the pencil. Renaming keeps the same image and chat selection.
   - Upload and switch alternate profile pictures directly in-chat (per-chat override, persona-wide default, or revert to Base Avatar) without having to create a persona add-on.
   - Select **Use persona default** in the in-chat picker or Alt Avatars tab to clear a chat override and follow future default changes. Choosing **Use in Chat** on the base avatar pins it to that chat.
   - Swaps user message avatars cleanly (supporting Lumiverse's CSS-Module hashed classes and blurred background avatars while never touching character messages or inline markdown images).

3. **Persona Expressions (Manual Picker + Sidecar + Council + Sprite Portrait)**
   - Dedicated expression sprite gallery per persona with multi-file batch upload (automatically inferring labels from filenames like `01_Happy.png` → `happy`).
   - **Composer picker** (`chat_input_tools_left` + Extras popover action) lets you choose which expression your next user message will be sent with (stamped into `extra.persona_studio` via `registerMessageContentProcessor`).
   - **Sidecar LLM Auto-Detection** (`spindle.generate.quiet` with connection & model selection) and **Council Auto-Selection** (Council-eligible `persona_studio_set_expression` tool).
   - **Use expressions as avatar** offers **Off** (base or alternate avatar), **Per message** (the expression saved when sending), and **Live** (the current expression on all of this persona's messages in this chat). Pick **Use now** in Live mode to change the avatar immediately, or queue a sprite for your next message. Stored avatars and historical stamps stay intact.
   - **Floating portrait** uses the optional `ui_panels` permission. Drag the portrait to move it or drag any corner to resize it. You can also focus a corner and use the arrow keys. Size and position are saved per persona. Use the dropdown under the sprite to select an expression.
   - Free-tier prompt macros: `{{persona_expression}}` and `{{persona_avatar_label}}`.

4. **Folders / Categories for Persona Add-ons**
   - Organize both per-persona local add-ons (`persona.metadata.addons`) and attached global add-ons (`spindle.global_addons`) into color-coded collapsible folders with search filtering, Uncategorized fallback, and one-click bulk **Enable All / Disable All** per folder.

5. **Dedicated Regexes Attached to Personas**
   - The editor follows Lumiverse's script layout using Spindle's native inputs, folder dropdown, switch and checkboxes. Use the replacement chips at the cursor, choose flags and placements, then **Save script**. **All options** includes targets, depth limits, macro substitution, run on edit, trim strings and description. Existing scripts support editing in place.
   - New scripts start with AI output, Response and `gi`. With no custom folder selected, synced scripts stay in the managed persona folder.
   - The Regex tab opens on your persona's saved rules. Choose **+ New regex** or **Edit** to open the editor. Switching tabs keeps drafts available during the session. **Cancel** discards the current draft.
   - Expand **Import from library** to copy a script. Your original script stays unchanged.
   - Automatically syncs extension-owned `scope: "chat"` scripts whenever you switch personas (`PERSONA_CHANGED`, `SETTINGS_UPDATED`), switch chats (`CHAT_SWITCHED`), or edit rules, and cleans up stale scripts when switching away — requiring only `"regex_scripts"` (never `"regex_scripts_unrestricted"`).

6. **Custom CSS, Build Your Own Box (Box Studio) & HTML Forum Signatures (User Messages Only)**
   - Completely optional per-persona toggle + global **Emergency Kill-Switch**.
   - Switch between Box Studio and Custom CSS without losing drafts. Edits stay in memory per persona until you save or reload the extension. **Save Style & Signature** saves both the selected mode and any hidden CSS edits. **Copy to Custom CSS** replaces the CSS with the generated design.
   - Choose between raw **Custom CSS Override** or the visual **Box Studio** builder with **10 pre-built message body themes** (*Sweet Candy*, *Gothic Velvet*, *Cherry Pop*, *Starlit Velvet*, *Neon Terminal*, *Parchment Letter*, *Y2K Pixel*, *Royal Crest*, *Frosted Crystal*, *Clean Accent*), custom body/text/dialogue/narration colors & emphasis, per-corner radius ratios, 8 frame styles, 15 vector decorative icons (candy, skulls, cherries, hearts, sparkles, crowns, moons, butterflies, etc.), avatar position/shape/rings, live preview, and one-click **Copy to Custom CSS**.
   - All styles (Box Studio and Custom CSS) are sanitized and scoped strictly to `[data-message-id][data-part="user"][data-persona-studio-persona="<personaId>"]` with an optional `!important` override to beat global CSS / Lumithemes without bleeding into character messages or Lumiverse UI.
   - Custom HTML "forum signatures" (`message_footer`, `message_body_after`, or `message_body_before`) support HTML-escaped placeholders (`{{persona_name}}`, `{{persona_title}}`, `{{expression}}`, `{{timestamp}}`), DOMPurify sanitization via `ctx.dom.inject()`, and live preview inside Persona Studio and Box Studio.

7. **Persona Export / Import & Character Card Conversion**
   - Placed right beside the **Duplicate** and **Delete** buttons in Lumiverse's native **Personas** editor (and in the **Persona Studio** drawer header).
   - **Export JSON** as either a **Character Card v2 + Persona Studio** file (uploadable straight into Lumiverse Characters or SillyTavern with title, pronouns, and all local + global add-ons neatly formatted inside `description`, while preserving full Persona Studio data in `extensions.persona_studio`) or a native **Lumiverse Persona Export** (`lumiverse_personas` v1). Optionally embed avatars, expressions, add-on avatars, and gallery images (chunked safely for large files).
   - **Import JSON** auto-detects Persona Studio cards, Lumiverse Persona exports, and Character Cards (v1/v2/v3), restoring local add-ons, re-linking matching global add-ons (converting missing ones to local add-ons so nothing is lost!), and remapping folders, regexes, Box Studio/CSS styles, expressions, and images. When importing a plain Character Card, choose whether extra fields (`personality`, `scenario`, `first_mes`, `mes_example`, `system_prompt`, `post_history_instructions`) merge into **Description** or split into **Local Add-Ons**.
   - **Direct Library Conversion:** Save any persona straight into your Lumiverse **Character Library** or convert any existing Character Card into a Persona in one click.

## Permissions (`spindle.json`)

Persona Studio uses least-privilege permissions with zero `requested_capabilities`, zero `app_manipulation`, and zero `regex_scripts_unrestricted`:

| Permission | Purpose |
| --- | --- |
| `personas` | List/read personas, read global add-ons, and bulk-toggle persona add-ons in folders |
| `images` | Store and manage persona gallery, alternate avatar, and expression images |
| `chats` | Read active chat metadata for per-chat avatar, expression, and regex sync |
| `chat_mutation` | Stamp next-message persona expression metadata via `registerMessageContentProcessor` and read recent chat context for Sidecar detection |
| `regex_scripts` | Sync Persona Studio's own extension-owned `scope: "chat"` rules & read-only library import |
| `generation` | Run optional Sidecar LLM expression classification & list connections/models |
| `tools` | Register the optional Council-eligible `persona_studio_set_expression` tool |
| `ui_panels` | Render the optional floating Persona Sprite Portrait panel |
| `characters` | Handshake with LumiAgent (Mousey) Phone Line (`lumiagent.phoneline_request` / `lumiagent.phoneline_probe`) via Lumiverse Shared RPC Pool |

All features degrade gracefully when permissions are revoked or not yet granted.

## LumiAgent (Mousey) Integration (Phone Line)

Persona Studio natively implements LumiAgent's Shared RPC Pool **Phone Line** protocol (`persona_studio.phoneline`), allowing Mousey to inspect, grep, and edit persona configurations with automatic frontend refresh and revert-safe validation:

| Phone Line Surface | Capabilities |
| --- | --- |
| `persona_studio.styles` | Inspect/edit per-persona Box Studio presets/builder (`styleMode`, `boxPreset`, `boxBuilder`), scoped user-message CSS (`enabled`, `forceImportant`, `css`), and HTML signatures (`signatureHtml`, `signaturePosition`) |
| `persona_studio.regexes` | Create, update, toggle, grep, and delete persona-attached regex rules (native host scripts stay read-only/isolated) |
| `persona_studio.addon_folders` | Create/delete folders, update `assignedAddonKeys` or bucket `assignments`, and trigger `auto_group` |
| `persona_studio.expressions` | Tune `mode` (`manual`/`sidecar`/`council`), `displayMode`, `sidecarConnectionId`/`sidecarModel`, `fallbackLabel`, and sprite labels |
| `persona_studio.gallery` | Update gallery titles, captions, tags, favorites, promote items to alternate avatars, and switch chat alt avatars |
| `persona_studio.docs` | Read-only architecture and field schema docs |

> **LumiAgent peer discovery note:** Alongside enabling Persona Studio with the `characters` permission granted, LumiAgent discovers Phone Line peers from its `KNOWN_PHONELINES` list (in `src/phoneline/registry.ts`). When you are ready for LumiAgent to dial Persona Studio automatically, add `{ identifier: "persona_studio", name: "Persona Studio" }` to `KNOWN_PHONELINES`.

## Local Development & Verification

```bash
bun install
bun run check
```

`bun run check` executes the complete 5-layer Spindle verification pipeline:
1. `bun run typecheck` — Strict TypeScript check against `lumiverse-spindle-types@0.6.88`
2. `bun run build` — Bundles `src/backend.ts` → `dist/backend.js` and `src/frontend.ts` → `dist/frontend.js`
3. `bun run preflight` — Manifest validation, bundle freshness, Lumiverse backend security scanner, 0-perm cold-start + live grant/revoke smoke test, and frontend DOMPurify + double reload teardown leak audit
4. `bun test` — Unit, backend feature, LumiAgent Phone Line, and fullstack end-to-end integration tests

## Installing in Lumiverse

1. Run `bun run build` so `dist/backend.js` and `dist/frontend.js` are built and committed (Lumiverse loads the pre-built `dist/` bundles directly from your repository).
2. Point Lumiverse's Extension Manager at this repository URL (or local directory) and enable **Persona Studio**.
