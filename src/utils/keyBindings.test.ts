import { describe, expect, it } from "vitest";
import {
  actionForEvent,
  actionUsing,
  bindingFromEvent,
  DEFAULT_KEY_BINDINGS,
  formatBinding,
  isDefaultFor,
  isReservedBinding,
  pageMoveFor,
  parseKeyBindings,
  resetToDefault,
  sameBinding,
} from "./keyBindings";

const ev = (key: string, mods = {}) => ({
  key,
  metaKey: false,
  altKey: false,
  ctrlKey: false,
  shiftKey: false,
  ...mods,
});

const plain = (key: string) => ({ key, meta: false, alt: false, ctrl: false, shift: false });

describe("actionForEvent", () => {
  it("default bindings reproduce today's keys", () => {
    expect(actionForEvent(ev(" "), DEFAULT_KEY_BINDINGS)).toBe("nextPage");
    expect(actionForEvent(ev("ArrowLeft"), DEFAULT_KEY_BINDINGS)).toBe("pageLeft");
    expect(actionForEvent(ev("ArrowRight"), DEFAULT_KEY_BINDINGS)).toBe("pageRight");
    expect(actionForEvent(ev("Home"), DEFAULT_KEY_BINDINGS)).toBe("firstPage");
    expect(actionForEvent(ev("End"), DEFAULT_KEY_BINDINGS)).toBe("lastPage");
    expect(actionForEvent(ev("ArrowDown", { altKey: true }), DEFAULT_KEY_BINDINGS)).toBe(
      "nextFile",
    );
    expect(actionForEvent(ev("ArrowUp", { altKey: true }), DEFAULT_KEY_BINDINGS)).toBe("prevFile");
    expect(
      actionForEvent(ev("ArrowDown", { altKey: true, shiftKey: true }), DEFAULT_KEY_BINDINGS),
    ).toBeNull();
    expect(actionForEvent(ev(" ", { metaKey: true }), DEFAULT_KEY_BINDINGS)).toBeNull();
  });

  it("ignores unrelated keys", () => {
    expect(actionForEvent(ev("a"), DEFAULT_KEY_BINDINGS)).toBeNull();
    expect(actionForEvent(ev("Enter"), DEFAULT_KEY_BINDINGS)).toBeNull();
    expect(actionForEvent(ev("ArrowDown"), DEFAULT_KEY_BINDINGS)).toBeNull();
    expect(actionForEvent(ev("ArrowLeft", { altKey: true }), DEFAULT_KEY_BINDINGS)).toBeNull();
  });

  it.each([
    "shiftKey",
    "altKey",
    "ctrlKey",
    "metaKey",
  ] as const)("does not match the default page keys while %s is held", (modifier) => {
    for (const k of [" ", "ArrowLeft", "ArrowRight", "Home", "End"]) {
      expect(actionForEvent(ev(k, { [modifier]: true }), DEFAULT_KEY_BINDINGS)).toBeNull();
    }
  });

  it("matches letters regardless of case", () => {
    const bindings = { ...DEFAULT_KEY_BINDINGS, nextPage: [plain("j")] };
    expect(actionForEvent(ev("J"), bindings)).toBe("nextPage");
  });
});

describe("actionUsing", () => {
  it("returns the first action that holds the binding", () => {
    expect(actionUsing(plain("Home"), DEFAULT_KEY_BINDINGS)).toBe("firstPage");
    expect(actionUsing(plain("x"), DEFAULT_KEY_BINDINGS)).toBeNull();
  });
});

describe("sameBinding", () => {
  it("compares the key and every modifier", () => {
    expect(sameBinding(plain("a"), plain("a"))).toBe(true);
    expect(sameBinding(plain("a"), { ...plain("a"), shift: true })).toBe(false);
    expect(sameBinding(plain("a"), plain("b"))).toBe(false);
  });
});

describe("pageMoveFor", () => {
  it("swaps left/right by reading direction", () => {
    expect(pageMoveFor("pageLeft", true)).toBe("next");
    expect(pageMoveFor("pageLeft", false)).toBe("prev");
    expect(pageMoveFor("pageRight", true)).toBe("prev");
    expect(pageMoveFor("pageRight", false)).toBe("next");
    expect(pageMoveFor("nextPage", true)).toBe("next");
    expect(pageMoveFor("nextPage", false)).toBe("next");
    expect(pageMoveFor("firstPage", true)).toBe("first");
    expect(pageMoveFor("lastPage", false)).toBe("last");
  });
});

describe("bindingFromEvent", () => {
  it("ignores lone modifiers and lowercases letters", () => {
    expect(bindingFromEvent(ev("Shift", { shiftKey: true }))).toBeNull();
    expect(bindingFromEvent(ev("Meta", { metaKey: true }))).toBeNull();
    expect(bindingFromEvent(ev("K", { shiftKey: true }))).toEqual({
      key: "k",
      meta: false,
      alt: false,
      ctrl: false,
      shift: true,
    });
  });
});

