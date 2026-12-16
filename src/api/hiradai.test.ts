import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONDITION } from "../types/hiradai";
import {
  addHiradaiFolder,
  getHiradaiSettings,
  migrateHiradaiFolders,
  removeHiradaiFolder,
  removeHiradaiFoldersAt,
  setHiradaiCondition,
  setHiradaiTarget,
} from "./hiradai";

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

describe("hiradai settings", () => {
  it("returns defaults when nothing is saved", async () => {
    expect(await getHiradaiSettings()).toEqual({
      target: null,
      folders: [],
      condition: DEFAULT_CONDITION,
    });
  });

  it("saves the target and the condition under separate keys", async () => {
    await setHiradaiTarget("/m/a");
    await setHiradaiCondition({ kind: "unopened" });
    expect(store.get("hiradaiTarget")).toBe("/m/a");
    expect(store.get("hiradaiCondition")).toEqual({ kind: "unopened" });
    expect(await getHiradaiSettings()).toEqual({
      target: "/m/a",
      folders: [],
      condition: { kind: "unopened" },
    });
  });

  it("addHiradaiFolder adds once and makes it the target", async () => {
    await addHiradaiFolder("/m/a");
    await addHiradaiFolder("/m/b");
    await addHiradaiFolder("/m/a");
    expect(store.get("hiradaiFolders")).toEqual(["/m/a", "/m/b"]);
    expect(store.get("hiradaiTarget")).toBe("/m/a");
  });

  it("removeHiradaiFoldersAt drops folders inside and clears a target inside", async () => {
    store.set("hiradaiFolders", ["/m/manga/A", "/m/manga/A/x", "/m/mag/Y"]);
    store.set("hiradaiTarget", "/m/manga/A/x");
    await removeHiradaiFoldersAt(["/m/manga/A"]);
    expect(store.get("hiradaiFolders")).toEqual(["/m/mag/Y"]);
    expect(store.has("hiradaiTarget")).toBe(false);
    expect((await getHiradaiSettings()).target).toBeNull();
  });

  it("removeHiradaiFoldersAt keeps a target outside", async () => {
    store.set("hiradaiFolders", ["/m/manga/A", "/m/mag/Y"]);
    store.set("hiradaiTarget", "/m/mag/Y");
    await removeHiradaiFoldersAt(["/m/manga/A"]);
    expect(store.get("hiradaiFolders")).toEqual(["/m/mag/Y"]);
    expect(store.get("hiradaiTarget")).toBe("/m/mag/Y");
  });

  it("removeHiradaiFoldersAt keeps folders and a target inside a kept path", async () => {
    store.set("hiradaiFolders", ["/a/x", "/a/b", "/a/b/x"]);
    store.set("hiradaiTarget", "/a/b/x");
    await removeHiradaiFoldersAt(["/a"], ["/a/b"]);
    expect(store.get("hiradaiFolders")).toEqual(["/a/b", "/a/b/x"]);
    expect(store.get("hiradaiTarget")).toBe("/a/b/x");
  });

  it("removeHiradaiFoldersAt keeps a target that is the kept path itself", async () => {
    store.set("hiradaiFolders", ["/a/x"]);
    store.set("hiradaiTarget", "/a/b");
    await removeHiradaiFoldersAt(["/a"], ["/a/b", "/c"]);
    expect(store.get("hiradaiFolders")).toEqual([]);
    expect(store.get("hiradaiTarget")).toBe("/a/b");
  });

  it("does not treat a sibling with the same prefix as inside", async () => {
    store.set("hiradaiFolders", ["/m/manga/AB"]);
    await removeHiradaiFoldersAt(["/m/manga/A"]);
    expect(store.get("hiradaiFolders")).toEqual(["/m/manga/AB"]);
  });

  it("removeHiradaiFoldersAt tells whether it changed the folders or the target", async () => {
    store.set("hiradaiFolders", ["/m/manga/A", "/m/mag/Y"]);
    store.set("hiradaiTarget", "/m/mag/Y");
    expect(await removeHiradaiFoldersAt(["/m/other"])).toBe(false);
    expect(await removeHiradaiFoldersAt([])).toBe(false);
    expect(await removeHiradaiFoldersAt(["/m/manga"])).toBe(true);
    store.set("hiradaiFolders", []);
    store.set("hiradaiTarget", "/m/mag");
    expect(await removeHiradaiFoldersAt(["/m/mag"])).toBe(true);
    expect(await removeHiradaiFoldersAt(["/m/mag"], ["/m/mag"])).toBe(false);
  });

  it("repairs broken stored values", async () => {
    store.set("hiradaiFolders", "x");
    store.set("hiradaiCondition", 3);
    store.set("hiradaiTarget", 5);
    expect(await getHiradaiSettings()).toEqual({
      target: null,
      folders: [],
      condition: DEFAULT_CONDITION,
    });
  });
});

