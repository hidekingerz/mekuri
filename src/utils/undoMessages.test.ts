import { describe, expect, it } from "vitest";
import { movedFilesMessage, removedBooksMessage } from "./undoMessages";

describe("removedBooksMessage", () => {
  it("names a single book", () => {
    expect(removedBooksMessage(["a1"])).toBe("「a1」を本棚から出しました");
  });

  it("counts several books", () => {
    expect(removedBooksMessage(["a1", "b1", "c1"])).toBe("3 冊を本棚から出しました");
  });
});

describe("movedFilesMessage", () => {
  it("names a single file and the folder it went to", () => {
    expect(movedFilesMessage(["/m/manga/作者A/a5.pdf"], "/m/manga/作者B")).toBe(
      "「a5.pdf」を「作者B」へ移しました",
    );
  });

  it("counts several files", () => {
    expect(movedFilesMessage(["/x/a.zip", "/x/b.zip"], "C:\\books\\done")).toBe(
      "2 件を「done」へ移しました",
    );
  });
});
