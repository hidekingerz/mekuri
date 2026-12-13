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

const progress = (page: number, pageCount: number, readAt = now - DAY) => ({
  position: { page, pageCount, entry: null },
  finished: false,
  readAt,
});

test.describe("本棚に入れていない本の位置（ビューワー）", () => {
  const FILE = "/lib/v2.zip";
  const pages40 = pagesOf(Array.from({ length: 40 }, () => PORTRAIT));
  const base = {
    tree: { "/lib": ["v1.zip", "v2.zip", "v3.zip", "sub/"], "/lib/sub": [] },
    viewerFile: FILE,
    archives: { [FILE]: pages40, "/lib/sub/v2.zip": pages40 },
  };

  test.describe("前に読んだことがあるとき", () => {
    test.use({
      mockOptions: { ...base, rawStore: { [`readingPosition:${FILE}`]: progress(27, 40) } },
    });

    test("覚えた位置から開き、知らせを出す。本棚には入らない", async ({ viewer }) => {
      await expect(viewer.page.getByRole("status")).toContainText("28 ページから開きました");
      expect(await viewer.settledPages()).toContain(28);
      await expect(viewer.button("本棚に入れる")).toBeVisible();
    });

    test("★ で本棚に入れると、位置は本棚の本へ移る", async ({ viewer }) => {
      await expect(viewer.page.getByText("28 ページから開きました")).toBeVisible();
      await viewer.button("本棚に入れる").click();
      await expect(viewer.button("本棚から出す（読んだ位置も消えます）")).toBeVisible();
      await expect.poll(() => stored(viewer.page, `readingPosition:${FILE}`)).toBeUndefined();
      const keys = await viewer.page.evaluate(() =>
        Object.keys(
          (window as unknown as { __MOCK_STORE__: Record<string, unknown> }).__MOCK_STORE__,
        ).filter((k) => k.startsWith("bookProgress:")),
      );
      expect(keys).toHaveLength(1);
      expect(await stored(viewer.page, keys[0])).toMatchObject({
        position: { page: 27, pageCount: 40 },
      });
    });
  });

  test.describe("初めて開くとき", () => {
    test.use({ mockOptions: base });

    test("表紙から開き、ページを送ると位置を覚える", async ({ viewer }) => {
      await expect(viewer.position()).toHaveText("1 / 40");
      await expect(viewer.page.getByText("ページから開きました")).toHaveCount(0);
      await viewer.page.keyboard.press("Space");
      await viewer.page.keyboard.press("Space");
      await expect(viewer.position()).toHaveText("4–5 / 40");
      await expect
        .poll(() => stored(viewer.page, `readingPosition:${FILE}`))
        .toMatchObject({ position: { page: 3, pageCount: 40, entry: null }, finished: false });
    });

    test("移動パネルで動かすと、位置も新しい場所へ移る", async ({ viewer }) => {
      await viewer.page.keyboard.press("Space");
      await expect
        .poll(() => stored(viewer.page, `readingPosition:${FILE}`))
        .toMatchObject({ position: { page: 1 } });
      await viewer.button("ファイルを移動").click();
      await viewer.page.locator(".subfolder-panel__chip", { hasText: "sub" }).click();
      await expect
        .poll(() => stored(viewer.page, "readingPosition:/lib/sub/v2.zip"))
        .toMatchObject({ position: { page: 1 } });
      expect(await stored(viewer.page, `readingPosition:${FILE}`)).toBeUndefined();
    });
  });
});

test.describe("本棚に入れていない、ネストしたアーカイブ", () => {
  test.use({
    mockOptions: {
      tree: { "/lib": ["v2.zip", "v3.zip"] },
      viewerFile: "/lib/v2.zip",
      nested: { "/lib/v2.zip": ["inner/第1話.zip", "inner/第2話.zip"] },
    },
  });

  test("中身を読んでから戻ると、選択の画面を飛ばして、その中身の位置から開く", async ({
    viewer,
  }) => {
    await viewer.nestedItems().nth(1).click();
    await viewer.page.keyboard.press("Space");
    await expect.poll(() => viewer.title()).toBe("v2.zip [2–3/10] - mekuri");
    await viewer.page.keyboard.press("Alt+ArrowDown");
    await expect.poll(() => viewer.currentFile()).toBe("v3.zip");
    await viewer.page.keyboard.press("Alt+ArrowUp");
    await expect(viewer.page.getByRole("status")).toContainText("2 ページから開きました");
    await expect(viewer.nestedItems()).toHaveCount(0);
    await expect.poll(() => viewer.title()).toBe("v2.zip [2–3/10] - mekuri");
  });
});

test.describe("本棚に入れていない本の位置（メインウィンドウ）", () => {
  test.use({
    mockOptions: {
      rawStore: {
        "readingPosition:/m/manga/作者A/a2.zip": progress(5, 30),
        "readingPosition:/m/manga/作者A/a3.zip": progress(9, 30),
      },
    },
  });

  test("ドラッグで動かすと位置も移り、ゴミ箱へ移すと位置を忘れる", async ({ main }) => {
    await main.openAuthorA();
    await main.file("a2.zip").dragTo(main.treeNode("作者B"));
    await expect
      .poll(() => stored(main.page, "readingPosition:/m/manga/作者B/a2.zip"))
      .toMatchObject({ position: { page: 5 } });
    expect(await stored(main.page, "readingPosition:/m/manga/作者A/a2.zip")).toBeUndefined();

    await main.file("a3.zip").click();
    await main.page.keyboard.press("Delete");
    await main.confirmTrash();
    await expect(main.file("a3.zip")).toHaveCount(0);
    await expect
      .poll(() => stored(main.page, "readingPosition:/m/manga/作者A/a3.zip"))
      .toBeUndefined();
  });

  test("ファイル一覧で本棚に入れると、覚えていた位置を引き継ぐ", async ({ main }) => {
    await main.openAuthorA();
    await main.file("a2.zip").click({ button: "right" });
    await main.menuItem("本棚に入れる").click();
    await main.page.getByRole("button", { name: "本棚", exact: true }).click();
    await expect(main.page.getByRole("list", { name: "本棚" })).toContainText("6 / 30");
    expect(await stored(main.page, "readingPosition:/m/manga/作者A/a2.zip")).toBeUndefined();
  });
});
