import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BookProgress, FavoriteBook } from "../utils/favoriteBooks";
import { listFavoriteBooks } from "./favoriteBooks";
import { seedLastOpened } from "./seedLastOpened";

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

vi.mock("./favoriteBooks", () => ({ listFavoriteBooks: vi.fn() }));
const mockedList = vi.mocked(listFavoriteBooks);

const book = (path: string): FavoriteBook => ({ id: path, path, addedAt: 1, coverFailures: 0 });
const prog = (page: number, readAt: number): BookProgress => ({
  position: { page, pageCount: 20, entry: null },
  finished: false,
  readAt,
});

beforeEach(() => {
  store.clear();
  mockedList.mockReset();
});

describe("seeding last-opened records from existing reading progress", () => {
  it("seeds records from bookshelf progress and positions outside the bookshelf", async () => {
    mockedList.mockResolvedValue([
      { book: book("/s/a.zip"), progress: prog(1, 300) },
      { book: book("/s/unread.zip"), progress: null },
    ]);
    store.set("readingPosition:/o/b.zip", prog(2, 400));
    await seedLastOpened();
    expect(store.get("lastOpened:/s/a.zip")).toBe(300);
    expect(store.get("lastOpened:/o/b.zip")).toBe(400);
    expect(store.has("lastOpened:/s/unread.zip")).toBe(false);
    expect(store.get("lastOpenedSeeded")).toBe(true);
  });

  it("runs only once", async () => {
    mockedList.mockResolvedValue([]);
    await seedLastOpened();
    store.set("readingPosition:/o/later.zip", prog(1, 900));
    await seedLastOpened();
    expect(store.has("lastOpened:/o/later.zip")).toBe(false);
    expect(mockedList).toHaveBeenCalledTimes(1);
  });

  it("keeps the newer of the existing record and the seed", async () => {
    store.set("lastOpened:/o/b.zip", 9999);
    store.set("readingPosition:/o/b.zip", prog(2, 400));
    mockedList.mockResolvedValue([]);
    await seedLastOpened();
    expect(store.get("lastOpened:/o/b.zip")).toBe(9999);
  });

  it("does not mark as seeded when reading the bookshelf fails, so it retries next launch", async () => {
    mockedList.mockRejectedValue(new Error("broken"));
    await expect(seedLastOpened()).rejects.toThrow();
    expect(store.has("lastOpenedSeeded")).toBe(false);
  });
});
