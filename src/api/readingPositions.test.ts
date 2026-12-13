import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BookProgress } from "../utils/favoriteBooks";
import {
  findReadingPosition,
  listReadingPositions,
  MAX_READING_POSITIONS,
  moveReadingPosition,
  removeReadingPositionsAt,
  saveReadingPosition,
  takeReadingPosition,
} from "./readingPositions";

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

const prog = (page: number, readAt = 1000 + page): BookProgress => ({
  position: { page, pageCount: 200, entry: null },
  finished: false,
  readAt,
});

const positionKeys = () => [...store.keys()].filter((k) => k.startsWith("readingPosition:"));

beforeEach(() => store.clear());

describe("reading positions of books that are not on the bookshelf", () => {
  it("returns the position saved for a path, and null for others or broken values", async () => {
    await saveReadingPosition("/b/a.zip", prog(5));
    expect(await findReadingPosition("/b/a.zip")).toEqual(prog(5));
    expect(await findReadingPosition("/b/other.zip")).toBeNull();
    store.set("readingPosition:/b/bad.zip", { page: "x" });
    expect(await findReadingPosition("/b/bad.zip")).toBeNull();
  });

  it(`keeps at most ${MAX_READING_POSITIONS} books, dropping the least recently read`, async () => {
    store.set("favorites", ["/m"]);
    for (let i = 0; i < MAX_READING_POSITIONS + 1; i++) {
      await saveReadingPosition(`/b/${i}.zip`, prog(1, 1000 + i));
    }
    expect(positionKeys()).toHaveLength(MAX_READING_POSITIONS);
    expect(await findReadingPosition("/b/0.zip")).toBeNull();
    expect(await findReadingPosition(`/b/${MAX_READING_POSITIONS}.zip`)).not.toBeNull();
    expect(store.get("favorites")).toEqual(["/m"]);
  });

  it("does not drop anything when a book already remembered is saved again", async () => {
    for (let i = 0; i < MAX_READING_POSITIONS; i++) {
      await saveReadingPosition(`/b/${i}.zip`, prog(1, 1000 + i));
    }
    await saveReadingPosition("/b/0.zip", prog(9, 1));
    expect(positionKeys()).toHaveLength(MAX_READING_POSITIONS);
    expect(await findReadingPosition("/b/0.zip")).toEqual(prog(9, 1));
  });

  it("moves the position with the file, replacing one at the destination", async () => {
    await saveReadingPosition("/b/a.zip", prog(5));
    await saveReadingPosition("/c/a.zip", prog(2));
    await moveReadingPosition("/b/a.zip", "/c/a.zip");
    expect(await findReadingPosition("/b/a.zip")).toBeNull();
    expect(await findReadingPosition("/c/a.zip")).toEqual(prog(5));
  });

  it("does nothing when moving a path with no position", async () => {
    await saveReadingPosition("/c/a.zip", prog(2));
    await moveReadingPosition("/b/a.zip", "/c/a.zip");
    expect(await findReadingPosition("/c/a.zip")).toEqual(prog(2));
  });

  it("removes the positions of the paths and of files inside them", async () => {
    await saveReadingPosition("/b/a.zip", prog(1));
    await saveReadingPosition("/b/sub/x.zip", prog(2));
    await saveReadingPosition("/bb/y.zip", prog(3));
    await removeReadingPositionsAt(["/b/a.zip", "/b/sub"]);
    expect(positionKeys()).toEqual(["readingPosition:/bb/y.zip"]);
  });

  it("takes a position out (for a book going onto the bookshelf)", async () => {
    await saveReadingPosition("/b/a.zip", prog(5));
    expect(await takeReadingPosition("/b/a.zip")).toEqual(prog(5));
    expect(await findReadingPosition("/b/a.zip")).toBeNull();
    expect(await takeReadingPosition("/b/a.zip")).toBeNull();
  });

  it("lists the remembered positions with their paths, skipping broken values", async () => {
    await saveReadingPosition("/b/a.zip", prog(5));
    store.set("readingPosition:/b/bad.zip", { page: "x" });
    store.set("lastOpened:/b/a.zip", 3);
    expect(await listReadingPositions()).toEqual([{ path: "/b/a.zip", progress: prog(5) }]);
  });
});
