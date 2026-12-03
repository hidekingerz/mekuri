import { describe, expect, it } from "vitest";
import {
  type BookProgress,
  type BookView,
  bookTitle,
  type FavoriteBook,
  parseBookProgress,
  parseFavoriteBook,
  pickNestedEntry,
  progressAfterView,
  resumePageFor,
  shelfStatus,
  sortShelf,
} from "./favoriteBooks";

const NOW = 1_000;

function p(
  overrides: { page?: number; pageCount?: number; entry?: string | null } = {},
): BookProgress {
  return {
    position: {
      page: overrides.page ?? 0,
      pageCount: overrides.pageCount ?? 10,
      entry: overrides.entry ?? null,
    },
    finished: false,
    readAt: 1,
  };
}

function view(overrides: Partial<BookView> = {}): BookView {
  return {
    firstPage: 0,
    isLastSpread: false,
    pageCount: 196,
    entry: null,
    now: NOW,
    ...overrides,
  };
}

const finishedProgress: BookProgress = {
  position: { page: 195, pageCount: 196, entry: null },
  finished: true,
  readAt: 1,
};

describe("resumePageFor", () => {
  it("returns the saved page", () =>
    expect(resumePageFor(p({ page: 27, pageCount: 196 }), 196, null)).toBe(27));
  it("starts from the cover when finished", () =>
    expect(resumePageFor({ ...p({ page: 195, pageCount: 196 }), finished: true }, 196, null)).toBe(
      0,
    ));
  it("starts from the cover when the saved page is past the end", () =>
    expect(resumePageFor(p({ page: 200, pageCount: 210 }), 196, null)).toBe(0));
  it("starts from the cover when the saved page equals the page count", () =>
    expect(resumePageFor(p({ page: 196, pageCount: 196 }), 196, null)).toBe(0));
  it("resumes at the last page", () =>
    expect(resumePageFor(p({ page: 195, pageCount: 196 }), 196, null)).toBe(195));
  it("starts from the cover for another nested entry", () =>
    expect(resumePageFor(p({ page: 5, pageCount: 40, entry: "a.zip" }), 40, "b.zip")).toBe(0));
  it("starts from the cover without progress", () => expect(resumePageFor(null, 10, null)).toBe(0));
  it("starts from the cover when only the entry was forgotten", () =>
    expect(resumePageFor({ position: null, finished: false, readAt: 1 }, 10, null)).toBe(0));
});

describe("pickNestedEntry", () => {
  it("returns the remembered entry when it is still in the archive", () =>
    expect(pickNestedEntry(p({ entry: "v2.zip" }), ["v1.zip", "v2.zip"])).toBe("v2.zip"));
  it("returns null when the entry is gone", () =>
    expect(pickNestedEntry(p({ entry: "v9.zip" }), ["v1.zip"])).toBeNull());
  it("returns null without a remembered entry", () =>
    expect(pickNestedEntry(null, ["v1.zip"])).toBeNull());
  it("returns null for an ordinary book position", () =>
    expect(pickNestedEntry(p(), ["v1.zip"])).toBeNull());
});

describe("progressAfterView", () => {
  it("saves the first shown page", () =>
    expect(progressAfterView(null, view({ firstPage: 27 }))?.position?.page).toBe(27));
  it("saves pageCount and readAt from the view", () =>
    expect(progressAfterView(null, view({ firstPage: 3 }))).toEqual({
      position: { page: 3, pageCount: 196, entry: null },
      finished: false,
      readAt: NOW,
    }));
  it("marks finished on the last spread", () =>
    expect(progressAfterView(null, view({ firstPage: 194, isLastSpread: true }))?.finished).toBe(
      true,
    ));
  it("keeps a finished book finished while it stays on the cover", () =>
    expect(progressAfterView(finishedProgress, view({ firstPage: 0 }))).toBeNull());
  it("saves a finished book again when it is on the cover's last spread", () =>
    expect(
      progressAfterView(finishedProgress, view({ firstPage: 0, isLastSpread: true }))?.finished,
    ).toBe(true));
  it("clears finished once the page moves", () =>
    expect(progressAfterView(finishedProgress, view({ firstPage: 2 }))?.finished).toBe(false));
  it("forgets the nested entry and does not finish the outer file at the end of an inner archive", () => {
    const next = progressAfterView(
      null,
      view({ firstPage: 38, isLastSpread: true, entry: "v1.zip", pageCount: 40 }),
    );
    expect(next).toEqual({ position: null, finished: false, readAt: NOW });
  });
  it("remembers the nested entry while reading inside it", () =>
    expect(
      progressAfterView(null, view({ firstPage: 4, entry: "v1.zip", pageCount: 40 }))?.position,
    ).toEqual({ page: 4, pageCount: 40, entry: "v1.zip" }));
});

