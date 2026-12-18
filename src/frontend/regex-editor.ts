import type { RegexMacroModeDTO, RegexTargetDTO, SpindleFrontendContext } from "lumiverse-spindle-types";
import type { PersonaRegexPlacement, PersonaRegexRule, PersonaRegexRuleInput } from "../shared/types";
import { el, svgIcon } from "./helpers";
import { REGEX_ICON_SVG } from "./styles";

const FLAGS = [
  ["g", "Global"], ["i", "Ignore case"], ["m", "Multiline"], ["s", "Dot matches newlines"],
  ["u", "Unicode"], ["v", "Unicode sets"], ["d", "Match indices"], ["y", "Sticky"],
] as const;
const PLACEMENTS: [PersonaRegexPlacement, string][] = [
  ["user_input", "User"], ["ai_output", "AI"], ["world_info", "WI"], ["reasoning", "CoT"], ["memory", "Memory"],
];
const TARGETS: [RegexTargetDTO, string][] = [["prompt", "Prompt"], ["response", "Response"], ["display", "Display"]];

export function regexDraft(rule?: PersonaRegexRule) {
  return {
    id: rule?.id, name: rule?.name ?? "New Script", folder: rule?.folder ?? "",
    findRegex: rule?.findRegex ?? "", replaceString: rule?.replaceString ?? "",
    flags: rule?.flags ?? "gi", placement: new Set<PersonaRegexPlacement>(rule?.placement ?? ["ai_output"]),
    targets: new Set<RegexTargetDTO>([rule?.target ?? "response"].flat()),
    disabled: rule?.disabled ?? false, runOnEdit: rule?.runOnEdit ?? false,
    macros: rule?.substituteMacros ?? "none", description: rule?.description ?? "",
    min: String(rule?.minDepth ?? ""), max: String(rule?.maxDepth ?? ""),
    trim: rule?.trimStrings.join("\n") ?? "", expanded: false,
  };
}

