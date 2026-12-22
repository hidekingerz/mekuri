import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getRecentFolders, recordRecentFolder } from "./recentFolders";

const { invoke, emit, storeSet } = vi.hoisted(() => ({
  invoke: vi.fn(),
  emit: vi.fn(),
  storeSet: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/api/event", () => ({ emit, listen: vi.fn() }));

const store = new Map<string, unknown>();
vi.mock("./store", () => ({
  getStore: async () => ({ get: async (key: string) => store.get(key), set: storeSet }),
}));

beforeEach(() => {
  store.clear();
  invoke.mockReset().mockResolvedValue(undefined);
  emit.mockReset().mockResolvedValue(undefined);
  storeSet.mockReset();
  vi.useFakeTimers();
  vi.setSystemTime(100);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("recording an opened file", () => {
  it("hands the folder, the file and the time to the Rust command", async () => {
    await recordRecentFolder("/m/A/vol1.zip");
    expect(invoke.mock.calls).toEqual([
      ["record_recent_folder", { folder: "/m/A", file: "/m/A/vol1.zip", openedAt: 100 }],
    ]);
  });

  it("does not write the list from the window", async () => {
    store.set("recentFolders", [{ folder: "/m/B", file: "/m/B/b.zip", openedAt: 1 }]);
    await recordRecentFolder("/m/A/vol1.zip");
    expect(storeSet).not.toHaveBeenCalled();
  });

  it("tells the main window only after the record is saved", async () => {
    let saved = () => {};
    invoke.mockReturnValue(
      new Promise<void>((resolve) => {
        saved = resolve;
      }),
    );
    const recording = recordRecentFolder("/m/A/vol1.zip");
    await vi.advanceTimersByTimeAsync(0);
    expect(emit).not.toHaveBeenCalled();

    saved();
    await recording;
    expect(emit.mock.calls).toEqual([["recent-folders-changed"]]);
  });

  it("fails without telling the main window when the record cannot be saved", async () => {
    invoke.mockRejectedValue("store broken");
    await expect(recordRecentFolder("/m/A/vol1.zip")).rejects.toBe("store broken");
    expect(emit).not.toHaveBeenCalled();
  });

  it("records nothing for a path without a parent folder", async () => {
    await recordRecentFolder("vol1.zip");
    expect(invoke).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("reading the recent folders", () => {
  it("returns the saved list in its order", async () => {
    const list = [
      { folder: "/m/B", file: "/m/B/b.zip", openedAt: 1 },
      { folder: "/m/A", file: "/m/A/a.zip", openedAt: 2 },
    ];
    store.set("recentFolders", list);
    expect(await getRecentFolders()).toEqual(list);
  });

  it("returns an empty list when nothing is saved or the saved value is broken", async () => {
    expect(await getRecentFolders()).toEqual([]);
    store.set("recentFolders", { a: 1 });
    expect(await getRecentFolders()).toEqual([]);
  });
});
