import type { Page } from "@playwright/test";
import { expect, openWithMock, test } from "./helpers";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

test.use({
  mockOptions: {
    recentFolders: [
      {
        folder: "/m/manga/作者A/完結/シリーズX",
        file: "/m/manga/作者A/完結/シリーズX/x3.zip",
        openedAt: now - DAY,
      },
      {
        folder: "/m/manga/消えたフォルダ",
        file: "/m/manga/消えたフォルダ/a.zip",
        openedAt: now - 2 * DAY,
      },
      { folder: "/m/mag/月刊Y", file: "/m/mag/月刊Y/y2.pdf", openedAt: now - 3 * DAY },
      { folder: "/elsewhere/Z", file: "/elsewhere/Z/z.zip", openedAt: now - 4 * DAY },
    ],
  },
});

test.describe("最近開いたフォルダ", () => {
  test("何も選んでいないときに一覧を出し、無いフォルダとお気に入りの外は出さない", async ({
    main,
  }) => {
    const names = main.page.locator(".recent-folders__name");
    await expect(names).toHaveText(["シリーズX", "月刊Y"]);
    const first = main.page.locator(".recent-folders__item").first();
    await expect(first).toContainText("x3.zip を開いていました");
    await expect(first).toContainText("manga › 作者A › 完結 › シリーズX");
    await expect(first.locator(".recent-folders__when")).toHaveText("昨日");
    await expect(
      main.page.getByText("お気に入りやフォルダを選ぶと、ここにファイルの一覧が出ます"),
    ).toBeVisible();
  });

  test("選ぶと、そのお気に入りに切り替わり、ツリーが開いて中身が出る", async ({ main }) => {
    await main.page.locator(".recent-folders__item").first().click();
    await expect(main.favorite("manga")).toHaveClass(/favorites-sidebar__item--selected/);
    await expect(main.selectedTreeNodes()).toHaveText(["シリーズX"]);
    await expect(main.fileNames()).toHaveText(["x1.zip", "x2.zip", "x3.zip"]);
  });

  test("フォルダの表示中は「最近」でファイル一覧の位置に出し、選ぶとそのフォルダを開く", async ({
    main,
  }) => {
    await main.page.locator(".recent-folders__item").first().click();
    await expect(main.file("x1.zip")).toBeVisible();
    const button = main.page.getByRole("button", { name: "最近", exact: true });
    const recent = main.page.locator(".file-list__recent");

    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    // 表示中のフォルダ（シリーズX）は出さない
    await expect(recent.locator(".recent-folders__name")).toHaveText(["月刊Y"]);
    await expect(main.file("x1.zip")).toHaveCount(0);

    await main.page.getByRole("button", { name: "ファイル", exact: true }).click();
    await expect(main.file("x1.zip")).toBeVisible();

    await button.click();
    await recent.locator(".recent-folders__item").click();
    await expect(recent).toHaveCount(0);
    await expect(main.selectedTreeNodes()).toHaveText(["月刊Y"]);
    await expect(main.page.getByRole("button", { name: "ファイル", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});

type Recorded = { folder: string; file: string; openedAt: number };
type MockWindow = {
  __MOCK_STORE__: { recentFolders: Recorded[] };
  __MOCK_CALLS__: { cmd: string; args: Record<string, unknown> }[];
  __MOCK_EMIT__: (event: string) => void;
};

/** そのページ（ウィンドウ）が、開いたことの記録を頼んだ呼び出し */
const recordCalls = (target: Page) =>
  target.evaluate(() =>
    (window as unknown as MockWindow).__MOCK_CALLS__
      .filter((call) => call.cmd === "record_recent_folder")
      .map((call) => call.args),
  );

const savedList = (target: Page) =>
  target.evaluate(() => (window as unknown as MockWindow).__MOCK_STORE__.recentFolders);

test.describe("ビューワーで開いたときの記録", () => {
  test.use({ mockOptions: { recentFolders: [] } });

  test("開いたファイルのフォルダを記録し、メインウィンドウでの移動では記録しない", async ({
    main,
    page,
    context,
  }) => {
    await main.favorite("mag").click();
    await main.treeNode("月刊Y").click();
    await expect(main.file("y1.pdf")).toBeVisible();

    const viewer = await context.newPage();
    await openWithMock(
      viewer,
      `/viewer.html?archive=${encodeURIComponent("/m/manga/作者B/b1.zip")}`,
      { recentFolders: [] },
      "viewer-1",
    );
    await expect
      .poll(() => recordCalls(viewer))
      .toMatchObject([{ folder: "/m/manga/作者B", file: "/m/manga/作者B/b1.zip" }]);
    expect(await savedList(viewer)).toMatchObject([
      { folder: "/m/manga/作者B", file: "/m/manga/作者B/b1.zip" },
    ]);
    // 記録を伝えるのは Rust のコマンドだけで、ウィンドウは一覧を書かない
    expect(
      await viewer.evaluate(() =>
        (window as unknown as MockWindow).__MOCK_CALLS__.filter(
          (call) => call.cmd === "plugin:store|set" && call.args.key === "recentFolders",
        ),
      ),
    ).toEqual([]);
    await viewer.close();

    await main.treeNode("月刊Y").click();
    await expect(page).toHaveURL(/index\.html/);
    expect(await recordCalls(page)).toEqual([]);
    expect(await savedList(page)).toEqual([]);
  });
});

test.describe("ビューワーが記録したあとのメインウィンドウ", () => {
  test.use({ mockOptions: { recentFolders: [] } });

  test("知らせを受けて一覧を読み直し、記録されたフォルダを出す", async ({ main, page }) => {
    const items = page.getByRole("button", { name: /を開いていました/ });
    await expect(page.getByRole("button", { name: "フォルダを追加" }).first()).toBeVisible();
    await expect(items).toHaveCount(0);

    await page.evaluate((openedAt) => {
      const w = window as unknown as MockWindow;
      w.__MOCK_STORE__.recentFolders = [
        { folder: "/m/manga/作者B", file: "/m/manga/作者B/b1.zip", openedAt },
      ];
      w.__MOCK_EMIT__("recent-folders-changed");
    }, now);

    await expect(items).toHaveCount(1);
    await expect(items).toContainText("作者B");
    await expect(items).toContainText("b1.zip を開いていました");
    await expect(main.favorite("manga")).toBeVisible();
  });
});