describe("migrateHiradaiFolders", () => {
  it("carries over the saved target when no folders are saved", async () => {
    store.set("hiradaiTarget", "/v/ssd");
    await migrateHiradaiFolders(["/a", "/v/ssd"]);
    expect(store.get("hiradaiFolders")).toEqual(["/v/ssd"]);
  });

  it("treats a stored null as not saved and falls back to the first favorite", async () => {
    store.set("hiradaiFolders", null);
    await migrateHiradaiFolders(["/a", "/b"]);
    expect(store.get("hiradaiFolders")).toEqual(["/a"]);
  });

  it("saves an empty list when there is no target and no favorite", async () => {
    await migrateHiradaiFolders([]);
    expect(store.get("hiradaiFolders")).toEqual([]);
  });

  it("appends a favorite target to subfolders designated before", async () => {
    store.set("hiradaiFolders", ["/m/manga/A"]);
    store.set("hiradaiTarget", "/m/mag");
    await migrateHiradaiFolders(["/m/manga", "/m/mag"]);
    expect(store.get("hiradaiFolders")).toEqual(["/m/manga/A", "/m/mag"]);
  });

  it("carries over a target even when the saved list became empty", async () => {
    store.set("hiradaiFolders", []);
    store.set("hiradaiTarget", "/m/mag");
    await migrateHiradaiFolders(["/m/mag"]);
    expect(store.get("hiradaiFolders")).toEqual(["/m/mag"]);
  });

  it("does not add a target already in the list", async () => {
    store.set("hiradaiFolders", ["/m/manga/A"]);
    store.set("hiradaiTarget", "/m/manga/A");
    await migrateHiradaiFolders(["/m/manga"]);
    expect(store.get("hiradaiFolders")).toEqual(["/m/manga/A"]);
  });

  it("runs only once", async () => {
    store.set("hiradaiTarget", "/v/ssd");
    await migrateHiradaiFolders(["/a"]);
    store.set("hiradaiFolders", []);
    await migrateHiradaiFolders(["/a"]);
    expect(store.get("hiradaiFolders")).toEqual([]);
  });

  it("addHiradaiFolder carries over first so the old target is not lost", async () => {
    store.set("hiradaiTarget", "/v/ssd");
    await addHiradaiFolder("/m/a", ["/v/ssd"]);
    expect(store.get("hiradaiFolders")).toEqual(["/v/ssd", "/m/a"]);
    expect(store.get("hiradaiTarget")).toBe("/m/a");
  });
});

describe("removeHiradaiFolder", () => {
  it("removes only that folder and clears it as the target", async () => {
    store.set("hiradaiFolders", ["/m/a", "/m/a/b", "/m/a/"]);
    store.set("hiradaiTarget", "/m/a");
    await removeHiradaiFolder("/m/a");
    expect(store.get("hiradaiFolders")).toEqual(["/m/a/b"]);
    expect(store.has("hiradaiTarget")).toBe(false);
  });

  it("keeps another target", async () => {
    store.set("hiradaiFolders", ["/m/a", "/m/b"]);
    store.set("hiradaiTarget", "/m/b");
    await removeHiradaiFolder("/m/a");
    expect(store.get("hiradaiFolders")).toEqual(["/m/b"]);
    expect(store.get("hiradaiTarget")).toBe("/m/b");
  });
});
