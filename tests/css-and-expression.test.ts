import { describe, expect, test } from "bun:test";
import { auditExtensionStylesheet } from "../bench/frontend/css-validator";
import {
  buildPersonaUserMessageScopeSelector,
  renderSignatureHtml,
  sanitizeUserCss,
  scopeCssToPersonaUserMessages,
} from "../src/shared/css-scoper";
import {
  buildPersonaExpressionPrompt,
  inferLabelFromFilename,
  resolveExpressionLabel,
} from "../src/shared/expression-matcher";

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
