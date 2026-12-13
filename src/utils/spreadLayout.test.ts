import { describe, expect, it } from "vitest";
import {
  buildPageGroups,
  computeFitPageCount,
  currentPageFromGroup,
  groupIndexForPage,
  isViewMode,
  isWidePage,
  pageRangeLabel,
} from "./spreadLayout";

describe("buildPageGroups (single)", () => {
  it("returns empty array for 0 pages", () => {
    expect(buildPageGroups(0, "single")).toEqual([]);
  });

  it("returns one group per page", () => {
    expect(buildPageGroups(3, "single")).toEqual([[0], [1], [2]]);
  });

  it("handles negative input", () => {
    expect(buildPageGroups(-1, "single")).toEqual([]);
  });
});

describe("buildPageGroups (spread)", () => {
  it("returns empty array for 0 pages", () => {
    expect(buildPageGroups(0, "spread")).toEqual([]);
  });

  it("shows cover alone for 1 page", () => {
    expect(buildPageGroups(1, "spread")).toEqual([[0]]);
  });

  it("shows cover alone then pairs (7 pages)", () => {
    expect(buildPageGroups(7, "spread")).toEqual([[0], [1, 2], [3, 4], [5, 6]]);
  });

  it("last page may be alone (6 pages)", () => {
    expect(buildPageGroups(6, "spread")).toEqual([[0], [1, 2], [3, 4], [5]]);
  });

  it("is the default mode", () => {
    expect(buildPageGroups(3)).toEqual([[0], [1, 2]]);
  });
});

describe("buildPageGroups (triple)", () => {
  it("groups three pages without cover-alone", () => {
    expect(buildPageGroups(7, "triple")).toEqual([[0, 1, 2], [3, 4, 5], [6]]);
  });

  it("handles fewer pages than group size", () => {
    expect(buildPageGroups(2, "triple")).toEqual([[0, 1]]);
  });
});

describe("buildPageGroups (fit)", () => {
  it("groups N pages without cover-alone", () => {
    expect(buildPageGroups(7, "fit", 4)).toEqual([
      [0, 1, 2, 3],
      [4, 5, 6],
    ]);
  });

  it("defaults to 2 pages per group when fitPageCount omitted", () => {
    expect(buildPageGroups(4, "fit")).toEqual([
      [0, 1],
      [2, 3],
    ]);
  });

  it("puts everything in one group when N exceeds total pages", () => {
    expect(buildPageGroups(3, "fit", 10)).toEqual([[0, 1, 2]]);
  });

  it("treats N below 1 as 1", () => {
    expect(buildPageGroups(3, "fit", 0)).toEqual([[0], [1], [2]]);
  });

  it("treats NaN fitPageCount as 1", () => {
    expect(buildPageGroups(3, "fit", Number.NaN)).toEqual([[0], [1], [2]]);
  });
});

describe("groupIndexForPage", () => {
  const groups = buildPageGroups(7, "spread"); // [[0], [1,2], [3,4], [5,6]]

  it("finds the cover page", () => {
    expect(groupIndexForPage(groups, 0)).toBe(0);
  });

  it("finds a page inside a pair", () => {
    expect(groupIndexForPage(groups, 4)).toBe(2);
  });

  it("returns -1 for non-existent page", () => {
    expect(groupIndexForPage(groups, 99)).toBe(-1);
  });
});

describe("currentPageFromGroup", () => {
  it("returns the first page in reading order", () => {
    expect(currentPageFromGroup([3, 4, 5])).toBe(3);
  });

  it("returns 0 for an empty group", () => {
    expect(currentPageFromGroup([])).toBe(0);
  });
});

describe("computeFitPageCount", () => {
  // pageAspect = 幅/高さ。A4 縦 = 1/√2
  it("returns 1 for a portrait window", () => {
    expect(computeFitPageCount(800, 1200, Math.SQRT1_2)).toBe(1);
  });

  it("returns 4 for an ultrawide window (21:9)", () => {
    // 2560 / (1080 * Math.SQRT1_2) = 3.35... → 3? 21:9 実寸で検証:
    // 3440 / (1440 * Math.SQRT1_2) = 3.379 → 3
    expect(computeFitPageCount(3440, 1440, Math.SQRT1_2)).toBe(3);
    // より横長なら 4
    expect(computeFitPageCount(4096, 1440, Math.SQRT1_2)).toBe(4);
  });

  it("returns at least 1 even when nothing fits", () => {
    expect(computeFitPageCount(100, 1200, Math.SQRT1_2)).toBe(1);
  });

  it("returns 1 for zero or negative sizes", () => {
    expect(computeFitPageCount(0, 1080, Math.SQRT1_2)).toBe(1);
    expect(computeFitPageCount(1920, 0, Math.SQRT1_2)).toBe(1);
    expect(computeFitPageCount(-100, 1080, Math.SQRT1_2)).toBe(1);
  });

  it("returns 1 for zero or negative aspect", () => {
    expect(computeFitPageCount(1920, 1080, 0)).toBe(1);
  });

  it("returns 1 for non-finite inputs", () => {
    expect(computeFitPageCount(Number.NaN, 1080, Math.SQRT1_2)).toBe(1);
    expect(computeFitPageCount(Number.POSITIVE_INFINITY, 1080, Math.SQRT1_2)).toBe(1);
    expect(computeFitPageCount(1920, 1080, Number.NaN)).toBe(1);
  });
});

