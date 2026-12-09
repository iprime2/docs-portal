import { beforeEach, describe, expect, it } from "vitest";
import { clearPins, parsePins, PIN_LIMIT, pinsSnapshot, togglePin } from "@/lib/pins";

const pins = () => parsePins(pinsSnapshot());

beforeEach(() => {
  const data = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  } as Storage;
});

describe("pinned folders", () => {
  it("pins in order and unpins on a second toggle", () => {
    togglePin("a");
    togglePin("b/c");
    expect(pins()).toEqual(["a", "b/c"]);
    togglePin("a");
    expect(pins()).toEqual(["b/c"]);
  });

  it(`keeps at most ${PIN_LIMIT}, dropping the oldest`, () => {
    for (let i = 0; i < PIN_LIMIT + 2; i++) togglePin(`folder-${i}`);
    expect(pins()).toHaveLength(PIN_LIMIT);
    expect(pins()[0]).toBe("folder-2");
  });

  it("ignores bad stored data and clears", () => {
    localStorage.setItem("pinned-folders", "{not json");
    expect(pins()).toEqual([]);
    localStorage.setItem("pinned-folders", JSON.stringify(["ok", 3, null]));
    expect(pins()).toEqual(["ok"]);
    clearPins();
    expect(pins()).toEqual([]);
  });

  it("is a no-op without storage", () => {
    // @ts-expect-error simulate a browser with storage blocked
    delete globalThis.localStorage;
    expect(() => togglePin("a")).not.toThrow();
    expect(pins()).toEqual([]);
  });
});
