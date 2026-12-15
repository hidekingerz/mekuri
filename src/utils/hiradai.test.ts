import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { DirectoryEntry } from "../types";
import { DEFAULT_CONDITION, type HiradaiBook, type HiradaiCondition } from "../types/hiradai";
import {
  CONDITIONS,
  conditionLabel,
  emptyText,
  HIRADAI_PADDING_X,
  hiradaiTargets,
  matchBooks,
  obiText,
  parseCondition,
  pickRandom,
  resolveTarget,
  shelfCount,
  shelfWidth,
  sortAll,
} from "./hiradai";

const now = Date.UTC(2026, 11, 14);

function entry(
  name: string,
  modified_ms: number | null = null,
  size: number | null = null,
): DirectoryEntry {
  return {
    name,
    path: `/m/${name}`,
    is_dir: false,
    is_archive: true,
    is_pdf: false,
    has_subfolders: false,
    modified_ms,
    size,
  };
}

function book(name: string, lastOpened: number | null): HiradaiBook {
  return { path: `/m/${name}`, name, size: null, modifiedMs: null, lastOpened };
}

describe("matchBooks", () => {
  it("unopened keeps only books without a record", () => {
    const result = matchBooks(
      [entry("a.zip"), entry("b.zip")],
      new Map([["/m/b.zip", Date.UTC(2026, 0, 1)]]),
      { kind: "unopened" },
      now,
    );
    expect(result.map((b) => b.name)).toEqual(["a.zip"]);
  });

  it("stale keeps unrecorded books and books recorded at least N months ago", () => {
    const result = matchBooks(
      [entry("a.zip"), entry("b.zip"), entry("c.zip")],
      new Map([
        ["/m/b.zip", Date.UTC(2026, 8, 14)],
        ["/m/c.zip", Date.UTC(2026, 8, 15)],
      ]),
      { kind: "stale", months: 3 },
      now,
    );
    expect(result.map((b) => b.name)).toEqual(["a.zip", "b.zip"]);
  });

  it("counts calendar months, clamping to the end of the month", () => {
    const cond: HiradaiCondition = { kind: "stale", months: 1 };
    // 1/31 + 1 か月 = 2/28（2026 は平年）
    const books = [entry("a.zip")];
    const at = (t: number) =>
      matchBooks(books, new Map([["/m/a.zip", Date.UTC(2026, 0, 31)]]), cond, t);
    expect(at(Date.UTC(2026, 1, 28))).toHaveLength(1);
    expect(at(Date.UTC(2026, 1, 28) - 1)).toHaveLength(0);
  });

  it("clamps to Feb 29 in a leap year", () => {
    const books = [entry("a.zip")];
    const at = (t: number) =>
      matchBooks(
        books,
        new Map([["/m/a.zip", Date.UTC(2024, 0, 31)]]),
        { kind: "stale", months: 1 },
        t,
      );
    expect(at(Date.UTC(2024, 1, 29))).toHaveLength(1);
    expect(at(Date.UTC(2024, 1, 28))).toHaveLength(0);
  });

  it("stale includes books without a record whatever their file dates", () => {
    const result = matchBooks(
      [entry("a.zip", now), entry("b.zip", 1000)],
      new Map(),
      { kind: "stale", months: 1 },
      now,
    );
    expect(result.map((b) => b.name)).toEqual(["a.zip", "b.zip"]);
  });

  it("copies size, modified time and last opened into the book", () => {
    const result = matchBooks(
      [entry("a.zip", 123, 456)],
      new Map([["/m/a.zip", 1]]),
      { kind: "stale", months: 1 },
      now,
    );
    expect(result).toEqual([
      { path: "/m/a.zip", name: "a.zip", size: 456, modifiedMs: 123, lastOpened: 1 },
    ]);
  });

  it("uses null for missing size and modified time", () => {
    const e = { ...entry("a.zip") } as DirectoryEntry;
    delete e.modified_ms;
    delete e.size;
    expect(matchBooks([e], new Map(), { kind: "unopened" }, now)).toEqual([
      { path: "/m/a.zip", name: "a.zip", size: null, modifiedMs: null, lastOpened: null },
    ]);
  });
});

