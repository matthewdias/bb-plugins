// The scanner and the stylesheet against bb's markup (tests/fixture.ts):
// what is found, and that hiding one item hides exactly that item.
import { beforeEach, describe, expect, it } from "vitest";
import { cleanLabel, itemOf, keyOf, MARK_ATTR, markTextNamed, scan, selectorsFor, stylesheetFor, type Item } from "../lib/items";
import { allByLabel, byLabel, byPlugin, mountBb, mountSelectionBar } from "./fixture";

/** Hidden when it, or an ancestor, matches a rule for `items`. */
function hiddenBy(items: Item[], el: Element): boolean {
  const selectors = items.flatMap(selectorsFor);
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (selectors.some((selector) => node!.matches(selector))) return true;
  }
  return false;
}

const header = (pluginId: string | null, label: string): Item => ({ surface: "header", pluginId, label });
const banner = (pluginId: string): Item => ({ surface: "banner", pluginId, label: null });
const message = (label: string): Item => ({ surface: "message", pluginId: null, label });

beforeEach(mountBb);

describe("scan", () => {
  it("finds every header control, banner and message action", () => {
    const keys = scan(document).map(keyOf).sort();
    expect(keys).toEqual(
      [
        header("side-chats", "Side chats"),
        header("thread-summary", "Thread Summary"),
        header(null, "Thread actions"),
        header(null, "Open workspace in VS Code"),
        header(null, "Commit"),
        header(null, "Close pane"),
        header(null, "Show right panel"),
        banner("follow-up"),
        banner("gh-context"),
        message("Copy message"),
        message("Edit message"),
        message("Mark unread from here"),
        message("Reply in side chat"),
        message("Message actions"),
      ]
        .map(keyOf)
        .sort(),
    );
  });

  it("does not list a plugin's own buttons as bb's", () => {
    const labels = scan(document).map((item) => item.label);
    expect(labels).not.toContain("Open side chat");
    expect(labels).not.toContain("Git: main → origin/main");
  });

  it("names a split button by its first half only", () => {
    const labels = scan(document).map((item) => item.label);
    expect(labels).not.toContain("Choose another app to open workspace");
  });

  it("finds nothing outside bb's markup", () => {
    document.body.innerHTML = `<div data-bb-plugin="x"><button aria-label="Stray"></button></div>`;
    expect(scan(document)).toEqual([]);
  });
});

describe("hiding", () => {
  it("hides one plugin's header control and nothing else", () => {
    const items = [header("side-chats", "Side chats")];
    expect(hiddenBy(items, byLabel("Side chats"))).toBe(true);
    expect(hiddenBy(items, byLabel("Thread Summary"))).toBe(false);
    expect(hiddenBy(items, byLabel("Close pane"))).toBe(false);
  });

  it("hides bb's own header button whether or not it carries a shortcut", () => {
    expect(hiddenBy([header(null, "Show right panel")], byLabel("Show right panel (⌘ J)"))).toBe(true);
    expect(hiddenBy([header(null, "Close pane")], byLabel("Close pane"))).toBe(true);
    expect(hiddenBy([header(null, "Close pane")], byLabel("Show right panel (⌘ J)"))).toBe(false);
  });

  it("hides the whole split button, chooser included", () => {
    const items = [header(null, "Open workspace in VS Code")];
    expect(hiddenBy(items, byLabel("Choose another app to open workspace"))).toBe(true);
  });

  it("hides a split button named only by its text, once marked", () => {
    const commit = [...document.querySelectorAll("button")].find((b) => b.textContent === "Commit")!;
    const items = [header(null, "Commit")];
    expect(hiddenBy(items, commit)).toBe(false);
    expect(markTextNamed(document, items)).toBe(true);
    expect(hiddenBy(items, commit)).toBe(true);
    expect(hiddenBy(items, byLabel("Choose another app to open workspace"))).toBe(false);
  });

  it("unmarks a split button once it is shown again", () => {
    markTextNamed(document, [header(null, "Commit")]);
    expect(markTextNamed(document, [])).toBe(false);
    expect(document.querySelector(`[${MARK_ATTR}]`)).toBeNull();
  });

  it("leaves a plugin's buttons alone when a bb button shares the name", () => {
    // A bb rule must not reach into a plugin root.
    const items = [header(null, "Open side chat")];
    expect(hiddenBy(items, byLabel("Open side chat"))).toBe(false);
  });

  it("hides a plugin's banner but not its controls inside the composer", () => {
    const items = [banner("follow-up")];
    expect(hiddenBy(items, byPlugin("[data-app-composer] > div:first-child", "follow-up"))).toBe(true);
    expect(hiddenBy(items, byLabel("Add follow-up"))).toBe(false);
    expect(hiddenBy(items, byPlugin("[data-app-composer]", "gh-context"))).toBe(false);
  });

  it("hides a message action on every message, and only that one", () => {
    const items = [message("Mark unread from here")];
    expect(hiddenBy(items, byLabel("Mark unread from here"))).toBe(true);
    expect(allByLabel("Copy message").some((button) => hiddenBy(items, button))).toBe(false);
  });

  it("hides a message action with or without another plugin's mark on the bar", () => {
    // Chat Timestamps marks the bar of the second message and not the first.
    const [inAnswer, bare, marked] = allByLabel("Copy message");
    const items = [message("Copy message")];
    expect(hiddenBy(items, bare!)).toBe(true);
    expect(hiddenBy(items, marked!)).toBe(true);
    expect(hiddenBy(items, inAnswer!)).toBe(false);
  });

  it("hides the message menu itself, and still finds the bar by it", () => {
    const items = [message("Message actions"), message("Edit message")];
    expect(allByLabel("Message actions").every((button) => hiddenBy(items, button))).toBe(true);
    expect(hiddenBy(items, byLabel("Edit message"))).toBe(true);
  });

  it("puts :has() only on the element it hides", () => {
    // An ancestor's :has() makes Chrome restyle the thread on every keystroke.
    mountSelectionBar("Add to chat");
    const items = scan(document);
    expect(items.some((item) => item.surface === "message")).toBe(true);
    expect(items.some((item) => item.surface === "selection")).toBe(true);
    for (const selector of items.flatMap(selectorsFor)) {
      // Names are quoted and may hold parentheses: "Commit (".
      const bare = selector.replace(/"(?:[^"\\]|\\.)*"/g, '""');
      const at = bare.indexOf(":has(");
      if (at === -1) continue;
      let depth = 0;
      let end = at + ":has".length;
      do {
        if (bare[end] === "(") depth++;
        else if (bare[end] === ")") depth--;
        end++;
      } while (depth > 0 && end < bare.length);
      expect(bare.slice(end), selector).toBe("");
    }
  });

  it("writes one rule, or none", () => {
    expect(stylesheetFor([])).toBe("");
    const css = stylesheetFor([message("Copy message"), banner("gh-context")]);
    expect(css.match(/display: none !important/g)).toHaveLength(1);
  });

  it("quotes names that would break a selector", () => {
    const tricky = header(null, 'Say "hi" \\ there');
    const button = document.createElement("button");
    button.setAttribute("aria-label", 'Say "hi" \\ there');
    document.querySelector("[data-thread-header-pane-actions]")!.append(button);
    expect(hiddenBy([tricky], button)).toBe(true);
  });
});

