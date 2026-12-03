import { describe, expect, it } from "vitest";
import {
  favoriteBooksLine,
  folderTrashConfirmLines,
  folderTrashConfirmTitle,
  trashConfirmLines,
  trashConfirmTitle,
} from "./trashConfirm";

describe("trashConfirmTitle", () => {
  it("describes one file or a count", () => {
    expect(trashConfirmTitle(1)).toBe("ファイルをゴミ箱に移動しますか?");
    expect(trashConfirmTitle(3)).toBe("3 件のファイルをゴミ箱に移動しますか?");
  });
});

describe("trashConfirmLines", () => {
  it("shows file names, not full paths", () => {
    expect(trashConfirmLines(["/a/b/score.zip"])).toEqual(["score.zip"]);
  });

  it("lists exactly 5 files without a remainder line", () => {
    const paths = ["/1.zip", "/2.zip", "/3.zip", "/4.zip", "/5.zip"];
    expect(trashConfirmLines(paths)).toEqual(["1.zip", "2.zip", "3.zip", "4.zip", "5.zip"]);
  });

  it("caps the preview at 5 and counts the rest", () => {
    const paths = ["/1.zip", "/2.zip", "/3.zip", "/4.zip", "/5.zip", "/6.zip", "/7.zip"];
    expect(trashConfirmLines(paths)).toEqual([
      "1.zip",
      "2.zip",
      "3.zip",
      "4.zip",
      "5.zip",
      "…ほか 2 件",
    ]);
  });
});

describe("folderTrashConfirmTitle", () => {
  it("names the folder", () => {
    expect(folderTrashConfirmTitle("/scores/old")).toBe("フォルダ「old」をゴミ箱に移動しますか?");
  });
});

describe("folderTrashConfirmLines", () => {
  it("says how many files go with the folder", () => {
    expect(folderTrashConfirmLines(12)).toEqual([
      "中のファイル 12 件（サブフォルダを含む）も一緒に移動します",
    ]);
  });

  it("says when the folder has no archives or PDFs", () => {
    expect(folderTrashConfirmLines(0)).toEqual(["フォルダの中にアーカイブや PDF はありません"]);
  });

  it("adds a line when favorites inside the folder lose their registration", () => {
    expect(folderTrashConfirmLines(3, 2)).toEqual([
      "中のファイル 3 件（サブフォルダを含む）も一緒に移動します",
      "お気に入り 2 件の登録も外します",
    ]);
    expect(folderTrashConfirmLines(0, 1)).toEqual([
      "フォルダの中にアーカイブや PDF はありません",
      "お気に入り 1 件の登録も外します",
    ]);
  });
});

describe("folderTrashConfirmLines with favorite books", () => {
  it("adds a line for the favorite books inside the folder", () => {
    expect(folderTrashConfirmLines(3, 0, 2)).toEqual([
      "中のファイル 3 件（サブフォルダを含む）も一緒に移動します",
      "お気に入りの本 2 冊の登録も外します",
    ]);
  });
});

describe("favoriteBooksLine", () => {
  it("tells how many favorite books will be removed", () => {
    expect(favoriteBooksLine(1)).toBe("お気に入りの本 1 冊の登録も外します");
    expect(favoriteBooksLine(3)).toBe("お気に入りの本 3 冊の登録も外します");
  });

  it("is null when no favorite book is affected", () => {
    expect(favoriteBooksLine(0)).toBeNull();
  });
});
