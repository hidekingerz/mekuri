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
  readKeyBindings,
  removedMessage,
  resetToDefault,
  sameBinding,
  VIEWER_ACTION_LABELS,
  VIEWER_ACTIONS,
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

describe("prevPage", () => {
  it("is listed right after nextPage as 前のページ", () => {
    expect(VIEWER_ACTIONS.slice(0, 2)).toEqual(["nextPage", "prevPage"]);
    expect(VIEWER_ACTION_LABELS.prevPage).toBe("前のページ");
  });

  it("is Shift+Space by default, and plain Space stays nextPage", () => {
    expect(DEFAULT_KEY_BINDINGS.prevPage).toEqual([{ ...plain(" "), shift: true }]);
    expect(actionForEvent(ev(" ", { shiftKey: true }), DEFAULT_KEY_BINDINGS)).toBe("prevPage");
    expect(actionForEvent(ev(" "), DEFAULT_KEY_BINDINGS)).toBe("nextPage");
    expect(actionForEvent(ev(" ", { shiftKey: true, metaKey: true }), DEFAULT_KEY_BINDINGS)).toBe(
      null,
    );
  });

  it("goes to the previous spread in either reading direction", () => {
    expect(pageMoveFor("prevPage", true)).toBe("prev");
    expect(pageMoveFor("prevPage", false)).toBe("prev");
  });

  it("uses the default for saved bindings from before prevPage existed, without a repair", () => {
    const saved = Object.fromEntries(
      VIEWER_ACTIONS.filter((a) => a !== "prevPage").map((a) => [a, DEFAULT_KEY_BINDINGS[a]]),
    );
    const read = readKeyBindings(saved);
    expect(read.bindings).toEqual(DEFAULT_KEY_BINDINGS);
    expect(read.repaired).toBe(false);
  });

  it("leaves Shift+Space with a later action that had it saved, and gives prevPage no key", () => {
    const shiftSpace = { ...plain(" "), shift: true };
    const read = readKeyBindings({ nextPage: [plain(" ")], lastPage: [shiftSpace] });
    expect(read.bindings.lastPage).toEqual([shiftSpace]);
    expect(read.bindings.prevPage).toEqual([]);
    expect(read.repaired).toBe(false);
  });
});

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
    // Shift+Space は前のページの既定なので除く
    const keys = modifier === "shiftKey" ? [] : [" "];
    for (const k of [...keys, "ArrowLeft", "ArrowRight", "Home", "End"]) {
      expect(actionForEvent(ev(k, { [modifier]: true }), DEFAULT_KEY_BINDINGS)).toBeNull();
    }
  });

  it("matches the second key of an action that has several", () => {
    const bindings = { ...DEFAULT_KEY_BINDINGS, nextPage: [plain(" "), plain("j")] };
    expect(actionForEvent(ev("j"), bindings)).toBe("nextPage");
    expect(actionForEvent(ev(" "), bindings)).toBe("nextPage");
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

  it.each([
    "CapsLock",
    "Fn",
    "FnLock",
    "AltGraph",
    "NumLock",
    "ScrollLock",
    "Symbol",
    "SymbolLock",
    "Hyper",
    "Super",
  ])("ignores %s pressed alone", (key) => {
    expect(bindingFromEvent(ev(key))).toBeNull();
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

  it("reserves Esc and Tab with any modifiers", () => {
    for (const b of [
      { key: "Tab", ctrl: true },
      { key: "Tab", alt: true },
      { key: "Tab", meta: true },
      { key: "Escape", shift: true },
      { key: "Escape", alt: true },
      { key: "Escape", ctrl: true },
      { key: "Escape", meta: true },
    ])
      expect(isReservedBinding({ ...plain(""), ...b })).toBe(true);
  });

  it("reserves lone modifier and lock keys (stored values)", () => {
    for (const key of ["Shift", "CapsLock", "Fn", "AltGraph", "NumLock", "Super", "Hyper"]) {
      expect(isReservedBinding(plain(key))).toBe(true);
    }
    expect(parseKeyBindings({ nextPage: [plain("CapsLock"), plain("j")] }).nextPage).toEqual([
      plain("j"),
    ]);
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
    // nextPage と重なるので捨てる。保存されていたキーがすべて捨てられたので既定に戻す
    expect(parsed.lastPage).toEqual(DEFAULT_KEY_BINDINGS.lastPage);
    expect(parsed.firstPage).toEqual(DEFAULT_KEY_BINDINGS.firstPage);
    expect("unknownAction" in parsed).toBe(false);
  });

  it("drops empty keys, null elements and lone modifiers", () => {
    expect(
      parseKeyBindings({ nextPage: [plain(""), null, plain("Control"), plain("j")] }).nextPage,
    ).toEqual([plain("j")]);
  });

  it("lowercases stored single-character keys before checking reserved and duplicates", () => {
    const parsed = parseKeyBindings({
      nextPage: [plain("J"), { ...plain("W"), meta: true }],
      lastPage: [plain("j")],
    });
    expect(parsed.nextPage).toEqual([plain("j")]);
    expect(parsed.lastPage).toEqual(DEFAULT_KEY_BINDINGS.lastPage);
    expect(actionForEvent(ev("j"), parsed)).toBe("nextPage");
  });

  it("lets the earlier action win when a custom binding takes another action's default", () => {
    const parsed = parseKeyBindings({ nextPage: [plain("Home")] });
    expect(parsed.nextPage).toEqual([plain("Home")]);
    expect(parsed.firstPage).toEqual([]);
  });

  it("drops stored bindings whose modifier fields are not booleans", () => {
    for (const bad of [
      { ...plain("j"), meta: 1 },
      { ...plain("j"), alt: "false" },
      { ...plain("j"), ctrl: null },
      { key: "j", meta: false, alt: false, ctrl: false },
    ]) {
      expect(parseKeyBindings({ nextPage: [bad, plain("k")] }).nextPage).toEqual([plain("k")]);
    }
  });

  it("drops keys longer than 32 characters", () => {
    const long = "A".repeat(33);
    expect(parseKeyBindings({ nextPage: [plain(long), plain("k")] }).nextPage).toEqual([
      plain("k"),
    ]);
    const max = "A".repeat(32);
    expect(parseKeyBindings({ nextPage: [plain(max)] }).nextPage).toEqual([plain(max)]);
  });

  it("restores the defaults of an action whose stored keys were all dropped", () => {
    const parsed = parseKeyBindings({ nextPage: [plain("Delete"), { key: 3 }], pageLeft: [] });
    expect(parsed.nextPage).toEqual(DEFAULT_KEY_BINDINGS.nextPage);
    expect(parsed.pageLeft).toEqual([]);
  });

  it("drops a restored default that an earlier action already uses", () => {
    const parsed = parseKeyBindings({ nextPage: [plain("Home")], firstPage: [plain("Delete")] });
    expect(parsed.nextPage).toEqual([plain("Home")]);
    expect(parsed.firstPage).toEqual([]);
  });
});

describe("readKeyBindings", () => {
  it("reports nothing when the value is missing, an action is missing, or empty", () => {
    for (const value of [undefined, {}, { nextPage: [] }, { nextPage: [plain("j")] }]) {
      const read = readKeyBindings(value);
      expect(read.repaired).toBe(false);
      expect(read.repairedActions).toEqual([]);
    }
  });

  it("reports every action when the whole value is not an object", () => {
    for (const value of ["x", 3, null, [plain("j")]]) {
      const read = readKeyBindings(value);
      expect(read.bindings).toEqual(DEFAULT_KEY_BINDINGS);
      expect(read.repaired).toBe(true);
      expect(read.repairedActions).toEqual([
        "nextPage",
        "prevPage",
        "pageLeft",
        "pageRight",
        "firstPage",
        "lastPage",
        "nextFile",
        "prevFile",
      ]);
    }
  });

  it("reports an action whose value is not an array", () => {
    const read = readKeyBindings({ pageLeft: "ArrowLeft" });
    expect(read.bindings.pageLeft).toEqual(DEFAULT_KEY_BINDINGS.pageLeft);
    expect(read.repaired).toBe(true);
    expect(read.repairedActions).toEqual(["pageLeft"]);
  });

  it("reports actions with dropped elements (invalid, reserved, duplicate) in display order", () => {
    const read = readKeyBindings({
      lastPage: [plain("j")],
      nextPage: [plain("j"), { key: 3 }],
      firstPage: [{ ...plain("w"), meta: true }, plain("Home")],
      pageRight: [plain("x")],
    });
    expect(read.repaired).toBe(true);
    expect(read.repairedActions).toEqual(["nextPage", "firstPage", "lastPage"]);
    expect(read.bindings.lastPage).toEqual(DEFAULT_KEY_BINDINGS.lastPage);
  });

  it("does not report a missing action whose default an earlier action took", () => {
    const read = readKeyBindings({ nextPage: [plain("Home")] });
    expect(read.bindings.firstPage).toEqual([]);
    expect(read.repaired).toBe(false);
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
    // 数は同じで中身が違う
    expect(isDefaultFor({ ...DEFAULT_KEY_BINDINGS, nextPage: [plain("j")] }, "nextPage")).toBe(
      false,
    );
  });
});

describe("resetToDefault", () => {
  it("restores one action and takes its default keys back from other actions", () => {
    const custom = { ...DEFAULT_KEY_BINDINGS, nextPage: [plain("j")], lastPage: [plain(" ")] };
    const { bindings: reset, removed } = resetToDefault(custom, "nextPage");
    expect(reset.nextPage).toEqual([plain(" ")]);
    expect(reset.lastPage).toEqual([]);
    expect(reset.firstPage).toEqual(DEFAULT_KEY_BINDINGS.firstPage);
    expect(removed).toEqual([{ action: "lastPage", binding: plain(" ") }]);
  });

  it("removes nothing when no other action uses the default keys", () => {
    const custom = { ...DEFAULT_KEY_BINDINGS, nextPage: [plain("j")] };
    const { bindings, removed } = resetToDefault(custom, "nextPage");
    expect(bindings).toEqual(DEFAULT_KEY_BINDINGS);
    expect(removed).toEqual([]);
  });

  it("keeps the other keys of the action it removes from", () => {
    const custom = {
      ...DEFAULT_KEY_BINDINGS,
      nextFile: [plain("n")],
      lastPage: [plain("End"), { ...plain("ArrowDown"), alt: true }],
    };
    const { bindings, removed } = resetToDefault(custom, "nextFile");
    expect(bindings.lastPage).toEqual([plain("End")]);
    expect(removed).toEqual([
      { action: "lastPage", binding: { ...plain("ArrowDown"), alt: true } },
    ]);
  });
});

describe("removedMessage", () => {
  it("names each removed key and the action it was removed from", () => {
    expect(removedMessage([])).toBeNull();
    expect(
      removedMessage([{ action: "nextFile", binding: { ...plain("ArrowDown"), alt: true } }]),
    ).toBe("「⌥↓」を『次のファイル』から外しました");
    expect(
      removedMessage([
        { action: "lastPage", binding: plain(" ") },
        { action: "prevFile", binding: plain(" ") },
      ]),
    ).toBe("「Space」を『最後のページ』から外しました、「Space」を『前のファイル』から外しました");
  });
});