describe("shelfStatus", () => {
  it("is missing when the file is gone, even with progress", () =>
    expect(shelfStatus(p({ page: 3 }), false)).toEqual({ kind: "missing" }));
  it("shows 1-based page", () =>
    expect(shelfStatus(p({ page: 27, pageCount: 196 }), true)).toEqual({
      kind: "position",
      page: 28,
      pageCount: 196,
    }));
  it("is finished when finished", () =>
    expect(shelfStatus(finishedProgress, true)).toEqual({ kind: "finished" }));
  it("is none for a finished nested archive", () =>
    expect(shelfStatus({ position: null, finished: false, readAt: 1 }, true)).toEqual({
      kind: "none",
    }));
  it("is none without progress", () => expect(shelfStatus(null, true)).toEqual({ kind: "none" }));
});

describe("sortShelf", () => {
  const book = (id: string, addedAt: number): FavoriteBook => ({
    id,
    path: `/${id}.zip`,
    addedAt,
    coverFailures: 0,
  });
  it("orders by readAt, falling back to addedAt, newest first", () => {
    const items = [
      { book: book("a", 5), progress: { ...p(), readAt: 10 } },
      { book: book("b", 20), progress: null },
      { book: book("c", 5), progress: { ...p(), readAt: 30 } },
    ];
    const snapshot = [...items];
    expect(sortShelf(items).map((i) => i.book.id)).toEqual(["c", "b", "a"]);
    expect(items).toEqual(snapshot);
  });
});

describe("parseBookProgress", () => {
  it("drops values that are not the saved shape", () => {
    expect(
      parseBookProgress({
        position: { page: -1, pageCount: 3, entry: null },
        finished: false,
        readAt: 1,
      }),
    ).toBeNull();
    expect(parseBookProgress("x")).toBeNull();
    expect(
      parseBookProgress({
        position: { page: 3, pageCount: 3, entry: null },
        finished: false,
        readAt: 1,
      }),
    ).toBeNull();
    expect(parseBookProgress({ position: null, finished: "no", readAt: 1 })).toBeNull();
  });
  it("drops non-integer page and pageCount", () => {
    const parse = (page: unknown, pageCount: unknown) =>
      parseBookProgress({ position: { page, pageCount, entry: null }, finished: false, readAt: 1 });
    expect(parse(1.5, 10)).toBeNull();
    expect(parse(1, 10.5)).toBeNull();
    expect(parse("1", 10)).toBeNull();
    expect(parse(1, "10")).toBeNull();
    expect(parse(Number.NaN, 10)).toBeNull();
  });
  it("accepts page 0 and pageCount 1, and rejects pageCount 0", () => {
    const parse = (page: number, pageCount: number) =>
      parseBookProgress({ position: { page, pageCount, entry: null }, finished: false, readAt: 1 });
    expect(parse(0, 1)?.position).toEqual({ page: 0, pageCount: 1, entry: null });
    expect(parse(0, 10)?.position?.page).toBe(0);
    expect(parse(0, 0)).toBeNull();
  });
  it("accepts a valid progress and a null position", () => {
    const valid = {
      position: { page: 2, pageCount: 3, entry: "a.zip" },
      finished: false,
      readAt: 5,
    };
    expect(parseBookProgress(valid)).toEqual(valid);
    const nested = { position: null, finished: false, readAt: 5 };
    expect(parseBookProgress(nested)).toEqual(nested);
  });
});

describe("parseFavoriteBook", () => {
  it("parses the saved shape", () =>
    expect(parseFavoriteBook("x", { path: "/a.zip", addedAt: 3 })).toEqual({
      id: "x",
      path: "/a.zip",
      addedAt: 3,
      coverFailures: 0,
    }));
  it("reads the number of failed cover attempts", () =>
    expect(parseFavoriteBook("x", { path: "/a.zip", addedAt: 3, coverFailures: 2 })).toEqual({
      id: "x",
      path: "/a.zip",
      addedAt: 3,
      coverFailures: 2,
    }));
  it("drops other values", () => {
    expect(parseFavoriteBook("x", { path: 1, addedAt: 3 })).toBeNull();
    expect(parseFavoriteBook("x", null)).toBeNull();
  });
  it("keeps the registration and counts 0 failures when the stored count is invalid", () => {
    for (const coverFailures of [-1, 1.5, "2", null, Number.NaN]) {
      expect(parseFavoriteBook("x", { path: "/a.zip", addedAt: 3, coverFailures })).toEqual({
        id: "x",
        path: "/a.zip",
        addedAt: 3,
        coverFailures: 0,
      });
    }
  });
});

describe("bookTitle", () => {
  const b = (path: string): FavoriteBook => ({ id: "i", path, addedAt: 1, coverFailures: 0 });
  it("strips directory and the outer extension", () =>
    expect(bookTitle(b("/dir/海辺の工房 第3巻.CBZ"), null)).toBe("海辺の工房 第3巻"));
  it("appends the nested entry with its extension", () =>
    expect(bookTitle(b("/dir/星屑通信 合本.zip"), p({ entry: "inner/第2巻.zip" }))).toBe(
      "星屑通信 合本 › 第2巻.zip",
    ));
  it("strips only an extension at the end of the name", () =>
    expect(bookTitle(b("/dir/a.zip.txt"), null)).toBe("a.zip.txt"));
  it("handles windows separators", () => expect(bookTitle(b("C:\\books\\a.pdf"), null)).toBe("a"));
});
