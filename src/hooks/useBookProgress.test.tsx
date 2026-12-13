// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addFavoriteBook,
  findFavoriteBook,
  onFavoriteBooksChanged,
  removeFavoriteBook,
  saveBookProgress,
} from "../api/favoriteBooks";
import { recordOpened } from "../api/lastOpened";
import { findReadingPosition, saveReadingPosition } from "../api/readingPositions";
import type { BookProgress, FavoriteBook } from "../utils/favoriteBooks";
import { useBookProgress } from "./useBookProgress";

vi.mock("../api/favoriteBooks", () => ({
  addFavoriteBook: vi.fn(),
  findFavoriteBook: vi.fn(),
  onFavoriteBooksChanged: vi.fn(),
  removeFavoriteBook: vi.fn(),
  saveBookProgress: vi.fn(),
}));

vi.mock("../api/lastOpened", () => ({ recordOpened: vi.fn() }));

vi.mock("../api/readingPositions", () => ({
  findReadingPosition: vi.fn(),
  saveReadingPosition: vi.fn(),
}));

const mockedRecordOpened = vi.mocked(recordOpened);
const mockedFindPosition = vi.mocked(findReadingPosition);
const mockedSavePosition = vi.mocked(saveReadingPosition);

const mockedFind = vi.mocked(findFavoriteBook);
const mockedSave = vi.mocked(saveBookProgress);
const mockedAdd = vi.mocked(addFavoriteBook);
const mockedRemove = vi.mocked(removeFavoriteBook);
const mockedListen = vi.mocked(onFavoriteBooksChanged);

const PATH = "/books/a.zip";
const BOOK: FavoriteBook = { id: "b1", path: PATH, addedAt: 1, coverFailures: 0 };
const VIEW = { firstPage: 27, isLastSpread: false, pageCount: 196, entry: null };

let notifyChanged: () => void = () => {};

beforeEach(() => {
  mockedSave.mockResolvedValue();
  mockedRecordOpened.mockResolvedValue();
  mockedFindPosition.mockResolvedValue(null);
  mockedSavePosition.mockResolvedValue();
  mockedRemove.mockResolvedValue({ entries: [] });
  mockedListen.mockImplementation(async (listener) => {
    notifyChanged = listener;
    return () => {};
  });
});

afterEach(() => vi.clearAllMocks());

async function renderReady(path: string | null = PATH) {
  const hook = renderHook(() => useBookProgress(path));
  await waitFor(() => expect(hook.result.current.ready).toBe(true));
  return hook;
}

