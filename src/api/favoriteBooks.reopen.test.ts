import { beforeEach, describe, expect, it, vi } from "vitest";

// メインウィンドウは閉じると破棄され、Dock から開き直すと新しい JS のモジュールとして作り直される
// （launch.rs の show_main_window）。ここでは vi.resetModules() でそれを模す。
// 保存（store）と表紙づくりはモジュールの外にあるので、作り直しても同じものを使う。

const store = new Map<string, unknown>();
const createCover = vi.fn(async (_id: string, _path: string) => {
  throw new Error("broken file");
});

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
vi.mock("@tauri-apps/api/event", () => ({ emit: async () => {}, listen: async () => () => {} }));
vi.mock("./covers", () => ({ deleteCover: async () => {} }));
vi.mock("./coverSource", () => ({
  createCover: (id: string, path: string) => createCover(id, path),
}));

const ID = "11111111-1111-4111-8111-111111111111";
const failures = () =>
  (store.get(`favoriteBook:${ID}`) as { coverFailures?: number }).coverFailures;

/** メインウィンドウを開いて本棚を読み込んだときの、表紙の作り直し */
async function openMainWindow() {
  vi.resetModules();
  const api = await import("./favoriteBooks");
  const load = async () =>
    api.regenerateMissingCovers((await api.listFavoriteBooks()).map((item) => item.book));
  await load();
  return load;
}

let quiet: { mockRestore: () => void };
beforeEach(() => {
  store.clear();
  createCover.mockClear();
  quiet?.mockRestore();
  quiet = vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("retrying a failed cover across main windows", () => {
  it("does not retry while the main window stays open, retries once it is reopened, and stops at three", async () => {
    store.set(`favoriteBook:${ID}`, { path: "/m/broken.zip", addedAt: 1 });

    const reload = await openMainWindow();
    await vi.waitFor(() => expect(failures()).toBe(1));
    await reload();
    await new Promise((r) => setTimeout(r, 0));
    expect(createCover).toHaveBeenCalledTimes(1);

    await openMainWindow();
    await vi.waitFor(() => expect(failures()).toBe(2));
    await openMainWindow();
    await vi.waitFor(() => expect(failures()).toBe(3));

    await openMainWindow();
    await new Promise((r) => setTimeout(r, 0));
    expect(createCover).toHaveBeenCalledTimes(3);
    expect(failures()).toBe(3);
  });
});
