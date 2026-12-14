import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONDITION } from "../types/hiradai";
import {
  addHiradaiFolder,
  getHiradaiSettings,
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
