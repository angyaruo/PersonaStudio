export const STUDIO_ICON_SVG =
  '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4 5-6 8-6s6.5 2 8 6"/><path d="M18 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1 1-2z"/></svg>';

export const EXPRESSION_ICON_SVG =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="9" cy="10" r="1"/><circle cx="15" cy="10" r="1"/><path d="M8.5 14.5c1 1.5 2.2 2 3.5 2s2.5-.5 3.5-2"/></svg>';

/**
 * Extension UI stylesheet — strictly scoped under `.ps-*` classes so it never
 * bleeds into Lumiverse host selectors.
 */
export const PERSONA_STUDIO_CSS = `
.ps-root {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  color: var(--lumiverse-text, #e8e9f0);
  font-family: var(--lumiverse-font-sans, system-ui, -apple-system, sans-serif);
  font-size: 13px;
  line-height: 1.45;
  box-sizing: border-box;
}

.ps-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.ps-title {
  font-size: 15px;
  font-weight: 600;
  margin: 0;
  color: var(--lumiverse-text-strong, #f7f8fc);
}

.ps-subtitle {
  font-size: 11px;
  color: var(--lumiverse-text-muted, #9aa0b4);
  margin: 0;
}

.ps-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ps-col {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ps-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  border-bottom: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.1));
  padding-bottom: 8px;
}

.ps-tab-btn {
  appearance: none;
  border: 1px solid transparent;
  background: var(--lumiverse-surface-2, rgba(255, 255, 255, 0.05));
  color: var(--lumiverse-text-muted, #aeb4c7);
  padding: 5px 10px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.ps-tab-btn:hover {
  background: var(--lumiverse-surface-3, rgba(255, 255, 255, 0.1));
  color: var(--lumiverse-text, #f0f2f8);
}

.ps-tab-btn.ps-active {
  background: var(--lumiverse-accent-soft, rgba(124, 110, 246, 0.22));
  border-color: var(--lumiverse-accent, #7c6ef6);
  color: var(--lumiverse-text-strong, #ffffff);
}

.ps-btn {
  appearance: none;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.14));
  background: var(--lumiverse-surface-2, rgba(255, 255, 255, 0.07));
  color: var(--lumiverse-text, #eceef5);
  padding: 5px 10px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
}

.ps-btn:hover {
  background: var(--lumiverse-surface-3, rgba(255, 255, 255, 0.14));
}

.ps-btn-primary {
  background: var(--lumiverse-accent, #7c6ef6);
  border-color: var(--lumiverse-accent, #7c6ef6);
  color: #ffffff;
}

.ps-btn-primary:hover {
  filter: brightness(1.08);
}

.ps-btn-danger {
  background: rgba(235, 77, 92, 0.16);
  border-color: rgba(235, 77, 92, 0.45);
  color: #ff9ba4;
}

.ps-btn-sm {
  padding: 3px 7px;
  font-size: 11px;
}

.ps-input,
.ps-select,
.ps-textarea {
  background: var(--lumiverse-input-bg, rgba(14, 16, 24, 0.65));
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.14));
  color: var(--lumiverse-text, #eceef5);
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 12px;
  font-family: inherit;
  box-sizing: border-box;
}

.ps-textarea {
  width: 100%;
  min-height: 88px;
  resize: vertical;
  font-family: var(--lumiverse-font-mono, ui-monospace, SFMono-Regular, monospace);
}

.ps-card {
  background: var(--lumiverse-surface, rgba(255, 255, 255, 0.035));
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.09));
  border-radius: 8px;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ps-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(124px, 1fr));
  gap: 8px;
}

.ps-thumb-card {
  background: var(--lumiverse-surface-2, rgba(255, 255, 255, 0.04));
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.1));
  border-radius: 8px;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.ps-thumb-card.ps-selected {
  border-color: var(--lumiverse-accent, #7c6ef6);
  box-shadow: 0 0 0 1px var(--lumiverse-accent, #7c6ef6);
}

.ps-thumb-img {
  width: 100%;
  aspect-ratio: 1 / 1;
  object-fit: cover;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.25);
}

.ps-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  border-radius: 999px;
  font-size: 11px;
  background: rgba(124, 110, 246, 0.2);
  color: #d6d0ff;
}

.ps-banner-warn {
  background: rgba(240, 173, 78, 0.14);
  border: 1px solid rgba(240, 173, 78, 0.4);
  color: #ffdca8;
  border-radius: 6px;
  padding: 8px 10px;
  font-size: 12px;
}

.ps-banner-danger {
  background: rgba(235, 77, 92, 0.16);
  border: 1px solid rgba(235, 77, 92, 0.45);
  color: #ffb0b8;
  border-radius: 6px;
  padding: 8px 10px;
  font-size: 12px;
}

.ps-folder-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.05);
}

.ps-folder-dot {
  width: 10px;
  height: 10px;
  border-radius: 999px;
  display: inline-block;
  flex-shrink: 0;
}

.ps-composer-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border-radius: 999px;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.14));
  background: var(--lumiverse-surface-2, rgba(255, 255, 255, 0.06));
  color: var(--lumiverse-text, #eceef5);
  font-size: 11px;
  cursor: pointer;
}

.ps-composer-pill.ps-has-queue {
  border-color: var(--lumiverse-accent, #7c6ef6);
  background: rgba(124, 110, 246, 0.22);
}

.ps-composer-thumb {
  width: 16px;
  height: 16px;
  border-radius: 999px;
  object-fit: cover;
}

.ps-editor-pills {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  margin-left: 6px;
}

.ps-portrait {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  width: 184px;
  border-radius: 10px;
  background: var(--lumiverse-surface, rgba(20, 22, 32, 0.92));
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.14));
  color: var(--lumiverse-text, #eceef5);
  box-sizing: border-box;
}

.ps-portrait-img {
  width: 100%;
  aspect-ratio: 3 / 4;
  object-fit: cover;
  border-radius: 8px;
  background: rgba(0, 0, 0, 0.3);
}

.ps-sig-slot {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px dashed var(--lumiverse-border, rgba(255, 255, 255, 0.12));
  font-size: 12px;
}

.ps-preview-bubble {
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.14));
  background: var(--lumiverse-surface-2, rgba(255, 255, 255, 0.04));
}

.ps-empty {
  color: var(--lumiverse-text-muted, #9aa0b4);
  font-size: 12px;
  text-align: center;
  padding: 12px;
}
`;
