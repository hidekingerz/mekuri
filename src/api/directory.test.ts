import { invoke } from "@tauri-apps/api/core";
import { describe, expect, it, vi } from "vitest";
import { collectBooks, getParentDirectory, readFileBytes } from "./directory";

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
  it("invokes read_file_bytes and returns the raw bytes, not a base64 string", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(new Uint8Array([37, 80, 68, 70]).buffer);
    const bytes = await readFileBytes("/b/a.pdf");
    expect(invoke).toHaveBeenCalledWith("read_file_bytes", { path: "/b/a.pdf" });
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(bytes)).toEqual([37, 80, 68, 70]);
  });

  it("invokes collect_books with the path and returns its entries", async () => {
    const entries = [{ name: "a.zip", path: "/m/a.zip", is_dir: false }];
    vi.mocked(invoke).mockResolvedValueOnce(entries);
    expect(await collectBooks("/m")).toBe(entries);
    expect(invoke).toHaveBeenCalledWith("collect_books", { path: "/m" });
  });
});
