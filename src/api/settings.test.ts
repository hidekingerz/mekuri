import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getMainWindowSize,
  getReadingDirection,
  getTreeColumnWidth,
  getViewerWindowSize,
  getViewMode,
  saveReadingDirection,
  saveViewerWindowSize,
  saveViewMode,
} from "./settings";

// settings.json の中身。tauri-plugin-store の代わりに、この表を読み書きする
let saved: Record<string, unknown> = {};
const set = vi.fn(async (key: string, value: unknown) => {
  saved[key] = value;
});
const get = vi.fn(async (key: string) => saved[key]);
vi.mock("./store", () => ({
  getStore: async () => ({ get, set }),
}));

beforeEach(() => {
  saved = {};
  set.mockClear();
  get.mockClear();
});

describe("window sizes", () => {
  it("fall back to the defaults when nothing usable is saved", async () => {
    saved = { mainWindowSize: { width: "big" }, viewerWindowSize: "1400x900" };
    expect(await getMainWindowSize()).toEqual({ width: 1000, height: 700 });
    expect(await getViewerWindowSize()).toEqual({ width: 1200, height: 900 });
  });

  it("do not take over the sizes a previous version stored in physical pixels", async () => {
    saved = {
      windowSettings: { width: 2400, height: 1600, treeColumnWidth: 420 },
      viewerSettings: { width: 2400, height: 1800 },
    };
    expect(await getMainWindowSize()).toEqual({ width: 1000, height: 700 });
    expect(await getViewerWindowSize()).toEqual({ width: 1200, height: 900 });
  });

  it("are saved under their own key, without reading anything first", async () => {
    await saveViewerWindowSize({ width: 1400, height: 950 });
    expect(get).not.toHaveBeenCalled();
    expect(set).toHaveBeenCalledWith("viewerWindowSize", { width: 1400, height: 950 });
    expect(await getViewerWindowSize()).toEqual({ width: 1400, height: 950 });
  });
});

describe("the column width, view mode and reading direction", () => {
  it("take over a previous version's values when there is no value under the new key", async () => {
    saved = {
      windowSettings: { treeColumnWidth: 420 },
      viewerSettings: { viewMode: "single", readingDirection: "ltr" },
    };
    expect(await getTreeColumnWidth()).toBe(420);
    expect(await getViewMode()).toBe("single");
    expect(await getReadingDirection()).toBe("ltr");
  });

  it("prefer the value under the new key", async () => {
    saved = {
      treeColumnWidth: 250,
      viewMode: "triple",
      readingDirection: "rtl",
      windowSettings: { treeColumnWidth: 420 },
      viewerSettings: { viewMode: "single", readingDirection: "ltr" },
    };
    expect(await getTreeColumnWidth()).toBe(250);
    expect(await getViewMode()).toBe("triple");
    expect(await getReadingDirection()).toBe("rtl");
  });

  it("ignore unknown values and wrong types", async () => {
    saved = {
      treeColumnWidth: "wide",
      viewMode: "quad",
      readingDirection: "sideways",
      viewerSettings: "garbage",
    };
    expect(await getTreeColumnWidth()).toBe(300);
    expect(await getViewMode()).toBeNull();
    expect(await getReadingDirection()).toBeNull();
  });

  it("are saved under their own keys, so saving one never touches the other", async () => {
    saved = { viewMode: "spread", readingDirection: "rtl" };
    await saveViewMode("single");
    expect(saved).toEqual({ viewMode: "single", readingDirection: "rtl" });
    await Promise.all([saveViewMode("triple"), saveReadingDirection("ltr")]);
    expect(saved).toEqual({ viewMode: "triple", readingDirection: "ltr" });
    expect(get).not.toHaveBeenCalled();
    expect(set.mock.calls.map(([key]) => key)).toEqual([
      "viewMode",
      "viewMode",
      "readingDirection",
    ]);
  });
});
