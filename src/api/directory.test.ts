import { invoke } from "@tauri-apps/api/core";
import { describe, expect, it, vi } from "vitest";
import { collectBooks, getParentDirectory } from "./directory";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

describe("getParentDirectory", () => {
  it("returns parent for Unix path", () => {
    expect(getParentDirectory("/home/user/file.zip")).toBe("/home/user");
  });

  it("returns parent for nested Unix path", () => {
    expect(getParentDirectory("/a/b/c/d")).toBe("/a/b/c");
  });

  it("returns root for file in root directory", () => {
    expect(getParentDirectory("/file.zip")).toBe("");
  });

  it("returns parent for Windows path", () => {
    expect(getParentDirectory("C:\\Users\\user\\file.zip")).toBe("C:\\Users\\user");
  });

  it("handles mixed separators", () => {
    expect(getParentDirectory("C:\\Users/user/file.zip")).toBe("C:\\Users/user");
  });

  it("returns the input when no separator exists", () => {
    expect(getParentDirectory("file.zip")).toBe("file.zip");
  });

  it("returns empty string for empty input", () => {
    expect(getParentDirectory("")).toBe("");
  });
});

describe("collectBooks", () => {
  it("invokes collect_books with the path and returns its entries", async () => {
    const entries = [{ name: "a.zip", path: "/m/a.zip", is_dir: false }];
    vi.mocked(invoke).mockResolvedValueOnce(entries);
    expect(await collectBooks("/m")).toBe(entries);
    expect(invoke).toHaveBeenCalledWith("collect_books", { path: "/m" });
  });
});
