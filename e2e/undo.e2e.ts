import type { Page } from "@playwright/test";
import { expect, PORTRAIT, pagesOf, test } from "./helpers";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

function stored(page: Page, key: string): Promise<unknown> {
  return page.evaluate(
    (k) => (window as unknown as { __MOCK_STORE__: Record<string, unknown> }).__MOCK_STORE__[k],
    key,
  );
}

const book = (path: string, addedAt = now - DAY) => ({ path, addedAt });
const progress = (page: number, pageCount: number, readAt = now - DAY) => ({
  position: { page, pageCount, entry: null },
  finished: false,
  readAt,
});

/** したことの知らせ（「元に戻す」のあるもの） */
const undoNotice = (page: Page) =>
  page.getByRole("status").filter({ has: page.getByRole("button", { name: "元に戻す" }) });

test.describe("メインウィンドウで元に戻す", () => {
  test.use({
    mockOptions: {
      rawStore: {
        "favoriteBook:b1": book("/m/manga/作者A/a1.zip", now - 3 * DAY),
        "bookProgress:b1": progress(27, 196),
        "favoriteBook:b3": book("/m/manga/作者B/b1.zip", now - 6 * DAY),
        "bookProgress:b3": progress(4, 10),
      },
    },
  });

  test("ファイル一覧のメニューで本棚から出したあと、「元に戻す」で登録と位置が戻る", async ({
    main,
  }) => {
    await main.openAuthorA();
    await main.file("a1.zip").click({ button: "right" });
    await main.menuItem("本棚から出す（読んだ位置も消えます）").click();
    const notice = undoNotice(main.page);
    await expect(notice).toContainText("「a1」を本棚から出しました");
    await expect(main.file("a1.zip").getByRole("img", { name: "本棚にある" })).toHaveCount(0);
    expect(await stored(main.page, "favoriteBook:b1")).toBeUndefined();

    await notice.getByRole("button", { name: "元に戻す" }).click();
    await expect(notice).toHaveCount(0);
    await expect(main.file("a1.zip").getByRole("img", { name: "本棚にある" })).toBeVisible();
    expect(await stored(main.page, "favoriteBook:b1")).toMatchObject({
      path: "/m/manga/作者A/a1.zip",
    });
    expect(await stored(main.page, "bookProgress:b1")).toMatchObject({
      position: { page: 27, pageCount: 196 },
    });
  });

  test("本棚で 2 冊を出したあと、「元に戻す」で 2 冊とも戻る。閉じたら戻らない", async ({
    main,
  }) => {
    const shelf = main.page.getByRole("list", { name: "本棚" });
    const items = shelf.getByRole("listitem");
    await expect(items).toHaveCount(2);
    await items.nth(0).getByRole("button").click();
    await items
      .nth(1)
      .getByRole("button")
      .click({ modifiers: ["Meta"] });
    await items.nth(0).click({ button: "right" });
    await main.menuItem("2 冊を本棚から出す（読んだ位置も消えます）").click();
    const notice = undoNotice(main.page);
    await expect(notice).toContainText("2 冊を本棚から出しました");
    await expect(items).toHaveCount(0);

    await notice.getByRole("button", { name: "元に戻す" }).click();
    await expect(items).toHaveCount(2);
    await expect(shelf).toContainText("28 / 196");
    await expect(shelf).toContainText("5 / 10");

    // もう一度出して、今度は閉じる（元に戻さずに確定する）
    await items.nth(0).getByRole("button").click();
    await items.nth(0).click({ button: "right" });
    await main.menuItem("本棚から出す（読んだ位置も消えます）").click();
    await expect(items).toHaveCount(1);
    await notice.getByRole("button", { name: "閉じる" }).click();
    await expect(notice).toHaveCount(0);
    await expect(items).toHaveCount(1);
  });

  test("ドラッグで移したあと、「元に戻す」で元のフォルダへ戻る", async ({ main }) => {
    await main.openAuthorA();
    await main.file("a5.pdf").dragTo(main.treeNode("作者B"));
    await expect(main.file("a5.pdf")).toHaveCount(0);
    const notice = undoNotice(main.page);
    await expect(notice).toContainText("「a5.pdf」を「作者B」へ移しました");

    await notice.getByRole("button", { name: "元に戻す" }).click();
    await expect(notice).toHaveCount(0);
    await expect(main.file("a5.pdf")).toBeVisible();
    expect(await main.folderContents("/m/manga/作者A")).toContain("a5.pdf");
    expect(await main.folderContents("/m/manga/作者B")).not.toContain("a5.pdf");
  });

  test("本棚の本を移して元に戻すと、登録も元の場所へ付き替わり、位置は残る", async ({ main }) => {
    await main.openAuthorA();
    await main.file("a1.zip").dragTo(main.treeNode("作者B"));
    await expect
      .poll(() => stored(main.page, "favoriteBook:b1"))
      .toMatchObject({ path: "/m/manga/作者B/a1.zip" });

    await undoNotice(main.page).getByRole("button", { name: "元に戻す" }).click();
    await expect
      .poll(() => stored(main.page, "favoriteBook:b1"))
      .toMatchObject({ path: "/m/manga/作者A/a1.zip" });
    expect(await stored(main.page, "bookProgress:b1")).toMatchObject({
      position: { page: 27, pageCount: 196 },
    });
  });

  test.describe("戻す先に同じ名前のファイルがあるとき", () => {
    test.use({ expectedConsoleError: /same name/ });

    test("戻さずにエラーを出す", async ({ main }) => {
      await main.openAuthorA();
      await main.file("a5.pdf").dragTo(main.treeNode("作者B"));
      await expect(undoNotice(main.page)).toBeVisible();
      // 移したあとに、元のフォルダへ同じ名前のファイルが置かれた
      const authorA = (await main.folderContents("/m/manga/作者A")) ?? [];
      await main.addFolder("/m/manga/作者A", [...authorA, "a5.pdf"]);

      await undoNotice(main.page).getByRole("button", { name: "元に戻す" }).click();
      await expect(main.alerts()).toContainText("元に戻せませんでした");
      expect(await main.folderContents("/m/manga/作者B")).toContain("a5.pdf");
    });
  });
});