describe("buildPageGroups (wide pages)", () => {
  const wide = new Set([2]);

  it("shows a wide page alone in spread mode and resumes pairing after it", () => {
    expect(buildPageGroups(6, "spread", 2, wide)).toEqual([[0], [1], [2], [3, 4], [5]]);
  });

  it("shows a wide page alone in triple mode", () => {
    expect(buildPageGroups(5, "triple", 2, new Set([1]))).toEqual([[0], [1], [2, 3, 4]]);
  });

  it("shows a wide page alone in fit mode", () => {
    expect(buildPageGroups(4, "fit", 3, new Set([0]))).toEqual([[0], [1, 2, 3]]);
  });

  it("does not change single mode", () => {
    expect(buildPageGroups(3, "single", 2, wide)).toEqual([[0], [1], [2]]);
  });

  it("keeps a wide cover alone without duplicating it", () => {
    expect(buildPageGroups(3, "spread", 2, new Set([0]))).toEqual([[0], [1, 2]]);
  });
});

describe("isWidePage", () => {
  it("treats landscape pages as wide", () => {
    expect(isWidePage(3000 / 1000)).toBe(true);
  });

  it("treats portrait and square pages as not wide", () => {
    expect(isWidePage(1240 / 1754)).toBe(false);
    expect(isWidePage(1)).toBe(false);
    expect(isWidePage(Number.NaN)).toBe(false);
  });
});

describe("buildPageGroups with wide pages in less common places", () => {
  it("shows a wide page right after the cover alone (spread)", () => {
    expect(buildPageGroups(5, "spread", 2, new Set([1]))).toEqual([[0], [1], [2, 3], [4]]);
  });

  it("shows a wide last page alone (spread)", () => {
    expect(buildPageGroups(3, "spread", 2, new Set([2]))).toEqual([[0], [1], [2]]);
  });

  it("shows consecutive wide pages one at a time (spread)", () => {
    expect(buildPageGroups(6, "spread", 2, new Set([2, 3]))).toEqual([[0], [1], [2], [3], [4, 5]]);
  });

  it("cuts a group short at a wide page in the middle (fit)", () => {
    expect(buildPageGroups(7, "fit", 3, new Set([4]))).toEqual([[0, 1, 2], [3], [4], [5, 6]]);
  });
});

describe("isWidePage near the boundary", () => {
  it("treats anything wider than tall as wide", () => {
    expect(isWidePage(1.01)).toBe(true);
    // A4 を横に 2 枚並べたスキャン
    expect(isWidePage(Math.SQRT2)).toBe(true);
  });
});

describe("computeFitPageCount rounding", () => {
  it("counts only pages that fit completely", () => {
    // 高さ 1000・縦横比 1 のページが 2.7 枚ぶんの幅 → 2 枚
    expect(computeFitPageCount(2700, 1000, 1)).toBe(2);
  });
});

describe("buildPageGroups with an unknown mode", () => {
  it("falls back to the spread layout instead of looping forever", () => {
    const unknown = "bogus" as unknown as Parameters<typeof buildPageGroups>[1];
    expect(buildPageGroups(4, unknown)).toEqual([[0], [1, 2], [3]]);
  });
});

describe("isViewMode", () => {
  it("accepts the four view modes", () => {
    for (const mode of ["single", "spread", "triple", "fit"]) expect(isViewMode(mode)).toBe(true);
  });

  it("rejects anything else", () => {
    for (const value of ["bogus", "SPREAD", "fit ", "", 3, null, undefined, ["spread"]]) {
      expect(isViewMode(value)).toBe(false);
    }
  });
});

describe("pageRangeLabel", () => {
  it("shows a single page as its number out of the page count", () => {
    expect(pageRangeLabel([0], 10)).toBe("1 / 10");
  });

  it("shows several pages as the first and last numbers, whatever order they come in", () => {
    expect(pageRangeLabel([1, 2], 10)).toBe("2–3 / 10");
    expect(pageRangeLabel([5, 3, 4], 10)).toBe("4–6 / 10");
  });

  it("shows nothing but the count for an empty group", () => {
    expect(pageRangeLabel([], 10)).toBe("0 / 10");
  });
});