describe("the selection bar", () => {
  const selection = (label: string): Item => ({ surface: "selection", pluginId: null, label });
  const labels = ["Add to chat", "Reply in side chat", "Save note"];

  /** What is left to see: each button's name, with "|" where a divider shows. */
  function visible(items: Item[], bar: Element): string {
    markTextNamed(document, items);
    return [...bar.querySelectorAll("span, button")]
      .filter((el) => !hiddenBy(items, el))
      .map((el) => (el.tagName === "SPAN" ? "|" : el.textContent))
      .join("");
  }

  it("lists its buttons by their text", () => {
    mountSelectionBar(...labels);
    const found = scan(document).filter((item) => item.surface === "selection");
    expect(found.map((item) => item.label)).toEqual(labels);
  });

  it("hides one button with its divider, and nothing on the message bars", () => {
    const bar = mountSelectionBar(...labels);
    const items = [selection("Reply in side chat")];
    expect(visible(items, bar)).toBe("Add to chat|Save note");
    expect(hiddenBy(items, byLabel("Reply in side chat"))).toBe(false);
  });

  it("leaves no leading divider when the first buttons are hidden", () => {
    const bar = mountSelectionBar(...labels);
    expect(visible([selection("Add to chat")], bar)).toBe("Reply in side chat|Save note");
    expect(visible([selection("Add to chat"), selection("Reply in side chat")], bar)).toBe("Save note");
    expect(visible([], bar)).toBe("Add to chat|Reply in side chat|Save note");
  });

  it("skips a button another plugin hid when it looks for the first one left", () => {
    // Inline Comments hides bb's Add to chat this way, and draws its own.
    const bar = mountSelectionBar("Add to chat", "Translate", "Save note");
    bar.querySelector("div")!.style.display = "none";
    const items = [selection("Translate")];
    markTextNamed(document, items);
    expect(hiddenBy(items, bar.querySelectorAll("span")[1]!)).toBe(true);
    // Its marks from the last pass are not taken for another plugin's hiding.
    markTextNamed(document, []);
    expect(bar.querySelectorAll(`[${MARK_ATTR}]`)).toHaveLength(0);
  });

  it("leaves no empty box when every button is hidden", () => {
    const bar = mountSelectionBar(...labels);
    const items = labels.map(selection);
    markTextNamed(document, items);
    expect(hiddenBy(items, bar)).toBe(true);
    expect(hiddenBy([], bar)).toBe(false);
  });

  it("is not touched by hiding the message action of the same name", () => {
    const bar = mountSelectionBar(...labels);
    expect(visible([message("Reply in side chat")], bar)).toBe("Add to chat|Reply in side chat|Save note");
  });
});

describe("keys", () => {
  it("round-trip", () => {
    const selection: Item = { surface: "selection", pluginId: null, label: "L" };
    for (const item of [header("p", "L"), header(null, "L"), banner("p"), message("L"), selection]) {
      expect(itemOf(keyOf(item))).toEqual(item);
    }
  });

  it("refuse anything else", () => {
    expect(itemOf("nope")).toBeNull();
    expect(itemOf(JSON.stringify(["footer", null, "x"]))).toBeNull();
    expect(itemOf(JSON.stringify(["header", 3, "x"]))).toBeNull();
  });
});

describe("cleanLabel", () => {
  it("drops bb's shortcut hint and keeps other parentheses", () => {
    expect(cleanLabel("Show right panel (⌘ J)")).toBe("Show right panel");
    expect(cleanLabel("Search threads (Ctrl K)")).toBe("Search threads");
    expect(cleanLabel("Pull requests (2)")).toBe("Pull requests (2)");
  });
});