/** Mount after the drawer is attached. Spindle checks ownership of every component target. */
export function mountRegexEditor(
  ctx: SpindleFrontendContext,
  card: HTMLElement,
  draft: ReturnType<typeof regexDraft>,
  folders: string[],
  save: (input: PersonaRegexRuleInput) => void,
  cancel: () => void,
) {
  const ui = ctx.components;
  const handles: { destroy(): void }[] = [];
  function mount<T extends { destroy(): void }>(handle: T): T {
    handles.push(handle);
    return handle;
  }
  const slot = (parent: HTMLElement, key: string, className = "") => {
    const div = el("div", { className, attrs: { "data-ps-rx": key } });
    parent.appendChild(div);
    return div;
  };
  const field = (parent: HTMLElement, key: string, label: string, hint?: string) => {
    const group = el("div", { className: "ps-rx-field" }, [
      el("div", { className: "ps-rx-label" }, [label, hint ? el("span", { text: hint }) : null]),
    ]);
    parent.appendChild(group);
    return slot(group, key);
  };
  const title = el("strong", { text: draft.name });
  const header = el("div", { className: "ps-row ps-rx-header" }, [svgIcon(REGEX_ICON_SVG), title]);
  card.appendChild(header);
  const badges = slot(header, "targets", "ps-row");
  const showTargets = () => {
    badges.replaceChildren(...TARGETS.filter(([value]) => draft.targets.has(value)).map(([value, label]) =>
      el("span", { className: "ps-rx-badge", text: label[0], attrs: { title: label, "data-target": value } }),
    ));
  };
  showTargets();
  mount(ui.mountSwitch(slot(header, "enabled"), {
    checked: !draft.disabled, ariaLabel: "Enable script", onChange: enabled => { draft.disabled = !enabled; },
  }));
  mount(ui.mountTextInput(field(card, "name", "Name"), {
    value: draft.name, ariaLabel: "Name", onChange: name => { draft.name = name; title.textContent = name || "New Script"; },
  }));
  const folder = mount(ui.mountFolderDropdown(field(card, "folder", "Folder"), {
    value: draft.folder, folders, placeholder: "No folder",
    onChange: name => { draft.folder = name; },
    onCreateFolder: name => {
      const value = name.trim();
      if (!value) return;
      if (!folders.includes(value)) folders.push(value);
      draft.folder = value;
      folder.update({ folders: [...folders], value });
    },
  }));
  const find = field(card, "find", "Find", "Regex pattern · Use (parentheses) to capture groups");
  mount(ui.mountTextArea(find, {
    value: draft.findRegex, rows: 2, ariaLabel: "Find", placeholder: "e.g. \\(OOC:.*?\\) or <tag>(.*?)</tag>",
    onChange: value => { draft.findRegex = value; },
  }));
  const replace = field(card, "replace", "Replace with", "Supports capture groups and HTML");
  const tokens = el("div", { className: "ps-row ps-rx-tokens" });
  replace.before(tokens);
  const replacement = mount(ui.mountTextArea(replace, {
    value: draft.replaceString, rows: 2, ariaLabel: "Replace with",
    placeholder: "Leave empty to delete matches, or use $1, $& and HTML",
    onChange: value => { draft.replaceString = value; },
  }));
  for (const token of ["$&", "$1", "$2", '""', "<b>", "<i>", "<span>", "<mark>", "<del>"]) {
    const tag = token.startsWith("<") ? token.slice(1, -1) : "";
    const button = el("button", {
      className: tag ? "ps-rx-token ps-rx-tag" : "ps-rx-token", text: token,
      attrs: { type: "button", title: token === '""' ? "Clear replacement" : tag ? "Wrap selection or $1" : "Insert " + token },
      onClick: () => {
        const area = replace.querySelector("textarea");
        const value = draft.replaceString;
        const start = area?.selectionStart ?? value.length;
        const end = area?.selectionEnd ?? start;
        const insert = tag
          ? (tag === "span" ? '<span class="">' : token) + (value.slice(start, end) || "$1") + "</" + tag + ">"
          : token;
        draft.replaceString = token === '""' ? "" : value.slice(0, start) + insert + value.slice(end);
        replacement.update({ value: draft.replaceString });
        replacement.focus();
        const caret = Math.min(start + insert.length, draft.replaceString.length);
        area?.ownerDocument.defaultView?.requestAnimationFrame?.(() => {
          if (area.isConnected) area.setSelectionRange(caret, caret);
        });
      },
    });
    button.addEventListener("mousedown", ev => ev.preventDefault());
    tokens.appendChild(button);
  }

  const pair = slot(card, "choices", "ps-setting-pair");
  const flags = field(pair, "flags", "Flags");
  flags.className = "ps-rx-flags";
  const flagControls = new Map<string, { update(next: { checked: boolean }): void }>();
  for (const [flag, hint] of FLAGS) {
    const target = slot(flags, flag);
    target.title = hint;
    flagControls.set(flag, mount(ui.mountCheckbox(target, {
      label: flag, checked: draft.flags.includes(flag), onChange: checked => {
        const next = new Set(draft.flags);
        if (checked && (flag === "u" || flag === "v")) {
          const other = flag === "u" ? "v" : "u";
          next.delete(other);
          flagControls.get(other)?.update({ checked: false });
        }
        if (checked) next.add(flag);
        else next.delete(flag);
        draft.flags = FLAGS.map(([key]) => key).filter(key => next.has(key)).join("");
      },
    })));
  }
  function checks<T extends string>(parent: HTMLElement, options: [T, string][], values: Set<T>) {
    parent.className = "ps-row ps-rx-checks";
    for (const [value, label] of options) {
      mount(ui.mountCheckbox(slot(parent, value), {
        label, checked: values.has(value), onChange: checked => {
          if (checked) values.add(value);
          else values.delete(value);
          showTargets();
        },
      }));
    }
  }
  checks(field(pair, "placement", "Applies to"), PLACEMENTS, draft.placement);
  const more = el("details", { className: "ps-rx-more" }, [el("summary", { text: "All options…" })]);
  card.appendChild(more);
  more.open = draft.expanded;
  more.addEventListener("toggle", () => { draft.expanded = more.open; });
  checks(field(more, "target", "Target"), TARGETS, draft.targets);
  const depths = slot(more, "depth", "ps-setting-pair");
  for (const key of ["min", "max"] as const) {
    const label = key === "min" ? "Minimum depth" : "Maximum depth";
    const input = el("input", {
      className: "ps-input", attrs: { type: "number", min: "0", placeholder: "No limit", "aria-label": label, value: draft[key] },
      onInput: () => { draft[key] = input.value; },
    });
    field(depths, key, label).appendChild(input);
  }
  const macros = el("select", {
    className: "ps-select", attrs: { "aria-label": "Macro substitution" },
    onChange: () => { draft.macros = macros.value as RegexMacroModeDTO; },
  }, ["none", "find", "raw", "escaped", "after"].map(value =>
    el("option", { text: value[0].toUpperCase() + value.slice(1), attrs: { value } })));
  macros.value = draft.macros;
  field(more, "macros", "Macro substitution").appendChild(macros);
  mount(ui.mountCheckbox(slot(more, "run-on-edit"), {
    checked: draft.runOnEdit, label: "Run on edit", onChange: value => { draft.runOnEdit = value; },
  }));
  mount(ui.mountTextArea(field(more, "trim", "Trim strings", "One per line"), {
    value: draft.trim, rows: 2, ariaLabel: "Trim strings", onChange: value => { draft.trim = value; },
  }));
  mount(ui.mountTextInput(field(more, "description", "Description"), {
    value: draft.description, ariaLabel: "Description", onChange: value => { draft.description = value; },
  }));
  const error = el("div", { attrs: { role: "alert" } });
  const submit = () => {
    if (!draft.name.trim()) return "Enter a script name.";
    if (!draft.findRegex.trim()) return "Enter a pattern in Find.";
    if (!draft.placement.size) return "Choose at least one option under Applies to.";
    if (!draft.targets.size) return "Choose at least one target under All options.";
    try { new RegExp(draft.findRegex, draft.flags); }
    catch (e) { return e instanceof Error ? e.message : "Invalid regular expression."; }
    const minDepth = draft.min === "" ? null : Number(draft.min);
    const maxDepth = draft.max === "" ? null : Number(draft.max);
    if ([minDepth, maxDepth].some(n => n !== null && (!Number.isInteger(n) || n < 0))
        || (minDepth !== null && maxDepth !== null && minDepth > maxDepth)) {
      return "Check the depth range under All options.";
    }
    const targets = [...draft.targets];
    save({
      id: draft.id, name: draft.name.trim(), folder: draft.folder, findRegex: draft.findRegex,
      replaceString: draft.replaceString, flags: draft.flags, placement: [...draft.placement],
      target: targets.length === 1 ? targets[0] : targets, minDepth, maxDepth,
      trimStrings: draft.trim.split(/\r?\n/).filter(Boolean), runOnEdit: draft.runOnEdit,
      substituteMacros: draft.macros, disabled: draft.disabled, description: draft.description,
    });
    return "";
  };
  card.append(error, el("div", { className: "ps-row ps-rx-actions" }, [
    el("button", { text: "Cancel", className: "ps-btn ps-btn-sm", attrs: { type: "button", "data-ps-cancel-regex": "true" }, onClick: cancel }),
    el("button", {
      text: draft.id ? "Save changes" : "Save script", className: "ps-btn ps-btn-primary",
      attrs: { type: "button", "data-ps-add-regex": "true" }, onClick: () => { error.textContent = submit(); },
    }),
  ]));
  return () => { for (const handle of handles) handle.destroy(); };
}