/** 保存は順に流すので、呼び出しが届くまで待つ */
async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe("useBookProgress", () => {
  it("is ready with no book for a path that is not registered", async () => {
    mockedFind.mockResolvedValue(null);
    const { result } = await renderReady();
    expect(result.current.book).toBeNull();
    expect(result.current.progress).toBeNull();
  });

  it("is not ready before the book is looked up", () => {
    mockedFind.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useBookProgress(PATH));
    expect(result.current.ready).toBe(false);
  });

  it("returns the progress saved for a registered book", async () => {
    const progress: BookProgress = {
      position: { page: 27, pageCount: 196, entry: null },
      finished: false,
      readAt: 5,
    };
    mockedFind.mockResolvedValue({ book: BOOK, progress });
    const { result } = await renderReady();
    expect(result.current.book).toEqual(BOOK);
    expect(result.current.progress).toEqual(progress);
  });

  it("saves the first shown page for a registered book", async () => {
    mockedFind.mockResolvedValue({ book: BOOK, progress: null });
    const { result } = await renderReady();
    act(() => result.current.recordView(VIEW));
    await flush();
    expect(mockedSave).toHaveBeenCalledWith(
      "b1",
      expect.objectContaining({
        position: { page: 27, pageCount: 196, entry: null },
        finished: false,
      }),
    );
  });

  it("remembers the position of a book that is not on the bookshelf, outside the bookshelf", async () => {
    mockedFind.mockResolvedValue(null);
    const { result } = await renderReady();
    act(() => result.current.recordView(VIEW));
    await flush();
    expect(mockedSave).not.toHaveBeenCalled();
    expect(mockedSavePosition).toHaveBeenCalledWith(
      PATH,
      expect.objectContaining({ position: { page: 27, pageCount: 196, entry: null } }),
    );
  });

  it("returns the remembered position of a book that is not on the bookshelf", async () => {
    const remembered: BookProgress = {
      position: { page: 40, pageCount: 196, entry: null },
      finished: false,
      readAt: 5,
    };
    mockedFind.mockResolvedValue(null);
    mockedFindPosition.mockResolvedValue(remembered);
    const { result } = await renderReady();
    expect(result.current.book).toBeNull();
    expect(result.current.progress).toEqual(remembered);
    expect(mockedFindPosition).toHaveBeenCalledWith(PATH);
  });

  it("opens from the cover when the remembered position cannot be read", async () => {
    mockedFind.mockResolvedValue(null);
    mockedFindPosition.mockRejectedValue(new Error("boom"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = await renderReady();
    expect(result.current.progress).toBeNull();
    errors.mockRestore();
  });

  it("does not look outside the bookshelf for a book on the bookshelf", async () => {
    mockedFind.mockResolvedValue({ book: BOOK, progress: null });
    await renderReady();
    expect(mockedFindPosition).not.toHaveBeenCalled();
  });

  it("does not clear the finished mark when a finished book opens on the cover", async () => {
    const progress: BookProgress = {
      position: { page: 195, pageCount: 196, entry: null },
      finished: true,
      readAt: 5,
    };
    mockedFind.mockResolvedValue({ book: BOOK, progress });
    const { result } = await renderReady();
    act(() => result.current.recordView({ ...VIEW, firstPage: 0 }));
    await flush();
    expect(mockedSave).not.toHaveBeenCalled();
  });

  it("stops saving after the book is removed in another window", async () => {
    mockedFind.mockResolvedValue({ book: BOOK, progress: null });
    const { result } = await renderReady();
    mockedFind.mockResolvedValue(null);
    await act(async () => notifyChanged());
    await waitFor(() => expect(result.current.book).toBeNull());
    act(() => result.current.recordView(VIEW));
    await flush();
    expect(mockedSave).not.toHaveBeenCalled();
  });

  it("saves the current position right away when the book is registered here", async () => {
    mockedFind.mockResolvedValue(null);
    mockedAdd.mockResolvedValue(BOOK);
    const { result } = await renderReady();
    act(() => result.current.recordView(VIEW));
    await act(() => result.current.toggleFavorite());
    await flush();
    expect(mockedAdd).toHaveBeenCalledWith(PATH, { createCover: false });
    expect(result.current.book).toEqual(BOOK);
    expect(mockedSave).toHaveBeenCalledWith(
      "b1",
      expect.objectContaining({ position: { page: 27, pageCount: 196, entry: null } }),
    );
  });

  it("ignores a second toggle while the first is still running", async () => {
    mockedFind.mockResolvedValue(null);
    let resolveAdd: (book: FavoriteBook) => void = () => {};
    mockedAdd.mockReturnValue(
      new Promise((r) => {
        resolveAdd = r;
      }),
    );
    const { result } = await renderReady();
    let first: Promise<unknown> = Promise.resolve();
    let second: Promise<unknown> = Promise.resolve();
    act(() => {
      first = result.current.toggleFavorite();
      second = result.current.toggleFavorite();
    });
    await act(async () => {
      resolveAdd(BOOK);
      await Promise.all([first, second]);
    });
    expect(mockedAdd).toHaveBeenCalledTimes(1);
    expect(mockedRemove).not.toHaveBeenCalled();
    expect(result.current.book).toEqual(BOOK);
  });

  it("accepts a toggle again after a failed one", async () => {
    mockedFind.mockResolvedValue(null);
    mockedAdd.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce(BOOK);
    const { result } = await renderReady();
    await act(async () => {
      await expect(result.current.toggleFavorite()).rejects.toThrow("boom");
    });
    await act(() => result.current.toggleFavorite());
    expect(mockedAdd).toHaveBeenCalledTimes(2);
    expect(result.current.book).toEqual(BOOK);
  });

  it("stops saving after the book is removed here", async () => {
    mockedFind.mockResolvedValue({ book: BOOK, progress: null });
    const { result } = await renderReady();
    await act(() => result.current.toggleFavorite());
    expect(mockedRemove).toHaveBeenCalledWith("b1");
    expect(result.current.book).toBeNull();
    act(() => result.current.recordView(VIEW));
    await flush();
    expect(mockedSave).not.toHaveBeenCalled();
  });

  it("hands back what was removed (to undo) and nothing when registering", async () => {
    const removed = { entries: [{ id: "b1", path: PATH, registration: {}, progress: null }] };
    mockedRemove.mockResolvedValue(removed);
    mockedFind.mockResolvedValue({ book: BOOK, progress: null });
    const { result } = await renderReady();
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.toggleFavorite();
    });
    expect(outcome).toBe(removed);
    mockedAdd.mockResolvedValue(BOOK);
    await act(async () => {
      outcome = await result.current.toggleFavorite();
    });
    expect(outcome).toBeNull();
  });

  it("looks the book up again for a new path and is not ready meanwhile", async () => {
    mockedFind.mockResolvedValue(null);
    const { result, rerender } = renderHook(({ path }) => useBookProgress(path), {
      initialProps: { path: PATH },
    });
    await waitFor(() => expect(result.current.ready).toBe(true));
    const other: FavoriteBook = { id: "b2", path: "/books/b.zip", addedAt: 2, coverFailures: 0 };
    let resolve: (v: { book: FavoriteBook; progress: null }) => void = () => {};
    mockedFind.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    rerender({ path: "/books/b.zip" });
    expect(result.current.ready).toBe(false);
    await act(async () => resolve({ book: other, progress: null }));
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.book).toEqual(other);
  });

  it("records that the book was opened, before the bookshelf lookup finishes", () => {
    mockedFind.mockReturnValue(new Promise(() => {}));
    renderHook(() => useBookProgress(PATH));
    expect(mockedRecordOpened).toHaveBeenCalledTimes(1);
    expect(mockedRecordOpened).toHaveBeenCalledWith(PATH);
  });

  it("does not record anything when no file is open", () => {
    renderHook(() => useBookProgress(null));
    expect(mockedRecordOpened).not.toHaveBeenCalled();
  });

  it("records again with the new path when the viewer moves to another book, but not on re-render", async () => {
    mockedFind.mockResolvedValue(null);
    const { result, rerender } = renderHook(({ path }) => useBookProgress(path), {
      initialProps: { path: PATH },
    });
    await waitFor(() => expect(result.current.ready).toBe(true));
    rerender({ path: PATH });
    act(() => notifyChanged());
    await flush();
    expect(mockedRecordOpened).toHaveBeenCalledTimes(1);
    rerender({ path: "/books/b.zip" });
    expect(mockedRecordOpened).toHaveBeenLastCalledWith("/books/b.zip");
    expect(mockedRecordOpened).toHaveBeenCalledTimes(2);
  });

  it("records even for a finished book reopened on the cover, where no position is saved", async () => {
    const progress: BookProgress = {
      position: { page: 195, pageCount: 196, entry: null },
      finished: true,
      readAt: 5,
    };
    mockedFind.mockResolvedValue({ book: BOOK, progress });
    const { result } = await renderReady();
    act(() => result.current.recordView({ ...VIEW, firstPage: 0 }));
    await flush();
    expect(mockedSave).not.toHaveBeenCalled();
    expect(mockedRecordOpened).toHaveBeenCalledWith(PATH);
  });

  it("opens the book even when recording fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mockedRecordOpened.mockRejectedValueOnce(new Error("disk full"));
    mockedFind.mockResolvedValue(null);
    const { result } = await renderReady();
    expect(result.current.book).toBeNull();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
