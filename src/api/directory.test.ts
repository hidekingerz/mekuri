import { invoke } from "@tauri-apps/api/core";
import { describe, expect, it, vi } from "vitest";
import { collectBooks, fileLength, getParentDirectory, readFileRange } from "./directory";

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

describe("fileLength and readFileRange", () => {
  it("invokes file_len and returns the size", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(1234);
    expect(await fileLength("/b/a.pdf")).toBe(1234);
    expect(invoke).toHaveBeenCalledWith("file_len", { path: "/b/a.pdf" });
  });

  it("invokes read_file_range and returns the raw bytes, not a base64 string", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(new Uint8Array([37, 80, 68, 70]).buffer);
    const bytes = await readFileRange("/b/a.pdf", 8, 4);
    expect(invoke).toHaveBeenCalledWith("read_file_range", {
      path: "/b/a.pdf",
      offset: 8,
      length: 4,
      expectedLen: undefined,
    });
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(bytes)).toEqual([37, 80, 68, 70]);
  });

  it("passes the size the file is expected to have, so that a changed file is refused", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(new ArrayBuffer(4));
    await readFileRange("/b/a.pdf", 8, 4, 5000);
    expect(invoke).toHaveBeenLastCalledWith("read_file_range", {
      path: "/b/a.pdf",
      offset: 8,
      length: 4,
      expectedLen: 5000,
    });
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
