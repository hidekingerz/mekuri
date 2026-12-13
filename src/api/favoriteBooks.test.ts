import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BookProgress } from "../utils/favoriteBooks";
import { createCover } from "./coverSource";
import { deleteCover } from "./covers";
import {
  addFavoriteBook,
  addFavoriteBooks,
  findFavoriteBook,
  listFavoriteBooks,
  regenerateMissingCovers,
  relocateFavoriteBook,
  removeFavoriteBook,
  removeFavoriteBooks,
  removeFavoriteBooksAt,
  restoreFavoriteBooks,
  saveBookProgress,
} from "./favoriteBooks";

const store = new Map<string, unknown>();
vi.mock("./store", () => ({
  getStore: async () => ({
    get: async (key: string) => store.get(key),
    set: async (key: string, value: unknown) => {
      store.set(key, value);
    },
    delete: async (key: string) => store.delete(key),
    entries: async () => [...store.entries()],
  }),
}));

const emit = vi.fn(async () => {});
vi.mock("@tauri-apps/api/event", () => ({
  emit: (...args: unknown[]) => emit(...(args as [])),
  listen: async () => () => {},
}));

vi.mock("./covers", () => ({ deleteCover: vi.fn(async () => {}) }));
vi.mock("./coverSource", () => ({ createCover: vi.fn(async () => {}) }));

const prog = (page: number): BookProgress => ({
  position: { page, pageCount: 20, entry: null },
  finished: false,
  readAt: 1000 + page,
});

beforeEach(() => {
  store.clear();
  emit.mockClear();
  vi.mocked(deleteCover).mockReset();
  vi.mocked(createCover).mockReset();
  vi.mocked(createCover).mockResolvedValue(undefined);
});

/** holdCovers で止めている表紙づくりの終わらせ方（呼ばれた順） */
let heldCovers: Array<() => void> = [];

// 表紙はモジュール内の列で 1 冊ずつ作る。前のテストの残りが次のテストへ漏れないように、
// 止めている表紙づくりをすべて終わらせ、列を空にしてから終える
afterEach(async () => {
  vi.mocked(createCover).mockResolvedValue(undefined);
  for (const finish of heldCovers) finish();
  heldCovers = [];
  await new Promise((r) => setTimeout(r, 0));
});

/** createCover を、呼ばれた順に手で終わらせられるようにする */
function holdCovers(): Array<() => void> {
  const finishes: Array<() => void> = [];
  heldCovers = finishes;
  vi.mocked(createCover).mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finishes.push(resolve);
      }),
  );
  return finishes;
}

