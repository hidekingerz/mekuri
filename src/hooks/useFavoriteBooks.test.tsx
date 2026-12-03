// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readCover } from "../api/covers";
import { existingFiles } from "../api/directory";
import { listFavoriteBooks, onFavoriteBooksChanged } from "../api/favoriteBooks";
import { onFileChanged } from "../api/fileEvents";
import { useFavoriteBooks } from "./useFavoriteBooks";

vi.mock("../api/favoriteBooks", () => ({
  listFavoriteBooks: vi.fn(),
  onFavoriteBooksChanged: vi.fn(),
}));
vi.mock("../api/covers", () => ({ readCover: vi.fn() }));
vi.mock("../api/directory", () => ({ existingFiles: vi.fn() }));
vi.mock("../api/fileEvents", () => ({ onFileChanged: vi.fn() }));

const book = (id: string, path: string, addedAt: number) => ({
  book: { id, path, addedAt },
  progress: null,
});

let notifyBooks: () => void = () => {};
let notifyFiles: () => void = () => {};

beforeEach(() => {
  vi.mocked(onFavoriteBooksChanged).mockImplementation(async (listener) => {
    notifyBooks = listener;
    return () => {};
  });
  vi.mocked(onFileChanged).mockImplementation(async (listener) => {
    notifyFiles = listener;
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
});