describe("pickRandom", () => {
  const seq = (...values: number[]) => {
    let i = 0;
    return () => values[i++];
  };

  it("returns count distinct items chosen by the given random", () => {
    // [a,b,c,d]: i=3 j=floor(.5*4)=2 → [a,b,d,c]; i=2 j=floor(0*3)=0 → [d,b,a,c]; i=1 j=floor(.9*2)=1 → 変わらず
    expect(pickRandom(["a", "b", "c", "d"], 2, seq(0.5, 0, 0.9))).toEqual(["d", "b"]);
  });

  it("returns all items shuffled when count exceeds length", () => {
    expect(pickRandom(["a", "b", "c"], 10, seq(0, 0))).toEqual(["b", "c", "a"]);
  });

  it("returns all items when count equals length", () => {
    expect(pickRandom(["a", "b"], 2, seq(0))).toEqual(["b", "a"]);
  });

  it("does not modify the input", () => {
    const items = ["a", "b", "c"];
    pickRandom(items, 3, seq(0, 0));
    expect(items).toEqual(["a", "b", "c"]);
  });

  it("returns [] for no items or count 0", () => {
    expect(pickRandom([], 3)).toEqual([]);
    expect(pickRandom(["a"], 0)).toEqual([]);
  });

  it("uses Math.random by default", () => {
    const result = pickRandom([1, 2, 3, 4, 5], 3);
    expect(new Set(result).size).toBe(3);
  });
});

describe("shelfCount", () => {
  it.each([
    [0, 3],
    [368, 3],
    [496, 4],
    [1008, 8],
    [3000, 8],
  ])("width %i → %i", (width, expected) => {
    expect(shelfCount(width)).toBe(expected);
  });

  it("changes exactly at the width that fits one more book", () => {
    expect(shelfCount(623)).toBe(4);
    expect(shelfCount(624)).toBe(5);
  });
});

describe("shelfWidth", () => {
  it.each([
    [0, 0],
    [20, 0],
    [32, 0],
    [33, 1],
    [600, 568],
  ])("column %i → %i", (column, expected) => {
    expect(shelfWidth(column)).toBe(expected);
  });

  it("matches the left and right padding of .hiradai in global.css", () => {
    const css = readFileSync(join(__dirname, "../styles/global.css"), "utf8");
    const padding = /\n\.hiradai \{[^}]*?padding:\s*([^;]+);/.exec(css)?.[1].split(/\s+/);
    // padding: 上 左右 下
    expect(padding?.length).toBe(3);
    expect(padding?.[1]).toBe(`${HIRADAI_PADDING_X}px`);
  });
});

describe("obiText", () => {
  it.each([
    [null, "開いた記録なし"],
    [Date.UTC(2026, 7, 10), "4 か月ぶり"],
    [Date.UTC(2025, 11, 14), "1 年ぶり"],
    [Date.UTC(2023, 0, 1), "3 年ぶり"],
    [Date.UTC(2025, 11, 15), "11 か月ぶり"],
    [Date.UTC(2026, 10, 14), "1 か月ぶり"],
    [Date.UTC(2026, 10, 15), "最近開いた"],
    [Date.UTC(2027, 0, 1), "最近開いた"],
  ])("lastOpened %s → %s", (lastOpened, expected) => {
    expect(obiText(book("a.zip", lastOpened), now)).toBe(expected);
  });

  it("counts calendar months with end-of-month clamping", () => {
    // 1/31 から見て 2/28 で 1 か月、3/31 で 2 か月
    const b = book("a.zip", Date.UTC(2026, 0, 31));
    expect(obiText(b, Date.UTC(2026, 1, 28))).toBe("1 か月ぶり");
    expect(obiText(b, Date.UTC(2026, 1, 27))).toBe("最近開いた");
    expect(obiText(b, Date.UTC(2026, 2, 31))).toBe("2 か月ぶり");
    expect(obiText(b, Date.UTC(2026, 2, 30))).toBe("1 か月ぶり");
  });
});

describe("sortAll", () => {
  it("stale puts unrecorded first, then oldest record first, then name", () => {
    const books = [
      book("d.zip", 300),
      book("c.zip", null),
      book("b.zip", 100),
      book("a.zip", 300),
      book("a2.zip", null),
    ];
    expect(sortAll(books, "stale").map((b) => b.name)).toEqual([
      "a2.zip",
      "c.zip",
      "b.zip",
      "a.zip",
      "d.zip",
    ]);
  });

  it("name uses natural order", () => {
    const books = [book("10.zip", null), book("2.zip", 5), book("1.zip", null)];
    expect(sortAll(books, "name").map((b) => b.name)).toEqual(["1.zip", "2.zip", "10.zip"]);
  });

  it("does not modify the input", () => {
    const books = [book("b.zip", null), book("a.zip", null)];
    sortAll(books, "name");
    expect(books.map((b) => b.name)).toEqual(["b.zip", "a.zip"]);
  });
});

