// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { analyzeArchiveContents, extractNestedArchive, listArchiveImages } from "../api/archive";
import { useArchiveLoader } from "./useArchiveLoader";

vi.mock("../api/archive", () => ({
  analyzeArchiveContents: vi.fn(),
  extractNestedArchive: vi.fn(),
  listArchiveImages: vi.fn(),
}));

const mockedAnalyze = vi.mocked(analyzeArchiveContents);
const mockedExtract = vi.mocked(extractNestedArchive);
const mockedList = vi.mocked(listArchiveImages);

const PATH = "/books/box.zip";

beforeEach(() => {
  mockedExtract.mockImplementation(async (parent, name) => `${parent}!/${name}`);
  mockedList.mockResolvedValue(["1.jpg", "2.jpg"]);
});

afterEach(() => vi.clearAllMocks());

async function loaded(autoSelect?: (names: string[]) => string | null) {
  const hook = renderHook(() => useArchiveLoader(PATH, autoSelect));
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook;
}

describe("useArchiveLoader", () => {
  it("opens the entry that autoSelect picks without showing the list", async () => {
    mockedAnalyze.mockResolvedValue({ type: "NestedArchives", names: ["v1.zip", "v2.zip"] });
    const { result } = await loaded(() => "v2.zip");
    expect(mockedExtract).toHaveBeenCalledWith(PATH, "v2.zip");
    expect(result.current.nestedArchives).toBeNull();
    expect(result.current.selectedEntry).toBe("v2.zip");
    expect(result.current.effectivePath).toBe(`${PATH}!/v2.zip`);
    // 一覧へ戻って別のものを選べる
    expect(result.current.hasNestedCache).toBe(true);
  });

  it("shows the list when autoSelect picks nothing", async () => {
    mockedAnalyze.mockResolvedValue({ type: "NestedArchives", names: ["v1.zip", "v2.zip"] });
    const { result } = await loaded(() => null);
    expect(mockedExtract).not.toHaveBeenCalled();
    expect(result.current.nestedArchives).toEqual(["v1.zip", "v2.zip"]);
    expect(result.current.selectedEntry).toBeNull();
  });

  it("remembers the entry chosen from the list and forgets it on going back", async () => {
    mockedAnalyze.mockResolvedValue({ type: "NestedArchives", names: ["v1.zip", "v2.zip"] });
    const { result } = await loaded();
    await act(() => result.current.selectNestedArchive("v1.zip"));
    expect(result.current.selectedEntry).toBe("v1.zip");
    act(() => result.current.backToNestedList());
    expect(result.current.selectedEntry).toBeNull();
  });

  it("has no selected entry for a single nested archive or plain images", async () => {
    mockedAnalyze.mockResolvedValue({ type: "NestedArchives", names: ["only.zip"] });
    const single = await loaded(() => "only.zip");
    expect(single.result.current.selectedEntry).toBeNull();
    expect(single.result.current.effectivePath).toBe(`${PATH}!/only.zip`);

    mockedAnalyze.mockResolvedValue({ type: "Images", names: ["1.jpg"] });
    const images = await loaded(() => "x");
    expect(images.result.current.selectedEntry).toBeNull();
  });

  it("drops the previous file's error while the path is null", async () => {
    mockedAnalyze.mockRejectedValue(new Error("broken"));
    const { result, rerender } = renderHook(({ path }) => useArchiveLoader(path), {
      initialProps: { path: PATH as string | null },
    });
    await waitFor(() => expect(result.current.error).toBe("broken"));
    rerender({ path: null });
    expect(result.current.error).toBeNull();
    expect(result.current.hasNestedCache).toBe(false);
  });
});
