import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  findLastOpened,
  moveLastOpened,
  readAllLastOpened,
  recordOpened,
  removeLastOpenedAt,
  setLastOpenedIfNewer,
} from "./lastOpened";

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

beforeEach(() => store.clear());

describe("the time each book was last opened", () => {
  it("records the time a book was opened, keyed by path", async () => {
    await recordOpened("/b/a.zip", 5000);
    expect(store.get("lastOpened:/b/a.zip")).toBe(5000);
    expect(await findLastOpened("/b/a.zip")).toBe(5000);
    expect(await findLastOpened("/b/other.zip")).toBeNull();
  });

  it("uses the current time when no time is given", async () => {
    vi.spyOn(Date, "now").mockReturnValue(4242);
    await recordOpened("/b/a.zip");
    expect(store.get("lastOpened:/b/a.zip")).toBe(4242);
    vi.restoreAllMocks();
  });

  it("treats broken values as no record", async () => {
    store.set("lastOpened:/b/x.zip", "yesterday");
    store.set("lastOpened:/b/y.zip", Number.NaN);
    store.set("other", 3);
    await recordOpened("/b/a.zip", 1);
    expect(await findLastOpened("/b/x.zip")).toBeNull();
    expect(await readAllLastOpened()).toEqual(new Map([["/b/a.zip", 1]]));
  });

  it("keeps every record without a limit", async () => {
    for (let i = 0; i < 500; i++) await recordOpened(`/b/${i}.zip`, i);
    expect((await readAllLastOpened()).size).toBe(500);
  });

  it("moves a record to the new path", async () => {
    await recordOpened("/b/a.zip", 10);
    await moveLastOpened("/b/a.zip", "/c/a.zip");
    expect(store.has("lastOpened:/b/a.zip")).toBe(false);
    expect(store.get("lastOpened:/c/a.zip")).toBe(10);
    await moveLastOpened("/none.zip", "/d/none.zip");
    expect(store.has("lastOpened:/d/none.zip")).toBe(false);
  });

  it("keeps the newer record when the destination already has one (re-linking a missing book)", async () => {
    await recordOpened("/old/a.zip", 10);
    await recordOpened("/new/a.zip", 99);
    await moveLastOpened("/old/a.zip", "/new/a.zip");
    expect(store.has("lastOpened:/old/a.zip")).toBe(false);
    expect(store.get("lastOpened:/new/a.zip")).toBe(99);

    await recordOpened("/old/b.zip", 50);
    store.set("lastOpened:/new/b.zip", "broken");
    await moveLastOpened("/old/b.zip", "/new/b.zip");
    expect(store.get("lastOpened:/new/b.zip")).toBe(50);
  });

  it("removes records at and inside the paths only", async () => {
    await recordOpened("/m/a/1.zip", 1);
    await recordOpened("/m/ab/2.zip", 2);
    await recordOpened("/m/c.zip", 3);
    await removeLastOpenedAt(["/m/a", "/m/c.zip"]);
    expect([...(await readAllLastOpened()).keys()]).toEqual(["/m/ab/2.zip"]);
  });

  it("writes a seed only when it is newer than the existing record", async () => {
    await recordOpened("/b/a.zip", 100);
    await setLastOpenedIfNewer("/b/a.zip", 50);
    expect(store.get("lastOpened:/b/a.zip")).toBe(100);
    await setLastOpenedIfNewer("/b/a.zip", 200);
    await setLastOpenedIfNewer("/b/new.zip", 7);
    expect(store.get("lastOpened:/b/a.zip")).toBe(200);
    expect(store.get("lastOpened:/b/new.zip")).toBe(7);
  });

  it("replaces a broken record with the seed", async () => {
    store.set("lastOpened:/b/a.zip", "broken");
    await setLastOpenedIfNewer("/b/a.zip", 5);
    expect(store.get("lastOpened:/b/a.zip")).toBe(5);
  });
});
