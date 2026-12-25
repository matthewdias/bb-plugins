// What Declutter can hide, how it finds each thing in bb's DOM, and the CSS
// that hides it.
//
// bb has no setting for any of this: it draws every thread-header control,
// message action and selection-bar button that is registered, and every
// composer banner. So the only lever is CSS, keyed on what bb's markup
// publishes. Each selector below names an attribute bb sets on purpose (a
// data-* hook or an accessible name), never a class. If bb renames one, the
// cost is that an item shows again, not a broken app.
//
// An item is identified by what a person can see — the plugin that draws it
// and its accessible name — because bb gives these surfaces no stable ids:
//
//   header   a plugin's control: [data-bb-plugin=P] > [role=group][aria-label=L]
//            bb's own button:    button[aria-label=L] outside any plugin root
//            bb's split button:  [data-thread-header-responsive-action], named by
//                                its first button. Commit has no aria-label, only
//                                text, which CSS cannot match, so the overlay
//                                marks those (markTextNamed) and CSS hides the mark.
//   banner   [data-app-composer] > div > [data-bb-plugin=P]. One per plugin;
//            bb does not mark which of a plugin's banners is which.
//   message  [data-message-column] div > button[aria-label=L]
//            :has(~ button[aria-label="Message actions"]). bb puts no hook on
//            the bar that holds a message's actions, so an action is found by
//            the one button every bar ends with, its menu. bb draws these
//            itself, plugin actions included, so only the label tells them
//            apart.
//   selection [role=group][aria-label="Selection actions"] > div > button. The
//            buttons have text and no aria-label, so the overlay marks them
//            (markTextNamed), as it does Commit.
//
// A :has() goes on the element being hidden, never on an ancestor of it. In
// Chrome, `div:has(…) > button` makes every div a :has() anchor, and then any
// change inside one (a keystroke in a question card's text box, say) restyles
// the whole thread: 35ms a keystroke from this one rule, on a thread with
// sixty plugins' stylesheets.

export const SURFACES = ["header", "banner", "message", "selection"] as const;
export type Surface = (typeof SURFACES)[number];

export interface Item {
  surface: Surface;
  /** The plugin that draws it, or null for bb's own (and for every message action and selection button). */
  pluginId: string | null;
  /** Its accessible name, shortcut hint removed. Null for banners, which have none. */
  label: string | null;
}

export const LABEL_MAX = 300;
export const PLUGIN_ID_MAX = 200;

/** One string per item, lossless, so the hidden list can be turned back into CSS. */
export function keyOf(item: Item): string {
  return JSON.stringify([item.surface, item.pluginId, item.label]);
}

export function itemOf(key: string): Item | null {
  try {
    const parsed: unknown = JSON.parse(key);
    if (!Array.isArray(parsed) || parsed.length !== 3) return null;
    const [surface, pluginId, label] = parsed as unknown[];
    if (!SURFACES.includes(surface as Surface)) return null;
    if (pluginId !== null && typeof pluginId !== "string") return null;
    if (label !== null && typeof label !== "string") return null;
    return { surface: surface as Surface, pluginId, label };
  } catch {
    return null;
  }
}

/**
 * bb appends the keyboard shortcut to some names: "Show right panel (⌘ J)",
 * "Open workspace in VS Code (⌘ O)". Dropped, so the item is the same on
 * every platform; `labelSelector` matches either form.
 */
export function cleanLabel(label: string): string {
  return label.replace(/\s+\([^()]*(?:[⌘⌥⇧⌃]|\bCtrl\b|\bAlt\b|\bShift\b)[^()]*\)$/u, "").trim();
}