describe("isReservedBinding", () => {
  it("reserves keys the app or the OS needs", () => {
    for (const b of [
      { key: "w", meta: true },
      { key: "q", meta: true },
      { key: ",", meta: true },
      { key: "h", meta: true },
      { key: "m", meta: true },
      { key: "Delete" },
      { key: "Backspace", meta: true },
      { key: "Escape" },
      { key: "Tab" },
      { key: "Tab", shift: true },
    ])
      expect(isReservedBinding({ ...plain(""), ...b })).toBe(true);
    expect(isReservedBinding(plain("Backspace"))).toBe(false);
    expect(isReservedBinding(plain("w"))).toBe(false);
  });

  it("reserves every trash-key variant the file list and viewer react to", () => {
    for (const b of [
      { key: "Delete", shift: true },
      { key: "Delete", alt: true },
      { key: "Delete", meta: true },
      { key: "Backspace", meta: true, shift: true },
      { key: "Backspace", meta: true, alt: true },
    ])
      expect(isReservedBinding({ ...plain(""), ...b })).toBe(true);
    expect(isReservedBinding({ ...plain("Backspace"), alt: true })).toBe(false);
  });

  it("reserves the shortcuts of the macOS default menu (exact modifiers)", () => {
    for (const b of [
      { key: "a", meta: true },
      { key: "c", meta: true },
      { key: "v", meta: true },
      { key: "x", meta: true },
      { key: "z", meta: true },
      { key: "z", meta: true, shift: true },
      { key: "h", meta: true, alt: true },
      { key: "f", meta: true, ctrl: true },
    ])
      expect(isReservedBinding({ ...plain(""), ...b })).toBe(true);
    expect(isReservedBinding({ ...plain("j"), meta: true })).toBe(false);
    expect(isReservedBinding({ ...plain("a"), meta: true, shift: true })).toBe(false);
    expect(isReservedBinding(plain("a"))).toBe(false);
  });

  it("reserves keys that do not name a real key (dead keys, IME, unknown)", () => {
    for (const key of ["Dead", "Unidentified", "Process"]) {
      expect(isReservedBinding(plain(key))).toBe(true);
      expect(isReservedBinding({ ...plain(key), alt: true })).toBe(true);
    }
  });

  it("drops stored bindings with such keys", () => {
    expect(parseKeyBindings({ nextPage: [plain("Dead"), plain("j")] }).nextPage).toEqual([
      plain("j"),
    ]);
  });
});

describe("parseKeyBindings", () => {
  it("falls back to the defaults for missing or malformed values", () => {
    expect(parseKeyBindings(undefined)).toEqual(DEFAULT_KEY_BINDINGS);
    expect(parseKeyBindings("x")).toEqual(DEFAULT_KEY_BINDINGS);
  });

  it("drops invalid, reserved and duplicate bindings", () => {
    const parsed = parseKeyBindings({
      nextPage: [plain("j"), { key: 3 }, plain("Delete")],
      pageLeft: [],
      lastPage: [plain("j")],
      unknownAction: [plain("x")],
    });
    expect(parsed.nextPage).toEqual([plain("j")]);
    expect(parsed.pageLeft).toEqual([]);
    expect(parsed.lastPage).toEqual([]); // nextPage と重なるので捨てる
    expect(parsed.firstPage).toEqual(DEFAULT_KEY_BINDINGS.firstPage);
    expect("unknownAction" in parsed).toBe(false);
  });

  it("lowercases stored single-character keys before checking reserved and duplicates", () => {
    const parsed = parseKeyBindings({
      nextPage: [plain("J"), { ...plain("W"), meta: true }],
      lastPage: [plain("j")],
    });
    expect(parsed.nextPage).toEqual([plain("j")]);
    expect(parsed.lastPage).toEqual([]);
    expect(actionForEvent(ev("j"), parsed)).toBe("nextPage");
  });

  it("lets the earlier action win when a custom binding takes another action's default", () => {
    const parsed = parseKeyBindings({ nextPage: [plain("Home")] });
    expect(parsed.nextPage).toEqual([plain("Home")]);
    expect(parsed.firstPage).toEqual([]);
  });
});

describe("formatBinding", () => {
  it("shows modifiers in ⌃⌥⇧⌘ order and names special keys", () => {
    expect(formatBinding({ ...plain("ArrowDown"), alt: true })).toBe("⌥↓");
    expect(formatBinding(plain(" "))).toBe("Space");
    expect(formatBinding({ ...plain("k"), meta: true, shift: true })).toBe("⇧⌘K");
    expect(formatBinding({ ...plain("ArrowLeft"), ctrl: true, alt: true })).toBe("⌃⌥←");
    expect(formatBinding(plain("Home"))).toBe("Home");
  });
});

describe("isDefaultFor", () => {
  it("is true only while the action has exactly its default keys", () => {
    expect(isDefaultFor(DEFAULT_KEY_BINDINGS, "nextPage")).toBe(true);
    const added = { ...DEFAULT_KEY_BINDINGS, nextPage: [plain(" "), plain("j")] };
    expect(isDefaultFor(added, "nextPage")).toBe(false);
    expect(isDefaultFor({ ...DEFAULT_KEY_BINDINGS, nextPage: [] }, "nextPage")).toBe(false);
  });
});

describe("resetToDefault", () => {
  it("restores one action and takes its default keys back from other actions", () => {
    const custom = { ...DEFAULT_KEY_BINDINGS, nextPage: [plain("j")], lastPage: [plain(" ")] };
    const reset = resetToDefault(custom, "nextPage");
    expect(reset.nextPage).toEqual([plain(" ")]);
    expect(reset.lastPage).toEqual([]);
    expect(reset.firstPage).toEqual(DEFAULT_KEY_BINDINGS.firstPage);
  });
});