describe("favorite books store", () => {
  it("adds a book once per path", async () => {
    const a = await addFavoriteBook("/b/x.zip");
    const b = await addFavoriteBook("/b/x.zip");
    expect(b.id).toBe(a.id);
    expect(await listFavoriteBooks()).toHaveLength(1);
  });

  it("keeps both books when two books save progress concurrently", async () => {
    const a = await addFavoriteBook("/b/a.zip");
    const b = await addFavoriteBook("/b/b.zip");
    await Promise.all([saveBookProgress(a.id, prog(3)), saveBookProgress(b.id, prog(7))]);
    const list = await listFavoriteBooks();
    expect(list.map((x) => x.progress?.position?.page).sort()).toEqual([3, 7]);
  });

  it("does not recreate progress for a removed book", async () => {
    const a = await addFavoriteBook("/b/a.zip");
    await removeFavoriteBook(a.id);
    await saveBookProgress(a.id, prog(3));
    expect(store.has(`bookProgress:${a.id}`)).toBe(false);
  });

  it("removes the book and its progress", async () => {
    const a = await addFavoriteBook("/b/a.zip");
    await saveBookProgress(a.id, prog(3));
    await removeFavoriteBook(a.id);
    expect(store.size).toBe(0);
  });

  it("relocates and keeps progress", async () => {
    const a = await addFavoriteBook("/b/a.zip");
    await saveBookProgress(a.id, prog(5));
    await relocateFavoriteBook("/b/a.zip", "/c/a.zip");
    expect((await findFavoriteBook("/c/a.zip"))?.progress?.position?.page).toBe(5);
    expect((await findFavoriteBook("/c/a.zip"))?.book.addedAt).toBe(a.addedAt);
    expect(await findFavoriteBook("/b/a.zip")).toBeNull();
  });

  it("keeps the other books and their progress when relocating one", async () => {
    const a = await addFavoriteBook("/b/a.zip");
    const b = await addFavoriteBook("/b/b.zip");
    const c = await addFavoriteBook("/d/c.zip");
    await saveBookProgress(b.id, prog(3));
    await saveBookProgress(c.id, prog(7));
    await relocateFavoriteBook("/b/a.zip", "/c/a.zip");
    const books = await listFavoriteBooks();
    expect(books.map((x) => x.book.path).sort()).toEqual(["/b/b.zip", "/c/a.zip", "/d/c.zip"]);
    expect((await findFavoriteBook("/b/b.zip"))?.progress?.position?.page).toBe(3);
    expect((await findFavoriteBook("/d/c.zip"))?.progress?.position?.page).toBe(7);
    expect((await findFavoriteBook("/c/a.zip"))?.book.id).toBe(a.id);
    expect(deleteCover).not.toHaveBeenCalled();
  });

  it("replaces a stale registration at the destination when relocating", async () => {
    const a = await addFavoriteBook("/b/a.zip");
    await saveBookProgress(a.id, prog(5));
    const stale = await addFavoriteBook("/c/a.zip");
    await relocateFavoriteBook("/b/a.zip", "/c/a.zip");
    const books = await listFavoriteBooks();
    expect(books).toHaveLength(1);
    expect(books[0].book.id).toBe(a.id);
    expect(books[0].book.path).toBe("/c/a.zip");
    expect(books[0].progress?.position?.page).toBe(5);
    expect(deleteCover).toHaveBeenCalledWith(stale.id);
  });

  it("does nothing when relocating an unregistered path", async () => {
    await relocateFavoriteBook("/b/a.zip", "/c/a.zip");
    expect(store.size).toBe(0);
    expect(emit).not.toHaveBeenCalled();
  });

  it("removes books inside a trashed folder and counts them", async () => {
    await addFavoriteBook("/b/s/a.zip");
    await addFavoriteBook("/b/s/t/c.pdf");
    await addFavoriteBook("/b/other.zip");
    await addFavoriteBook("/b/sx.zip");
    expect(await removeFavoriteBooksAt(["/b/s"])).toBe(2);
    const paths = (await listFavoriteBooks()).map((x) => x.book.path).sort();
    expect(paths).toEqual(["/b/other.zip", "/b/sx.zip"]);
  });

  it("deletes the cover when a book is removed", async () => {
    const a = await addFavoriteBook("/b/a.zip");
    await removeFavoriteBook(a.id);
    expect(deleteCover).toHaveBeenCalledWith(a.id);
  });

  it("still removes the book when deleting the cover fails", async () => {
    const a = await addFavoriteBook("/b/a.zip");
    vi.mocked(deleteCover).mockRejectedValueOnce(new Error("boom"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await removeFavoriteBook(a.id);
    expect(await findFavoriteBook("/b/a.zip")).toBeNull();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it("deletes the covers of books removed by path", async () => {
    const a = await addFavoriteBook("/b/s/a.zip");
    const b = await addFavoriteBook("/b/s/c.zip");
    const other = await addFavoriteBook("/b/other.zip");
    await removeFavoriteBooksAt(["/b/s"]);
    expect(deleteCover).toHaveBeenCalledWith(a.id);
    expect(deleteCover).toHaveBeenCalledWith(b.id);
    expect(deleteCover).not.toHaveBeenCalledWith(other.id);
  });

  it("still removes books by path when deleting a cover fails", async () => {
    await addFavoriteBook("/b/s/a.zip");
    vi.mocked(deleteCover).mockRejectedValueOnce(new Error("boom"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await removeFavoriteBooksAt(["/b/s"])).toBe(1);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it("creates a cover only when a new book is registered", async () => {
    const a = await addFavoriteBook("/b/a.zip");
    await addFavoriteBook("/b/a.zip");
    expect(createCover).toHaveBeenCalledTimes(1);
    expect(createCover).toHaveBeenCalledWith(a.id, "/b/a.zip");
  });

  it("keeps the registration when creating the cover fails", async () => {
    vi.mocked(createCover).mockRejectedValueOnce(new Error("boom"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const a = await addFavoriteBook("/b/a.zip");
    await vi.waitFor(() => expect(err).toHaveBeenCalled());
    expect(await findFavoriteBook("/b/a.zip")).not.toBeNull();
    expect(a.path).toBe("/b/a.zip");
    err.mockRestore();
  });

  it("registers a book once when two adds of the same path run at the same time", async () => {
    const [a, b] = await Promise.all([addFavoriteBook("/b/x.zip"), addFavoriteBook("/b/x.zip")]);
    expect(b.id).toBe(a.id);
    expect([...store.keys()].filter((k) => k.startsWith("favoriteBook:"))).toHaveLength(1);
    expect(createCover).toHaveBeenCalledTimes(1);
  });

  it("treats the oldest of duplicate registrations of a path as the registration", async () => {
    store.set("favoriteBook:new", { path: "/b/x.zip", addedAt: 20 });
    store.set("favoriteBook:old", { path: "/b/x.zip", addedAt: 10 });
    store.set("favoriteBook:other", { path: "/b/y.zip", addedAt: 30 });
    const list = await listFavoriteBooks();
    expect(list.map((x) => x.book.id).sort()).toEqual(["old", "other"]);
    expect((await findFavoriteBook("/b/x.zip"))?.book.id).toBe("old");
    expect(store.has("favoriteBook:new")).toBe(true);
  });

  it("removes duplicate registrations of the same path together", async () => {
    store.set("favoriteBook:old", { path: "/b/x.zip", addedAt: 10 });
    store.set("favoriteBook:new", { path: "/b/x.zip", addedAt: 20 });
    await removeFavoriteBook("old");
    expect(await listFavoriteBooks()).toEqual([]);
    expect(store.size).toBe(0);
  });

  it("relocates the oldest registration and drops its duplicates", async () => {
    store.set("favoriteBook:old", { path: "/b/x.zip", addedAt: 10 });
    store.set("favoriteBook:new", { path: "/b/x.zip", addedAt: 20 });
    await relocateFavoriteBook("/b/x.zip", "/c/x.zip");
    const list = await listFavoriteBooks();
    expect(list.map((x) => [x.book.id, x.book.path])).toEqual([["old", "/c/x.zip"]]);
    expect(store.has("favoriteBook:new")).toBe(false);
  });

  it("counts duplicate registrations removed by path as one book", async () => {
    store.set("favoriteBook:old", { path: "/b/s/x.zip", addedAt: 10 });
    store.set("favoriteBook:new", { path: "/b/s/x.zip", addedAt: 20 });
    expect(await removeFavoriteBooksAt(["/b/s"])).toBe(1);
    expect(store.size).toBe(0);
  });

  it("notifies on add, remove and relocate but not on saving progress", async () => {
    holdCovers();
    const a = await addFavoriteBook("/b/a.zip");
    expect(emit).toHaveBeenCalledTimes(1);
    await saveBookProgress(a.id, prog(1));
    expect(emit).toHaveBeenCalledTimes(1);
    await relocateFavoriteBook("/b/a.zip", "/b/z.zip");
    expect(emit).toHaveBeenCalledTimes(2);
    await removeFavoriteBook(a.id);
    expect(emit).toHaveBeenCalledTimes(3);
  });
});

describe("removing several books at once", () => {
  it("removes every book with its progress and cover, notifying once", async () => {
    holdCovers();
    const a = await addFavoriteBook("/b/a.zip");
    const b = await addFavoriteBook("/b/b.zip");
    const c = await addFavoriteBook("/b/c.zip");
    await saveBookProgress(a.id, prog(3));
    await saveBookProgress(b.id, prog(4));
    emit.mockClear();
    await removeFavoriteBooks([a.id, b.id]);
    expect(emit).toHaveBeenCalledTimes(1);
    expect((await listFavoriteBooks()).map((x) => x.book.id)).toEqual([c.id]);
    for (const id of [a.id, b.id]) {
      expect(store.has(`favoriteBook:${id}`)).toBe(false);
      expect(store.has(`bookProgress:${id}`)).toBe(false);
    }
    expect(
      vi
        .mocked(deleteCover)
        .mock.calls.map(([id]) => id)
        .sort(),
    ).toEqual([a.id, b.id].sort());
  });

  it("removes duplicate registrations of each path together", async () => {
    store.set("favoriteBook:old", { path: "/b/x.zip", addedAt: 10 });
    store.set("favoriteBook:new", { path: "/b/x.zip", addedAt: 20 });
    store.set("favoriteBook:y", { path: "/b/y.zip", addedAt: 30 });
    await removeFavoriteBooks(["old", "y"]);
    expect(store.size).toBe(0);
  });

  it("does not notify when no id is given", async () => {
    await removeFavoriteBooks([]);
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("registering several books at once", () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it("registers all new paths with one notification, skipping registered and repeated paths", async () => {
    const finishes = holdCovers();
    const existing = await addFavoriteBook("/b/a.zip");
    await vi.waitFor(() => expect(finishes).toHaveLength(1));
    finishes[0]();
    await flush();
    emit.mockClear();

    const books = await addFavoriteBooks(["/b/a.zip", "/b/b.zip", "/b/c.zip", "/b/b.zip"]);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(books.map((b) => b.path)).toEqual(["/b/a.zip", "/b/b.zip", "/b/c.zip"]);
    expect(books[0].id).toBe(existing.id);
    const paths = (await listFavoriteBooks()).map((x) => x.book.path).sort();
    expect(paths).toEqual(["/b/a.zip", "/b/b.zip", "/b/c.zip"]);
    expect([...store.keys()].filter((k) => k.startsWith("favoriteBook:"))).toHaveLength(3);
  });

  it("registers without enqueuing any cover when createCover is false", async () => {
    const books = await addFavoriteBooks(["/b/a.zip", "/b/b.zip"], { createCover: false });
    const single = await addFavoriteBook("/b/c.zip", { createCover: false });
    await flush();
    expect(books).toHaveLength(2);
    expect(single.path).toBe("/b/c.zip");
    expect(createCover).not.toHaveBeenCalled();
    expect(await listFavoriteBooks()).toHaveLength(3);
  });

  it("does not notify when every path is already registered", async () => {
    await addFavoriteBooks(["/b/a.zip"]);
    await flush();
    emit.mockClear();
    await addFavoriteBooks(["/b/a.zip", "/b/a.zip"]);
    expect(emit).not.toHaveBeenCalled();
  });

  it("creates covers one at a time, notifying after each", async () => {
    const finishes = holdCovers();
    const [a, b] = await addFavoriteBooks(["/b/a.zip", "/b/b.zip"]);
    await vi.waitFor(() => expect(createCover).toHaveBeenCalledTimes(1));
    await flush();
    expect(createCover).toHaveBeenCalledTimes(1);
    expect(createCover).toHaveBeenCalledWith(a.id, "/b/a.zip");
    expect(emit).toHaveBeenCalledTimes(1);

    finishes[0]();
    await vi.waitFor(() => expect(createCover).toHaveBeenCalledTimes(2));
    expect(createCover).toHaveBeenLastCalledWith(b.id, "/b/b.zip");
    expect(emit).toHaveBeenCalledTimes(2);

    finishes[1]();
    await flush();
    expect(emit).toHaveBeenCalledTimes(3);
  });

  it("does not create a cover for a book removed while waiting its turn", async () => {
    const finishes = holdCovers();
    const [a, b, c] = await addFavoriteBooks(["/b/a.zip", "/b/b.zip", "/b/c.zip"]);
    await vi.waitFor(() => expect(createCover).toHaveBeenCalledTimes(1));
    await removeFavoriteBook(b.id);
    finishes[0]();
    await vi.waitFor(() => expect(createCover).toHaveBeenCalledTimes(2));
    finishes[1]();
    await flush();
    expect(vi.mocked(createCover).mock.calls.map(([id]) => id)).toEqual([a.id, c.id]);
  });
});

describe("cover creation notifications", () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it("emits again after the cover is created", async () => {
    await addFavoriteBook("/b/a.zip");
    expect(emit).toHaveBeenCalledTimes(1);
    await flush();
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it("does not emit again when cover creation fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(createCover).mockRejectedValue(new Error("boom"));
    await addFavoriteBook("/b/a.zip");
    await flush();
    expect(emit).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it("does not emit again and deletes the cover when the book was removed meanwhile", async () => {
    let finish: () => void = () => {};
    vi.mocked(createCover).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const a = await addFavoriteBook("/b/a.zip");
    await vi.waitFor(() => expect(createCover).toHaveBeenCalled());
    await removeFavoriteBook(a.id);
    emit.mockClear();
    vi.mocked(deleteCover).mockClear();
    finish();
    await flush();
    expect(emit).not.toHaveBeenCalled();
    expect(deleteCover).toHaveBeenCalledWith(a.id);
  });
});

describe("regenerating missing covers", () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const stored = (id: string) => store.get(`favoriteBook:${id}`) as Record<string, unknown>;
  const booksOf = async () => (await listFavoriteBooks()).map((x) => x.book);

  /** 表紙づくりを失敗させて登録し、失敗の数が書かれるまで待つ */
  async function addWithFailedCover(path: string) {
    vi.mocked(createCover).mockRejectedValueOnce(new Error("boom"));
    const book = await addFavoriteBook(path);
    await vi.waitFor(() => expect(stored(book.id).coverFailures).toBe(1));
    return book;
  }

  // 失敗させる表紙づくりのエラーの記録は黙らせる
  let quiet: { mockRestore: () => void };
  beforeEach(() => {
    quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => quiet.mockRestore());

  it("counts a failed cover attempt in the registration, keeping its other fields", async () => {
    const a = await addWithFailedCover("/b/a.zip");
    expect(stored(a.id)).toEqual({ path: "/b/a.zip", addedAt: a.addedAt, coverFailures: 1 });
    expect((await findFavoriteBook("/b/a.zip"))?.book.coverFailures).toBe(1);
  });

  it("creates covers for books without one and notifies after each", async () => {
    store.set("favoriteBook:regen-1", { path: "/b/r1.zip", addedAt: 1 });
    store.set("favoriteBook:regen-2", { path: "/b/r2.zip", addedAt: 2, coverFailures: 2 });
    regenerateMissingCovers(await booksOf());
    await vi.waitFor(() => expect(emit).toHaveBeenCalledTimes(2));
    expect(vi.mocked(createCover).mock.calls).toEqual([
      ["regen-1", "/b/r1.zip"],
      ["regen-2", "/b/r2.zip"],
    ]);
  });

  it("does not try a book whose cover failed three times", async () => {
    store.set("favoriteBook:capped-1", { path: "/b/c.zip", addedAt: 1, coverFailures: 3 });
    regenerateMissingCovers(await booksOf());
    await flush();
    expect(createCover).not.toHaveBeenCalled();
  });

  it("stops at three failures across launches", async () => {
    vi.mocked(createCover).mockRejectedValue(new Error("boom"));
    store.set("favoriteBook:capped-2", { path: "/b/c.zip", addedAt: 1, coverFailures: 2 });
    regenerateMissingCovers(await booksOf());
    await vi.waitFor(() => expect(stored("capped-2").coverFailures).toBe(3));
    expect(createCover).toHaveBeenCalledTimes(1);
  });

  it("does not try again in the same run after a failure", async () => {
    const a = await addWithFailedCover("/b/a.zip");
    regenerateMissingCovers(await booksOf());
    regenerateMissingCovers(await booksOf());
    await flush();
    expect(createCover).toHaveBeenCalledTimes(1);
    expect(stored(a.id).coverFailures).toBe(1);
  });

  it("does not queue a book that is already queued or being created", async () => {
    const finishes = holdCovers();
    const [a, b] = await addFavoriteBooks(["/b/a.zip", "/b/b.zip"]);
    await vi.waitFor(() => expect(createCover).toHaveBeenCalledTimes(1));
    regenerateMissingCovers(await booksOf());
    finishes[0]();
    await vi.waitFor(() => expect(createCover).toHaveBeenCalledTimes(2));
    finishes[1]();
    await flush();
    expect(vi.mocked(createCover).mock.calls.map(([id]) => id)).toEqual([a.id, b.id]);
  });

  it("resets the failure count when the book is relocated, and tries it again", async () => {
    const a = await addWithFailedCover("/b/a.zip");
    store.set(`favoriteBook:${a.id}`, { ...stored(a.id), coverFailures: 3 });
    await relocateFavoriteBook("/b/a.zip", "/c/a.zip");
    expect((await findFavoriteBook("/c/a.zip"))?.book.coverFailures).toBe(0);
    regenerateMissingCovers(await booksOf());
    await vi.waitFor(() => expect(createCover).toHaveBeenCalledTimes(2));
    expect(createCover).toHaveBeenLastCalledWith(a.id, "/c/a.zip");
  });

  it("forgets the in-session failure mark when a book is relocated, even back to the failed path", async () => {
    const a = await addWithFailedCover("/b/a.zip");
    await relocateFavoriteBook("/b/a.zip", "/c/a.zip");
    await relocateFavoriteBook("/c/a.zip", "/b/a.zip");
    regenerateMissingCovers(await booksOf());
    await vi.waitFor(() => expect(createCover).toHaveBeenCalledTimes(2));
    expect(createCover).toHaveBeenLastCalledWith(a.id, "/b/a.zip");
  });

  it("does not bring back a book removed while its cover was being created", async () => {
    let fail: (e: Error) => void = () => {};
    vi.mocked(createCover).mockImplementationOnce(
      () =>
        new Promise<void>((_, reject) => {
          fail = reject;
        }),
    );
    const a = await addFavoriteBook("/b/a.zip");
    await vi.waitFor(() => expect(createCover).toHaveBeenCalled());
    await removeFavoriteBook(a.id);
    fail(new Error("boom"));
    await flush();
    await flush();
    expect(store.has(`favoriteBook:${a.id}`)).toBe(false);
  });

  it("does not count a failure against a book relocated while its cover was being created", async () => {
    let fail: (e: Error) => void = () => {};
    vi.mocked(createCover).mockImplementationOnce(
      () =>
        new Promise<void>((_, reject) => {
          fail = reject;
        }),
    );
    const a = await addFavoriteBook("/b/a.zip");
    await vi.waitFor(() => expect(createCover).toHaveBeenCalled());
    await relocateFavoriteBook("/b/a.zip", "/c/a.zip");
    fail(new Error("boom"));
    await flush();
    await flush();
    expect(stored(a.id)).toEqual({ path: "/c/a.zip", addedAt: a.addedAt });
    regenerateMissingCovers(await booksOf());
    await vi.waitFor(() => expect(createCover).toHaveBeenCalledTimes(2));
    expect(createCover).toHaveBeenLastCalledWith(a.id, "/c/a.zip");
  });
});

describe("undoing a removal", () => {
  it("brings back the removed books with the same id, registration and progress", async () => {
    const a = await addFavoriteBook("/b/a.zip");
    const b = await addFavoriteBook("/b/b.zip");
    await saveBookProgress(a.id, prog(7));
    const before = new Map(store);
    const removed = await removeFavoriteBooks([a.id, b.id]);
    expect(store.size).toBe(0);

    emit.mockClear();
    await restoreFavoriteBooks(removed);
    expect(new Map(store)).toEqual(before);
    expect((await findFavoriteBook("/b/a.zip"))?.progress?.position?.page).toBe(7);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it("returns the removed books from removeFavoriteBook too", async () => {
    const a = await addFavoriteBook("/b/a.zip");
    const removed = await removeFavoriteBook(a.id);
    await restoreFavoriteBooks(removed);
    expect((await findFavoriteBook("/b/a.zip"))?.book.id).toBe(a.id);
  });

  it("does not bring back a book whose path was registered again meanwhile", async () => {
    const a = await addFavoriteBook("/b/a.zip");
    await saveBookProgress(a.id, prog(7));
    const removed = await removeFavoriteBook(a.id);
    const again = await addFavoriteBook("/b/a.zip");
    await restoreFavoriteBooks(removed);
    const listed = await listFavoriteBooks();
    expect(listed.map((item) => item.book.id)).toEqual([again.id]);
  });

  it("does not notify when there is nothing to bring back", async () => {
    emit.mockClear();
    await restoreFavoriteBooks(await removeFavoriteBooks([]));
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("reading positions of books that are not on the bookshelf", () => {
  const remembered = (path: string) => store.get(`readingPosition:${path}`);

  it("takes over the remembered position when the book goes onto the bookshelf", async () => {
    store.set("readingPosition:/b/a.zip", prog(12));
    const a = await addFavoriteBook("/b/a.zip");
    expect((await findFavoriteBook("/b/a.zip"))?.progress).toEqual(prog(12));
    expect(store.get(`bookProgress:${a.id}`)).toEqual(prog(12));
    expect(remembered("/b/a.zip")).toBeUndefined();
  });

  it("moves the remembered position with a file that is not on the bookshelf", async () => {
    store.set("readingPosition:/b/a.zip", prog(12));
    await relocateFavoriteBook("/b/a.zip", "/c/a.zip");
    expect(remembered("/b/a.zip")).toBeUndefined();
    expect(remembered("/c/a.zip")).toEqual(prog(12));
  });

  it("forgets the remembered positions of trashed files and folders", async () => {
    store.set("readingPosition:/b/a.zip", prog(1));
    store.set("readingPosition:/c/sub/x.zip", prog(2));
    store.set("readingPosition:/d/y.zip", prog(3));
    await removeFavoriteBooksAt(["/b/a.zip", "/c"]);
    expect(remembered("/b/a.zip")).toBeUndefined();
    expect(remembered("/c/sub/x.zip")).toBeUndefined();
    expect(remembered("/d/y.zip")).toEqual(prog(3));
  });

  it("drops a position remembered meanwhile when a removed book is brought back", async () => {
    const a = await addFavoriteBook("/b/a.zip");
    await saveBookProgress(a.id, prog(7));
    const removed = await removeFavoriteBook(a.id);
    store.set("readingPosition:/b/a.zip", prog(9));
    await restoreFavoriteBooks(removed);
    expect((await findFavoriteBook("/b/a.zip"))?.progress).toEqual(prog(7));
    expect(remembered("/b/a.zip")).toBeUndefined();
  });
});

describe("last-opened records", () => {
  it("moves the last-opened record with the file, whether or not it is on the bookshelf", async () => {
    store.set("lastOpened:/m/a.zip", 10);
    await relocateFavoriteBook("/m/a.zip", "/n/a.zip");
    expect(store.has("lastOpened:/m/a.zip")).toBe(false);
    expect(store.get("lastOpened:/n/a.zip")).toBe(10);

    await addFavoriteBook("/n/b.zip");
    store.set("lastOpened:/n/b.zip", 20);
    await relocateFavoriteBook("/n/b.zip", "/o/b.zip");
    expect(store.has("lastOpened:/n/b.zip")).toBe(false);
    expect(store.get("lastOpened:/o/b.zip")).toBe(20);
  });

  it("forgets last-opened records at and inside trashed paths", async () => {
    store.set("lastOpened:/m/dir/a.zip", 1);
    store.set("lastOpened:/m/b.zip", 2);
    await removeFavoriteBooksAt(["/m/dir"]);
    expect(store.has("lastOpened:/m/dir/a.zip")).toBe(false);
    expect(store.get("lastOpened:/m/b.zip")).toBe(2);
  });
});