describe("conditions", () => {
  it("lists five conditions in order with labels", () => {
    expect(CONDITIONS).toEqual([
      { kind: "unopened" },
      { kind: "stale", months: 1 },
      { kind: "stale", months: 3 },
      { kind: "stale", months: 6 },
      { kind: "stale", months: 12 },
    ]);
    expect(CONDITIONS.map(conditionLabel)).toEqual([
      "開いた記録のない本",
      "1 か月以上開いていない本",
      "3 か月以上開いていない本",
      "半年以上開いていない本",
      "1 年以上開いていない本",
    ]);
  });

  it("emptyText", () => {
    expect(emptyText({ kind: "unopened" })).toBe("この中の本は、すべて開いた記録があります");
    expect(emptyText({ kind: "stale", months: 6 })).toBe("半年以上開いていない本はありません");
  });
});

describe("hiradaiTargets / resolveTarget", () => {
  it("lists favorites then their subfolders with labels", () => {
    expect(hiradaiTargets(["/m/manga", "/m/mag"], ["/m/manga/作者A/完結", "/x/orphan"])).toEqual([
      { path: "/m/manga", label: "manga" },
      { path: "/m/mag", label: "mag" },
      { path: "/m/manga/作者A/完結", label: "manga / 作者A/完結" },
    ]);
  });

  it("does not repeat a folder that is itself a favorite", () => {
    expect(hiradaiTargets(["/m/manga"], ["/m/manga"])).toEqual([
      { path: "/m/manga", label: "manga" },
    ]);
  });

  it("falls back to the first target when the saved one is gone, null when none", () => {
    const targets = [{ path: "/a" }, { path: "/b" }];
    expect(resolveTarget("/b", targets)).toBe("/b");
    expect(resolveTarget("/z", targets)).toBe("/a");
    expect(resolveTarget(null, targets)).toBe("/a");
    expect(resolveTarget("/a", [])).toBeNull();
  });
});

describe("parseCondition", () => {
  it("accepts valid values", () => {
    for (const c of CONDITIONS) expect(parseCondition(c)).toEqual(c);
  });

  it("repairs broken values", () => {
    expect(parseCondition({ kind: "stale", months: 2 })).toEqual(DEFAULT_CONDITION);
    expect(parseCondition("x")).toEqual(DEFAULT_CONDITION);
    expect(parseCondition(null)).toEqual(DEFAULT_CONDITION);
    expect(parseCondition({ kind: "other" })).toEqual(DEFAULT_CONDITION);
    expect(parseCondition({ kind: "stale" })).toEqual(DEFAULT_CONDITION);
  });
});

it("parseCondition ignores key order and extra keys", () => {
  expect(parseCondition({ months: 6, kind: "stale", extra: 1 })).toEqual({
    kind: "stale",
    months: 6,
  });
  expect(parseCondition({ kind: "unopened", months: 6 })).toEqual({ kind: "unopened" });
});

it("hiradaiTargets skips duplicates and favorites nested in other favorites", () => {
  expect(hiradaiTargets(["/m", "/m/manga"], ["/m/manga", "/m/x", "/m/x"])).toEqual([
    { path: "/m", label: "m" },
    { path: "/m/manga", label: "manga" },
    { path: "/m/x", label: "m / x" },
  ]);
  expect(hiradaiTargets(["/m/manga"], ["/m/manga/"])).toEqual([
    { path: "/m/manga", label: "manga" },
  ]);
});

it("parseCondition rejects unknown kinds even with valid months", () => {
  expect(parseCondition({ kind: "x", months: 6 })).toEqual(DEFAULT_CONDITION);
});

it("obiText counts across year boundaries and when the day has not come yet", () => {
  // 11/20 → 12/14 は 1 か月に届かない。前の年の 12/20 → 12/14 は 11 か月
  expect(obiText(book("a", Date.UTC(2026, 10, 20)), now)).toBe("最近開いた");
  expect(obiText(book("a", Date.UTC(2025, 11, 20)), now)).toBe("11 か月ぶり");
  expect(obiText(book("a", Date.UTC(2025, 9, 20)), now)).toBe("1 年ぶり");
});
