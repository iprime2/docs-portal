import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePinnedFiles, parsePins, pinnedFilesSnapshot, pinsSnapshot, togglePin, togglePinnedFile, clearPinsWithUndo } from "@/lib/pins";
import { clearDevice, pref, PREFS_KEY, setPref, setTheme, THEME_SCRIPT, themePref, applyTheme } from "@/lib/prefs";
import { clearRecentWithUndo, parseRecent, recentSnapshot, rememberRecent } from "@/lib/recent";

// Made-up paths only.
let data: Map<string, string>;
const recent = () => parseRecent(recentSnapshot());
const pins = () => parsePins(pinsSnapshot());
const pinnedFiles = () => parsePinnedFiles(pinnedFilesSnapshot());

beforeEach(() => {
  data = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  } as Storage;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("preferences", () => {
  it("are the defaults when nothing is stored", () => {
    expect(themePref()).toBe("system");
    expect(pref("tools.format", ["image/jpeg", "image/png"], "image/jpeg")).toBe("image/jpeg");
  });

  it.each([
    ["not JSON", "{theme:"],
    ["an array", '["dark"]'],
    ["a string", '"dark"'],
    ["null", "null"],
    ["an unknown theme", '{"theme":"neon"}'],
    ["a theme of the wrong type", '{"theme":1}'],
  ])("fall back to the defaults when the stored value is %s", (_, raw) => {
    data.set(PREFS_KEY, raw);
    expect(themePref()).toBe("system");
  });

  it("never take a value from the object prototype", () => {
    data.set(PREFS_KEY, "{}");
    expect(pref("constructor", [Object], "fallback" as unknown)).toBe("fallback");
  });

  it("round-trip, and changing one keeps the others", () => {
    setTheme("dark");
    setPref("tools.format", "image/webp");
    expect(themePref()).toBe("dark");
    expect(pref("tools.format", ["image/jpeg", "image/webp"], "image/jpeg")).toBe("image/webp");
    setTheme("light");
    expect(themePref()).toBe("light");
    expect(pref("tools.format", ["image/jpeg", "image/webp"], "image/jpeg")).toBe("image/webp");
    expect(JSON.parse(data.get(PREFS_KEY)!)).toEqual({ theme: "light", "tools.format": "image/webp" });
  });

  it("replace a corrupt store when one is set", () => {
    data.set(PREFS_KEY, "{theme:");
    setTheme("dark");
    expect(themePref()).toBe("dark");
  });

  it("tell this tab's listeners when they change", () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal("dispatchEvent", dispatchEvent);
    setTheme("dark");
    expect(dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({ type: `${PREFS_KEY}-change` }));
  });

  it("do nothing, and throw nothing, where storage is blocked", () => {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get: () => { throw new Error("blocked"); } });
    expect(() => setTheme("dark")).not.toThrow();
    expect(themePref()).toBe("system");
    expect(() => clearDevice()()).not.toThrow();
    Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: undefined });
  });
});

describe("theme", () => {
  const root = () => {
    const attrs = new Map<string, string>();
    return {
      attrs,
      setAttribute: (k: string, v: string) => void attrs.set(k, v),
      removeAttribute: (k: string) => void attrs.delete(k),
    };
  };

  it("marks the page light or dark, and System leaves it to the device", () => {
    const el = root();
    applyTheme("dark", el);
    expect(el.attrs.get("data-theme")).toBe("dark");
    applyTheme("light", el);
    expect(el.attrs.get("data-theme")).toBe("light");
    applyTheme("system", el);
    expect(el.attrs.has("data-theme")).toBe(false);
  });

  // The script in the page's head, run as the browser would before the first paint.
  const runScript = (storage: unknown) => {
    const el = root();
    new Function("localStorage", "document", THEME_SCRIPT)(storage, { documentElement: el });
    return el.attrs.get("data-theme");
  };

  it.each([
    ['{"theme":"dark"}', "dark"],
    ['{"theme":"light"}', "light"],
    ['{"theme":"system"}', undefined],
    ['{"theme":"<img>"}', undefined],
    ["{theme:", undefined],
    ["null", undefined],
  ])("the head script applies %s as %s", (raw, theme) => {
    expect(runScript({ getItem: (k: string) => (k === PREFS_KEY ? raw : null) })).toBe(theme);
  });

  it("the head script does nothing when nothing is stored or storage is blocked", () => {
    expect(runScript({ getItem: () => null })).toBeUndefined();
    expect(
      runScript({
        getItem: () => {
          throw new Error("blocked");
        },
      }),
    ).toBeUndefined();
  });
});

describe("clearing with Undo", () => {
  it("clears recent files and Undo puts the same list back", () => {
    rememberRecent("b/two.txt");
    rememberRecent("a/one.pdf");
    const undo = clearRecentWithUndo();
    expect(recent()).toEqual([]);
    expect(data.has("recent-files")).toBe(false);
    undo();
    expect(recent()).toEqual(["a/one.pdf", "b/two.txt"]);
  });

  it("clears pinned folders and files together, and Undo puts both back", () => {
    togglePin("a");
    togglePinnedFile("a/one.pdf");
    const undo = clearPinsWithUndo();
    expect(pins()).toEqual([]);
    expect(pinnedFiles()).toEqual([]);
    undo();
    expect(pins()).toEqual(["a"]);
    expect(pinnedFiles()).toEqual(["a/one.pdf"]);
  });

  it("Undo of an empty list stores nothing", () => {
    const undo = clearRecentWithUndo();
    undo();
    expect(data.has("recent-files")).toBe(false);
  });

  it("Clear this device removes everything the app keeps here, and Undo restores it exactly", () => {
    rememberRecent("a/one.pdf");
    togglePin("a");
    togglePinnedFile("a/one.pdf");
    setTheme("dark");
    data.set("not-this-app", "kept");
    const before = new Map(data);
    const undo = clearDevice();
    expect([...data.keys()]).toEqual(["not-this-app"]);
    expect(themePref()).toBe("system");
    undo();
    expect(data).toEqual(before);
  });

  it("tells this tab's listeners on clear and on Undo", () => {
    rememberRecent("a/one.pdf");
    const dispatchEvent = vi.fn();
    vi.stubGlobal("dispatchEvent", dispatchEvent);
    const undo = clearRecentWithUndo();
    undo();
    expect(dispatchEvent.mock.calls.map(([e]) => e.type)).toEqual(["recent-files-change", "recent-files-change"]);
  });
});