test.describe("ビューワーで元に戻す", () => {
  const FILE = "/lib/v2.zip";
  const pages40 = pagesOf(Array.from({ length: 40 }, () => PORTRAIT));
  test.use({
    mockOptions: {
      tree: { "/lib": ["v1.zip", "v2.zip", "v3.zip", "sub/"], "/lib/sub": [] },
      viewerFile: FILE,
      archives: { [FILE]: pages40, "/lib/sub/v2.zip": pages40 },
      rawStore: { "favoriteBook:b1": book(FILE), "bookProgress:b1": progress(10, 40) },
    },
  });

  test("★ で本棚から出したあと、「元に戻す」で登録と位置が戻る", async ({ viewer }) => {
    await viewer.button("本棚から出す（読んだ位置も消えます）").click();
    const notice = undoNotice(viewer.page);
    await expect(notice).toContainText("「v2」を本棚から出しました");
    await expect(viewer.button("本棚に入れる")).toBeVisible();
    expect(await stored(viewer.page, "favoriteBook:b1")).toBeUndefined();

    await notice.getByRole("button", { name: "元に戻す" }).click();
    await expect(notice).toHaveCount(0);
    await expect(viewer.button("本棚から出す（読んだ位置も消えます）")).toBeVisible();
    expect(await stored(viewer.page, "favoriteBook:b1")).toMatchObject({ path: FILE });
    expect(await stored(viewer.page, "bookProgress:b1")).toMatchObject({
      position: { pageCount: 40 },
    });
  });

  test("移動パネルは押すと移ることを示し、移したあと「元に戻す」で元のフォルダへ戻る", async ({
    viewer,
  }) => {
    await viewer.button("ファイルを移動").click();
    await expect(viewer.page.locator(".subfolder-panel")).toContainText(
      "押すと、このファイルをそのフォルダへ移します",
    );
    const before = await viewer.position().textContent();
    await viewer.page.locator(".subfolder-panel__chip", { hasText: "sub" }).click();
    const notice = undoNotice(viewer.page);
    await expect(notice).toContainText("「v2.zip」を「sub」へ移しました");
    await expect.poll(() => viewer.folderContents("/lib/sub")).toContain("v2.zip");
    await expect.poll(() => viewer.imageSource()).toBe("/lib/sub/v2.zip");

    await notice.getByRole("button", { name: "元に戻す" }).click();
    await expect(notice).toHaveCount(0);
    await expect.poll(() => viewer.folderContents("/lib")).toContain("v2.zip");
    expect(await viewer.folderContents("/lib/sub")).not.toContain("v2.zip");
    await expect.poll(() => viewer.imageSource()).toBe(FILE);
    await expect(viewer.position()).toHaveText(before ?? "");
    expect(await stored(viewer.page, "favoriteBook:b1")).toMatchObject({ path: FILE });
  });
});
