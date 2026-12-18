import { describe, expect, test } from "bun:test";
import { auditExtensionStylesheet } from "../bench/frontend/css-validator";
import {
  buildPersonaUserMessageScopeSelector,
  renderSignatureHtml,
  sanitizeUserCss,
  scopeCssToPersonaUserMessages,
} from "../src/shared/css-scoper";
import {
  BOX_DECO_ICONS,
  BOX_STUDIO_PRESETS,
  buildBoxDecoIconDataUrl,
  compileBoxBuilderCss,
  getBoxPresetById,
  renderBoxDecoIconSvg,
  resolveEffectivePersonaRawCss,
  sanitizeBoxBuilderConfig,
} from "../src/shared/box-studio";
import {
  buildPersonaExpressionPrompt,
  inferLabelFromFilename,
  resolveExpressionLabel,
} from "../src/shared/expression-matcher";
import { createDefaultMessageStyleConfig } from "../src/shared/types";

describe("CSS sanitizer & user-message-only scoper", () => {
  test("sanitizeUserCss strips dangerous CSS vectors while preserving safe styles and image URLs", () => {
    const raw = `
      @import url("https://evil.example/a.css");
      .box {
        background: url("javascript:alert(1)");
        background-image: url("https://cdn.example.com/bg.png");
        mask-image: url("/api/v1/images/img_123");
        width: expression(alert(1));
        behavior: url(xss.htc);
        color: #f4d35e;
      }
      </style><script>alert(1)</script>
    `;
    const res = sanitizeUserCss(raw);
    expect(res.warnings.length).toBeGreaterThanOrEqual(4);
    expect(res.css.toLowerCase()).not.toContain("@import");
    expect(res.css.toLowerCase()).not.toContain("javascript:");
    expect(res.css.toLowerCase()).not.toContain("expression(");
    expect(res.css.toLowerCase()).not.toContain("behavior:");
    expect(res.css.toLowerCase()).not.toContain("</style>");
    expect(res.css).toContain('url("https://cdn.example.com/bg.png")');
    expect(res.css).toContain('url("/api/v1/images/img_123")');
    expect(res.css).toContain("color: #f4d35e");
  });

  test("scopeCssToPersonaUserMessages strictly scopes rules to persona user bubbles and never leaks host selectors", () => {
    const raw = `
      :root { --accent: #ff88cc; }
      body { background: #111; }
      & { border: 2px solid #a78bfa; border-radius: 14px; }
      &:hover .message-body { color: #fff; }
      .message-body, .ps-sig-slot { font-family: Georgia, serif; }
      @media (max-width: 720px) {
        .message-body { font-size: 14px; }
      }
      @keyframes pulseSig {
        0% { opacity: 0.7; }
        100% { opacity: 1; }
      }
    `;
    const scope = buildPersonaUserMessageScopeSelector("p-aria");
    const res = scopeCssToPersonaUserMessages(raw, "p-aria", { forceImportant: true });

    expect(res.css).toContain(`${scope} { --accent: #ff88cc !important; }`);
    expect(res.css).toContain(`${scope} { background: #111 !important; }`);
    expect(res.css).toContain(`${scope} { border: 2px solid #a78bfa !important; border-radius: 14px !important; }`);
    expect(res.css).toContain(`${scope}:hover .message-body { color: #fff !important; }`);
    expect(res.css).toContain(
      `${scope} .message-body, ${scope} .ps-sig-slot { font-family: Georgia, serif !important; }`,
    );
    expect(res.css).toContain(`@media (max-width: 720px) {\n${scope} .message-body { font-size: 14px !important; }\n}`);
    // @keyframes must remain valid CSS without !important inside stops
    expect(res.css).toContain("@keyframes pulseSig { 0% { opacity: 0.7; }");
    expect(res.css).not.toContain("opacity: 0.7 !important");

    // Must pass Lumiverse stylesheet audit with ZERO bare host selector warnings
    const auditWarnings = auditExtensionStylesheet(res.css);
    expect(auditWarnings).toEqual([]);
  });

  test("scopeCssToPersonaUserMessages supports bare declarations and forceImportant=false", () => {
    const res = scopeCssToPersonaUserMessages("color: gold; font-weight: 600 !important;", 'p-"x"', {
      forceImportant: false,
    });
    expect(res.css).toContain('[data-persona-studio-persona="p-\\"x\\""]');
    expect(res.css).toContain("color: gold;");
    expect(res.css).not.toContain("color: gold !important");
  });

  test("renderSignatureHtml interpolates placeholders safely with HTML escaping", () => {
    const out = renderSignatureHtml(
      '<div class="sig"><strong>{{persona_name}}</strong> — <em>{{persona_title}}</em> [{{expression}}]</div>',
      {
        personaName: 'Aria <script>alert(1)</script>',
        personaTitle: 'Knight & "Bard"',
        expression: "blush",
      },
    );
    expect(out).toContain("Aria &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(out).toContain("Knight &amp; &quot;Bard&quot;");
    expect(out).toContain("[blush]");
    expect(out).toContain('<div class="sig">');
  });
});

describe("Expression label inference & matcher", () => {
  test("inferLabelFromFilename normalizes filenames cleanly", () => {
    expect(inferLabelFromFilename("01_Happy-Smile.png")).toBe("happy_smile");
    expect(inferLabelFromFilename("Blush (2).webp")).toBe("blush");
    expect(inferLabelFromFilename("sprites/03.Angry!.jpg")).toBe("angry");
  });

  test("buildPersonaExpressionPrompt includes persona name and available labels", () => {
    const prompt = buildPersonaExpressionPrompt(["happy", "blush", "annoyed"], "Aria");
    expect(prompt).toContain("Aria");
    expect(prompt).toContain("happy, blush, annoyed");
  });

  test("resolveExpressionLabel handles reasoning blocks, fences, prefixes, and longest-token preference", () => {
    const labels = ["joy", "joyful", "happy_smile", "blush"];
    expect(resolveExpressionLabel("BLUSH", labels)).toBe("blush");
    expect(resolveExpressionLabel("<think>she is blushing hard</think>\n```text\nblush\n```", labels)).toBe("blush");
    expect(resolveExpressionLabel("Expression: happy-smile!", labels)).toBe("happy_smile");
    expect(resolveExpressionLabel("The persona feels joyful right now.", labels)).toBe("joyful");
    expect(resolveExpressionLabel("completely unrelated mood", labels)).toBeNull();
  });
});

describe("Box Studio presets, vector icons, sanitizer & CSS compiler", () => {
  test("all 10 BOX_STUDIO_PRESETS compile to strictly user-message-scoped CSS with 0 sanitizer/audit warnings", () => {
    expect(BOX_STUDIO_PRESETS.length).toBe(10);
    for (const preset of BOX_STUDIO_PRESETS) {
      const compiled = compileBoxBuilderCss(preset.config);
      const sanitized = sanitizeUserCss(compiled);
      expect(sanitized.warnings).toEqual([]);

      const scoped = scopeCssToPersonaUserMessages(compiled, "p-aria", {
        forceImportant: true,
      });
      expect(scoped.warnings).toEqual([]);
      expect(scoped.css).toContain('[data-message-id][data-part="user"][data-persona-studio-persona="p-aria"]');
      expect(scoped.css).toContain(preset.config.dialogueColor);

      const audit = auditExtensionStylesheet(scoped.css);
      expect(audit).toEqual([]);
    }
  });

  test("compileBoxBuilderCss covers dialogue emphasis, corner ratios, all 8 frames, all 14 decorative SVG icons & avatar layouts", () => {
    for (const iconDef of BOX_DECO_ICONS) {
      if (iconDef.id === "none") continue;
      const svg = renderBoxDecoIconSvg(iconDef.id, "#ff69b4", 20);
      expect(svg).toContain("<svg");
      const url = buildBoxDecoIconDataUrl(iconDef.id, "#ff69b4");
      expect(url).toStartWith('url("data:image/svg+xml,');
      expect(url).not.toContain(";utf8");

      const css = compileBoxBuilderCss({
        ...getBoxPresetById("kawaii_candy")!,
        decoIcon: iconDef.id,
        decoPlacement: "all_corners",
      });
      const scoped = scopeCssToPersonaUserMessages(css, "p-aria", { forceImportant: true });
      expect(scoped.warnings).toEqual([]);
      expect(scoped.css).toContain("data:image/svg+xml,");
    }

    const watermarkCss = compileBoxBuilderCss({
      decoIcon: "skull",
      decoPlacement: "watermark",
      decoColor: "#fda4af",
      dialogueStyle: "pill_tint",
      dialogueColor: "#fda4af",
      cornerUniform: false,
      cornerTL: 20,
      cornerTR: 4,
      cornerBR: 20,
      cornerBL: 4,
      avatarPosition: "top_center",
      avatarShape: "arch",
      avatarRing: "double_ring",
      frameStyle: "double_ornate",
      shadowIntensity: "neon",
    });
    const scoped = scopeCssToPersonaUserMessages(watermarkCss, "p-aria", {
      forceImportant: true,
      messageId: "ps-box-studio-preview",
    });
    expect(scoped.warnings).toEqual([]);
    expect(scoped.css).toContain('[data-message-id="ps-box-studio-preview"][data-part="user"][data-persona-studio-persona="p-aria"]');
    expect(scoped.css).toContain("border-radius: 20px 4px 20px 4px !important");
    expect(scoped.css).toContain("flex-direction: column !important");
    expect(scoped.css).toContain("999px 999px 8px 8px !important");
    expect(scoped.css).toContain("--lumiverse-prose-dialogue: #fda4af !important");
  });

  test("sanitizeBoxBuilderConfig clamps numbers and rejects invalid colors/enums; resolveEffectivePersonaRawCss respects styleMode", () => {
    const clean = sanitizeBoxBuilderConfig({
      bodyBgColor: "javascript:alert(1)",
      dialogueColor: "#abc",
      cornerRadius: 999,
      bodyBgOpacity: 2,
      borderWidth: 50,
      decoIcon: "invalid_icon" as never,
      frameStyle: "invalid_frame" as never,
      avatarPosition: "mars" as never,
    });
    expect(clean.bodyBgColor).toBe("#1b192b");
    expect(clean.dialogueColor).toBe("#aabbcc");
    expect(clean.cornerRadius).toBe(36);
    expect(clean.bodyBgOpacity).toBe(15);
    expect(clean.borderWidth).toBe(5);
    expect(clean.decoIcon).toBe("none");
    expect(clean.frameStyle).toBe("ribbon_accent");
    expect(clean.avatarPosition).toBe("default");

    const cfg = createDefaultMessageStyleConfig();
    cfg.css = ".message-body { color: pink; }";
    cfg.styleMode = "custom_css";
    expect(resolveEffectivePersonaRawCss(cfg)).toBe(".message-body { color: pink; }");

    cfg.styleMode = "box_studio";
    cfg.boxBuilder = getBoxPresetById("cherry_soda")!;
    expect(resolveEffectivePersonaRawCss(cfg)).toContain("#ff758f");
  });
});

