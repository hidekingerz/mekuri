// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readCover } from "../api/covers";
import { existingFiles } from "../api/directory";
import {
  listFavoriteBooks,
  onFavoriteBooksChanged,
  regenerateMissingCovers,
} from "../api/favoriteBooks";
import { onFileChanged } from "../api/fileEvents";
import { onWindowFocused } from "../api/windowFocus";
import { useFavoriteBooks } from "./useFavoriteBooks";

vi.mock("../api/favoriteBooks", () => ({
  listFavoriteBooks: vi.fn(),
  onFavoriteBooksChanged: vi.fn(),
  regenerateMissingCovers: vi.fn(),
}));
vi.mock("../api/covers", () => ({ readCover: vi.fn() }));
vi.mock("../api/directory", () => ({ existingFiles: vi.fn() }));
vi.mock("../api/fileEvents", () => ({ onFileChanged: vi.fn() }));
vi.mock("../api/windowFocus", () => ({ onWindowFocused: vi.fn() }));

const book = (id: string, path: string, addedAt: number) => ({
  book: { id, path, addedAt, coverFailures: 0 },
  progress: null,
});

let notifyBooks: () => void = () => {};
let notifyFiles: () => void = () => {};
let notifyFocused: () => void = () => {};

beforeEach(() => {
  vi.mocked(onFavoriteBooksChanged).mockImplementation(async (listener) => {
    notifyBooks = listener;
    return () => {};
  });
  vi.mocked(onFileChanged).mockImplementation(async (listener) => {
    notifyFiles = listener;
    return () => {};
  });
  vi.mocked(onWindowFocused).mockImplementation(async (listener) => {
    notifyFocused = listener;
    return () => {};
  });
  vi.mocked(readCover).mockImplementation(async (id) => `data:cover-${id}`);
  vi.mocked(existingFiles).mockImplementation(async (paths) => paths);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("useFavoriteBooks", () => {
  it("loads books with whether the file exists and its cover, newest first", async () => {
    vi.mocked(listFavoriteBooks).mockResolvedValue([
      book("b1", "/m/a.zip", 1),
      book("b2", "/m/b.zip", 2),
    ]);
    const { result } = renderHook(() => useFavoriteBooks(0));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.items.map((i) => i.book.id)).toEqual(["b2", "b1"]);
    expect(result.current.items[0]).toMatchObject({ exists: true, cover: "data:cover-b2" });
    expect([...result.current.paths].sort()).toEqual(["/m/a.zip", "/m/b.zip"]);
  });

  it("keeps a missing book with exists=false", async () => {
    vi.mocked(listFavoriteBooks).mockResolvedValue([book("b1", "/m/a.zip", 1)]);
    vi.mocked(existingFiles).mockResolvedValue([]);
    const { result } = renderHook(() => useFavoriteBooks(0));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.items).toHaveLength(1);
    expect(result.current.items[0].exists).toBe(false);
    expect(result.current.paths.has("/m/a.zip")).toBe(true);
  });

  it("asks to create the covers that are missing, only for books whose file exists", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(listFavoriteBooks).mockResolvedValue([
      book("has", "/m/has.zip", 1),
      book("none", "/m/none.zip", 2),
      book("gone", "/m/gone.zip", 3),
      book("broken", "/m/broken.zip", 4),
    ]);
    vi.mocked(existingFiles).mockImplementation(async (paths) =>
      paths.filter((p) => p !== "/m/gone.zip"),
    );
    vi.mocked(readCover).mockImplementation(async (id) => {
      if (id === "broken") throw new Error("boom");
      return id === "has" ? "data:cover-has" : null;
    });
    const { result } = renderHook(() => useFavoriteBooks(0));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(regenerateMissingCovers).toHaveBeenCalledTimes(1);
    expect(vi.mocked(regenerateMissingCovers).mock.calls[0][0].map((b) => b.id)).toEqual(["none"]);
  });

  it("falls back to no cover when reading it fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(listFavoriteBooks).mockResolvedValue([book("b1", "/m/a.zip", 1)]);
    vi.mocked(readCover).mockRejectedValue(new Error("boom"));
    const { result } = renderHook(() => useFavoriteBooks(0));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.items[0].cover).toBeNull();
  });

  it("finishes loading with no books when listing fails, so the main window is not left blank", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(listFavoriteBooks).mockRejectedValue(new Error("boom"));
    const { result } = renderHook(() => useFavoriteBooks(0));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.items).toEqual([]);
  });

  it("reloads on the change events and when reloadTrigger changes", async () => {
    vi.mocked(listFavoriteBooks).mockResolvedValue([book("b1", "/m/a.zip", 1)]);
    const { result, rerender } = renderHook(({ n }) => useFavoriteBooks(n), {
      initialProps: { n: 0 },
    });
    await waitFor(() => expect(result.current.items).toHaveLength(1));

    vi.mocked(listFavoriteBooks).mockResolvedValue([
      book("b1", "/m/a.zip", 1),
      book("b2", "/m/b.zip", 2),
    ]);
    await act(async () => notifyBooks());
    await waitFor(() => expect(result.current.items).toHaveLength(2));

    vi.mocked(listFavoriteBooks).mockResolvedValue([]);
    await act(async () => notifyFiles());
    await waitFor(() => expect(result.current.items).toHaveLength(0));

    vi.mocked(listFavoriteBooks).mockResolvedValue([book("b3", "/m/c.zip", 3)]);
    rerender({ n: 1 });
    await waitFor(() => expect(result.current.items.map((i) => i.book.id)).toEqual(["b3"]));
  });

  it("reloads once for change events that arrive close together", async () => {
    vi.mocked(listFavoriteBooks).mockResolvedValue([book("b1", "/m/a.zip", 1)]);
    const { result } = renderHook(() => useFavoriteBooks(0));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(listFavoriteBooks).toHaveBeenCalledTimes(1);

    vi.useFakeTimers();
    try {
      vi.mocked(listFavoriteBooks).mockResolvedValue([
        book("b1", "/m/a.zip", 1),
        book("b2", "/m/b.zip", 2),
      ]);
      await act(async () => {
        notifyBooks();
        notifyBooks();
        notifyFiles();
        notifyFocused();
        notifyBooks();
      });
      expect(listFavoriteBooks).toHaveBeenCalledTimes(1);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(listFavoriteBooks).toHaveBeenCalledTimes(2);
      expect(result.current.items).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps reloading while change events keep arriving", async () => {
    vi.mocked(listFavoriteBooks).mockResolvedValue([book("b1", "/m/a.zip", 1)]);
    const { result } = renderHook(() => useFavoriteBooks(0));
    await waitFor(() => expect(result.current.loaded).toBe(true));

    vi.useFakeTimers();
    try {
      // 1 秒のあいだ、100ms ごとにきっかけが届き続ける
      const notifiers = [notifyBooks, notifyFiles, notifyFocused];
      for (let i = 0; i < 10; i++) {
        await act(async () => {
          notifiers[i % 3]();
          await vi.advanceTimersByTimeAsync(100);
        });
      }
      // 待つたびに延ばし直すと、続いているあいだは 1 回も読み直さない
      expect(vi.mocked(listFavoriteBooks).mock.calls.length - 1).toBeGreaterThanOrEqual(4);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reloads the progress when the window gains focus", async () => {
    vi.mocked(listFavoriteBooks).mockResolvedValue([book("b1", "/m/a.zip", 1)]);
    const { result } = renderHook(() => useFavoriteBooks(0));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.items[0].progress).toBeNull();

    const progress = {
      position: { page: 9, pageCount: 20, entry: null },
      finished: false,
      readAt: 5,
    };
    vi.mocked(listFavoriteBooks).mockResolvedValue([
      { book: { id: "b1", path: "/m/a.zip", addedAt: 1, coverFailures: 0 }, progress },
    ]);
    await act(async () => notifyFocused());
    await waitFor(() => expect(result.current.items[0].progress).toEqual(progress));
  });

  it("does not read a cover again for a book whose cover is already loaded", async () => {
    vi.mocked(listFavoriteBooks).mockResolvedValue([book("b1", "/m/a.zip", 1)]);
    const { result } = renderHook(() => useFavoriteBooks(0));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(readCover).toHaveBeenCalledTimes(1);

    vi.mocked(listFavoriteBooks).mockResolvedValue([
      book("b1", "/m/a.zip", 1),
      book("b2", "/m/b.zip", 2),
    ]);
    await act(async () => notifyFocused());
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(readCover).toHaveBeenCalledTimes(2);
    expect(readCover).toHaveBeenLastCalledWith("b2");
    expect(result.current.items.find((i) => i.book.id === "b1")?.cover).toBe("data:cover-b1");
  });

  it("reads a cover again when it was missing, or when the book was moved or removed", async () => {
    vi.mocked(listFavoriteBooks).mockResolvedValue([
      book("b1", "/m/a.zip", 1),
      book("b2", "/m/b.zip", 2),
    ]);
    vi.mocked(readCover).mockImplementation(async (id) =>
      id === "b2" ? null : `data:cover-${id}`,
    );
    const { result } = renderHook(() => useFavoriteBooks(0));
    await waitFor(() => expect(result.current.loaded).toBe(true));

    // b2 の表紙があとからできた。b1 は動かした
    vi.mocked(readCover).mockImplementation(async (id) => `data:cover-${id}-2`);
    vi.mocked(listFavoriteBooks).mockResolvedValue([
      book("b1", "/n/a.zip", 1),
      book("b2", "/m/b.zip", 2),
    ]);
    vi.mocked(readCover).mockClear();
    await act(async () => notifyFocused());
    await waitFor(() =>
      expect(result.current.items.map((i) => i.cover)).toEqual([
        "data:cover-b2-2",
        "data:cover-b1-2",
      ]),
    );

    // 外してから同じ id がまた現れても（ありえないが）、古い表紙を使わない
    vi.mocked(listFavoriteBooks).mockResolvedValue([]);
    await act(async () => notifyFocused());
    await waitFor(() => expect(result.current.items).toHaveLength(0));
    vi.mocked(readCover).mockClear();
    vi.mocked(listFavoriteBooks).mockResolvedValue([book("b1", "/n/a.zip", 1)]);
    await act(async () => notifyFocused());
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    expect(readCover).toHaveBeenCalledWith("b1");
  });
});