const HEADER_ROW = '[data-testid="app-page-header-content-row"]';
const HEADER_PLUGINS = "[data-thread-header-workflow-actions] > [data-bb-plugin]";
const RESPONSIVE = "[data-thread-header-responsive-action]";
const BANNERS = "[data-app-composer] > div > [data-bb-plugin]";
// Not an attribute on the bar: the only one it has ever carried came from the
// Chat Timestamps plugin, and went when that plugin was switched off.
const MESSAGE_MENU = "Message actions";
const MESSAGE_BAR = `[data-message-column] div:has(> button[aria-label="${MESSAGE_MENU}"])`;
const MESSAGE_ACTION = "[data-message-column] div > button";
const SELECTION_BAR = '[role="group"][aria-label="Selection actions"]';

/** Set by the overlay on what it hides but CSS cannot name: see markTextNamed. */
export const MARK_ATTR = "data-declutter-hidden";

/** A CSS string literal. */
function str(value: string): string {
  return `"${value.replace(/["\\]/g, "\\$&").replace(/\n/g, "\\a ")}"`;
}

/** Matches the clean label with or without bb's shortcut hint after it. */
function labelSelectors(prefix: string, label: string): string[] {
  return [`${prefix}[aria-label=${str(label)}]`, `${prefix}[aria-label^=${str(`${label} (`)}]`];
}

export function selectorsFor(item: Item): string[] {
  switch (item.surface) {
    case "header":
      if (item.label === null) return [];
      if (item.pluginId !== null) {
        return [
          `[data-thread-header-workflow-actions] > [data-bb-plugin=${str(item.pluginId)}] > [role="group"][aria-label=${str(item.label)}]`,
        ];
      }
      return [
        // A split button (Open in VS Code and its app chooser) is hidden whole.
        `${HEADER_ROW} ${RESPONSIVE}:has(${labelSelectors("button", item.label).join(", ")})`,
        ...labelSelectors("button", item.label).map(
          (button) => `${HEADER_ROW} ${button}:not([data-bb-plugin-root] *)`,
        ),
        `${HEADER_ROW} ${RESPONSIVE}[${MARK_ATTR}]`,
      ];
    case "banner":
      return item.pluginId === null
        ? []
        : [`[data-app-composer] > div > [data-bb-plugin=${str(item.pluginId)}]`];
    case "message":
      if (item.label === null) return [];
      // The menu is the bar's last button, so it has no menu after it.
      if (item.label === MESSAGE_MENU) return labelSelectors(MESSAGE_ACTION, item.label);
      return labelSelectors(MESSAGE_ACTION, item.label).map(
        (button) => `${button}:has(~ button[aria-label="${MESSAGE_MENU}"])`,
      );
    case "selection":
      // The bar itself when nothing in it is left, or one of its parts.
      return item.label === null ? [] : [`${SELECTION_BAR}[${MARK_ATTR}]`, `${SELECTION_BAR} [${MARK_ATTR}]`];
  }
}

/** The stylesheet that hides `items`. Empty when nothing is hidden. */
export function stylesheetFor(items: readonly Item[]): string {
  const selectors = [...new Set(items.flatMap(selectorsFor))];
  if (selectors.length === 0) return "";
  return `${selectors.join(",\n")} {\n  display: none !important;\n}\n`;
}

function attr(el: Element, name: string): string | null {
  const value = el.getAttribute(name)?.trim();
  return value ? value : null;
}

/** bb's split buttons under `root`, each named by its first button's label or text. */
function splitButtons(root: ParentNode): { el: Element; label: string }[] {
  const found: { el: Element; label: string }[] = [];
  for (const el of root.querySelectorAll(RESPONSIVE)) {
    if (el.closest("[data-bb-plugin-root]")) continue;
    const button = el.querySelector("button");
    const name = button && (attr(button, "aria-label") ?? button.textContent?.trim());
    if (name) found.push({ el, label: cleanLabel(name) });
  }
  return found;
}

/** The selection bar's buttons under `root`, each with the wrapper that also holds its divider. */
function selectionButtons(bar: Element): { el: Element; label: string }[] {
  const found: { el: Element; label: string }[] = [];
  for (const el of bar.querySelectorAll(":scope > div")) {
    const name = el.querySelector(":scope > button")?.textContent?.trim();
    if (name) found.push({ el, label: cleanLabel(name).slice(0, LABEL_MAX) });
  }
  return found;
}

/** Whether something other than our mark hides `el`, as another plugin may. */
function hiddenByAnother(el: Element): boolean {
  return !el.hasAttribute(MARK_ATTR) && getComputedStyle(el).display === "none";
}

/**
 * Marks what `items` hides that only its text names, and unmarks the rest: bb's
 * split buttons, and the selection bar's buttons. Returns whether any of
 * `items` could need a mark, so the caller knows to keep re-running it as bb
 * re-renders.
 */
export function markTextNamed(root: ParentNode, items: readonly Item[]): boolean {
  const namesOn = (surface: Surface) =>
    new Set(
      items.flatMap((item) => (item.surface === surface && item.pluginId === null && item.label ? [item.label] : [])),
    );
  const header = namesOn("header");
  const selection = namesOn("selection");
  const want = new Set<Element>();
  if (header.size > 0) {
    for (const row of root.querySelectorAll(HEADER_ROW)) {
      for (const split of splitButtons(row)) if (header.has(split.label)) want.add(split.el);
    }
  }
  if (selection.size > 0) {
    for (const bar of root.querySelectorAll(SELECTION_BAR)) {
      const buttons = selectionButtons(bar);
      if (!buttons.some((button) => selection.has(button.label))) continue;
      const shown = buttons.filter((button) => !selection.has(button.label) && !hiddenByAnother(button.el));
      if (shown.length === 0) {
        want.add(bar);
        continue;
      }
      for (const button of buttons) if (selection.has(button.label)) want.add(button.el);
      // bb puts a divider before every button but the first it drew.
      const divider = shown[0]!.el.querySelector(":scope > span[aria-hidden]");
      if (divider) want.add(divider);
    }
  }
  for (const el of root.querySelectorAll(`[${MARK_ATTR}]`)) if (!want.has(el)) el.removeAttribute(MARK_ATTR);
  for (const el of want) if (!el.hasAttribute(MARK_ATTR)) el.setAttribute(MARK_ATTR, "");
  return header.size > 0 || selection.size > 0;
}

/**
 * Everything of the four kinds on screen now, hidden ones included: hiding
 * is `display: none`, so a hidden item is still in the DOM and still found.
 */
export function scan(root: ParentNode): Item[] {
  const found = new Map<string, Item>();
  const add = (item: Item) => {
    if (item.label !== null) item.label = item.label.slice(0, LABEL_MAX);
    if (item.pluginId !== null && item.pluginId.length > PLUGIN_ID_MAX) return;
    found.set(keyOf(item), item);
  };

  for (const group of root.querySelectorAll(`${HEADER_PLUGINS} > [role="group"][aria-label]`)) {
    const pluginId = attr(group.parentElement!, "data-bb-plugin");
    const label = attr(group, "aria-label");
    if (pluginId && label) add({ surface: "header", pluginId, label });
  }

  for (const row of root.querySelectorAll(HEADER_ROW)) {
    for (const button of row.querySelectorAll("button[aria-label]")) {
      if (button.closest(`[data-bb-plugin-root], ${RESPONSIVE}`)) continue;
      const label = attr(button, "aria-label");
      if (label) add({ surface: "header", pluginId: null, label: cleanLabel(label) });
    }
    for (const split of splitButtons(row)) add({ surface: "header", pluginId: null, label: split.label });
  }

  for (const banner of root.querySelectorAll(BANNERS)) {
    const pluginId = attr(banner, "data-bb-plugin");
    if (pluginId) add({ surface: "banner", pluginId, label: null });
  }

  for (const button of root.querySelectorAll(`${MESSAGE_BAR} > button[aria-label]`)) {
    const label = attr(button, "aria-label");
    if (label) add({ surface: "message", pluginId: null, label: cleanLabel(label) });
  }

  for (const bar of root.querySelectorAll(SELECTION_BAR)) {
    for (const { label } of selectionButtons(bar)) add({ surface: "selection", pluginId: null, label });
  }

  return [...found.values()];
}
