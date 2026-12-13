import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, PORTRAIT, pagesOf, test } from "./helpers";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

/** settings.json のキーの値（モックの store から読む）。 */
function stored(page: Page, key: string): Promise<unknown> {
  return page.evaluate(
    (k) => (window as unknown as { __MOCK_STORE__: Record<string, unknown> }).__MOCK_STORE__[k],
    key,
  );
}

/** settings.json にある、本棚の本のキー（`favoriteBook:<id>`）の数。 */
function bookKeys(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Object.keys(
      (window as unknown as { __MOCK_STORE__: Record<string, unknown> }).__MOCK_STORE__,
    ).filter((k) => k.startsWith("favoriteBook:")),
  );
}

/** axe の違反のうち、重大度が serious 以上のもの。 */
async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

const book = (path: string, addedAt = now - DAY) => ({ path, addedAt });
const progress = (page: number, pageCount: number, readAt = now - DAY) => ({
  position: { page, pageCount, entry: null },
  finished: false,
  readAt,
});

test.describe("メインウィンドウの本棚", () => {
  test("ファイル一覧から登録すると、本棚に書名と表紙が出る", async ({ main }) => {
    await main.openAuthorA();
    await main.file("a1.zip").click({ button: "right" });
    await main.menuItem("本棚に入れる").click();
    await expect(main.file("a1.zip").getByRole("img", { name: "本棚にある" })).toBeVisible();

    await main.page.getByRole("button", { name: "本棚", exact: true }).click();
    const shelf = main.page.getByRole("list", { name: "本棚" });
    await expect(shelf).toContainText("a1");
    await expect(shelf.locator(".bookshelf__image")).toBeVisible();
    expect(await bookKeys(main.page)).toHaveLength(1);

    await main.page.getByRole("button", { name: "ファイル", exact: true }).click();
    await main.file("a1.zip").click({ button: "right" });
    await expect(main.menuItem("本棚から出す（読んだ位置も消えます）")).toBeVisible();
  });

  test("本が 1 冊も登録されていないときは、最近開いたフォルダから始まる", async ({ main }) => {
    await expect(main.page.getByRole("list", { name: "本棚" })).toHaveCount(0);
    await expect(main.page.getByRole("button", { name: "本棚", exact: true })).toHaveCount(0);
  });

  test.describe("登録済みの本があるとき", () => {
    test.use({
      mockOptions: {
        recentFolders: [
          {
            folder: "/m/manga/作者A/完結/シリーズX",
            file: "/m/manga/作者A/完結/シリーズX/x3.zip",
            openedAt: now - DAY,
          },
        ],
        rawStore: {
          "favoriteBook:b1": book("/m/manga/作者A/a1.zip", now - 3 * DAY),
          "bookProgress:b1": progress(27, 196, now - 2 * DAY),
          "favoriteBook:b2": book("/m/manga/作者A/gone.zip", now - 5 * DAY),
          "bookProgress:b2": progress(0, 20, now - 4 * DAY),
          "favoriteBook:b3": book("/m/manga/作者B/b1.zip", now - 6 * DAY),
          "bookProgress:b3": { position: progress(9, 10).position, finished: true, readAt: now },
        },
      },
    });

    test("何も選んでいない最初の画面に本棚が出て、位置・読了・見つかりませんを示す", async ({
      main,
    }) => {
      const shelf = main.page.getByRole("list", { name: "本棚" });
      await expect(shelf).toBeVisible();
      const items = shelf.getByRole("listitem");
      await expect(items).toHaveCount(3);
      // 最後に読んだ順
      await expect(items.nth(0)).toContainText("b1");
      await expect(items.nth(0)).toContainText("読了");
      await expect(items.nth(1)).toContainText("a1");
      await expect(items.nth(1)).toContainText("28 / 196");
      await expect(items.nth(2)).toContainText("gone");
      await expect(items.nth(2)).toContainText("見つかりません");
      expect(await seriousViolations(main.page)).toEqual([]);
    });

    test("最小のウィンドウ（600×400）でも、見出しのボタンがファイル一覧の列に収まる", async ({
      main,
    }) => {
      // tauri.conf.json のメインウィンドウの minWidth / minHeight
      await main.page.setViewportSize({ width: 600, height: 400 });
      const column = main.page.locator(".file-list");
      const header = column.locator(".file-list__header").first();
      const inColumn = async (name: string) => {
        const col = await column.boundingBox();
        const button = await header.getByRole("button", { name, exact: true }).boundingBox();
        expect(col && button).toBeTruthy();
        if (!col || !button) return;
        expect(button.x).toBeGreaterThanOrEqual(col.x);
        expect(button.x + button.width).toBeLessThanOrEqual(col.x + col.width);
      };
      await expect(main.page.getByRole("list", { name: "本棚" })).toBeVisible();
      await inColumn("本棚");
      await inColumn("最近");
      expect(await header.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

      // フォルダを開いたときの見出し（ファイル・本棚・最近・並び順）も同じ
      await main.openAuthorA();
      await inColumn("ファイル");
      await inColumn("本棚");
      await inColumn("最近");
      expect(await header.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

      // 「最近」を押すと、ファイル一覧の位置に最近開いたフォルダが出て、見出しのボタンは列に収まったまま
      await header.getByRole("button", { name: "最近", exact: true }).click();
      await expect(column.locator(".file-list__recent")).toBeVisible();
      await inColumn("ファイル");
      await inColumn("最近");
    });

    test("お気に入りのフォルダを選ぶまではツリーの列を出さず、最小のウィンドウでも表紙が 2 冊以上横に並ぶ", async ({
      main,
    }) => {
      await main.page.setViewportSize({ width: 600, height: 400 });
      await expect(main.page.locator(".bookshelf__grid")).toBeVisible();
      await expect(main.page.locator(".app__tree-column")).toHaveCount(0);
      await expect(main.page.locator(".app__resize-handle")).toHaveCount(0);
      const covers = main.page.locator(".bookshelf__cover");
      await expect.poll(() => covers.count()).toBeGreaterThanOrEqual(2);
      const [first, second] = [
        await covers.nth(0).boundingBox(),
        await covers.nth(1).boundingBox(),
      ];
      expect(first && second).toBeTruthy();
      if (first && second) expect(second.y).toBe(first.y);

      // お気に入りを選ぶと、ツリーの列が出る
      await main.favorite("manga").click();
      await expect(main.page.locator(".app__tree-column")).toBeVisible();
      await expect(main.page.locator(".app__resize-handle")).toBeVisible();
    });

    test("ビューワーで読み進めたあと、メインウィンドウに戻ると本棚の位置が新しくなる", async ({
      main,
    }) => {
      const shelf = main.page.getByRole("list", { name: "本棚" });
      await expect(shelf).toContainText("28 / 196");
      // ビューワーでのページ送り（変更の知らせは送らない）の代わりに、保存した値だけを変える
      await main.page.evaluate(
        (p) => {
          (window as unknown as { __MOCK_STORE__: Record<string, unknown> }).__MOCK_STORE__[
            "bookProgress:b1"
          ] = p;
        },
        progress(99, 196, Date.now()),
      );
      await expect(shelf).toContainText("28 / 196");
      await main.page.evaluate(() =>
        (window as unknown as { __MOCK_EMIT__: (e: string, p: unknown) => void }).__MOCK_EMIT__(
          "tauri://focus",
          null,
        ),
      );
      await expect(shelf).toContainText("100 / 196");
    });

    test("フォルダ表示中、ファイル・本棚・最近はどれか 1 つだけを出し、押しているボタンで分かる", async ({
      main,
    }) => {
      await main.openAuthorA();
      const shelf = main.page.getByRole("list", { name: "本棚" });
      const recent = main.page.locator(".file-list__recent");
      const button = (name: string) => main.page.getByRole("button", { name, exact: true });
      await expect(button("ファイル")).toHaveAttribute("aria-pressed", "true");

      await button("本棚").click();
      await expect(shelf).toBeVisible();
      await expect(button("本棚")).toHaveAttribute("aria-pressed", "true");
      await expect(button("ファイル")).toHaveAttribute("aria-pressed", "false");

      await button("最近").click();
      await expect(recent).toBeVisible();
      await expect(shelf).toHaveCount(0);
      await expect(main.file("a1.zip")).toHaveCount(0);

      await button("ファイル").click();
      await expect(main.file("a1.zip")).toBeVisible();
      await expect(shelf).toHaveCount(0);
      await expect(recent).toHaveCount(0);
    });

    test("見つからない本は、メニューから外せる", async ({ main }) => {
      const shelf = main.page.getByRole("list", { name: "本棚" });
      await shelf.getByRole("listitem").filter({ hasText: "gone" }).click({ button: "right" });
      await expect(main.menuItem("場所を選び直す")).toBeVisible();
      await main.menuItem("本棚から出す（読んだ位置も消えます）").click();
      await expect(shelf.getByRole("listitem")).toHaveCount(2);
      await expect(shelf).not.toContainText("gone");
      expect(await stored(main.page, "favoriteBook:b2")).toBeUndefined();
      expect(await stored(main.page, "bookProgress:b2")).toBeUndefined();
    });

    test("見つからない本を開こうとすると、見つからないと知らせ、そこから外せる", async ({
      main,
    }) => {
      const shelf = main.page.getByRole("list", { name: "本棚" });
      await shelf.getByRole("button", { name: /gone/ }).dblclick();
      const alert = main.alerts().filter({ hasText: "見つかりません" });
      await expect(alert).toContainText("「gone」が見つかりません");
      expect(await main.openedViewers()).toHaveLength(0);
      expect(await seriousViolations(main.page)).toEqual([]);

      await alert.getByRole("button", { name: "本棚から出す" }).click();
      await expect(alert).toHaveCount(0);
      await expect(shelf).not.toContainText("gone");
    });

    test("見つかる本のメニューには「場所を選び直す」が出ない", async ({ main }) => {
      const shelf = main.page.getByRole("list", { name: "本棚" });
      await shelf.getByRole("listitem").filter({ hasText: "28 / 196" }).click({ button: "right" });
      await expect(main.menuItem("本棚から出す（読んだ位置も消えます）")).toBeVisible();
      await expect(main.menuItem("場所を選び直す")).toHaveCount(0);
    });

    test("表紙を押すと選ぶだけで、ダブルクリックでビューワーで開く", async ({ main }) => {
      const cover = main.page.getByRole("button", { name: /28 \/ 196/ });
      await cover.click();
      await expect(cover).toHaveAttribute("aria-pressed", "true");
      expect(await main.openedViewers()).toHaveLength(0);
      await cover.dblclick();
      await expect.poll(() => main.openedViewers()).toHaveLength(1);
      expect((await main.openedViewers())[0].name).toBe("a1.zip");
    });

    test("⌘ クリックで選んだ 2 冊を、メニューからまとめて外せる", async ({ main }) => {
      const shelf = main.page.getByRole("list", { name: "本棚" });
      const items = shelf.getByRole("listitem");
      await items.filter({ hasText: "28 / 196" }).getByRole("button").click();
      await items
        .filter({ hasText: "読了" })
        .getByRole("button")
        .click({ modifiers: ["Meta"] });
      await expect(shelf.getByRole("button", { pressed: true })).toHaveCount(2);
      expect(await seriousViolations(main.page)).toEqual([]);

      await items.filter({ hasText: "読了" }).click({ button: "right" });
      await expect(main.menuItem("場所を選び直す")).toHaveCount(0);
      await main.menuItem("2 冊を本棚から出す（読んだ位置も消えます）").click();
      await expect(items).toHaveCount(1);
      await expect(shelf).toContainText("gone");
      expect(await bookKeys(main.page)).toEqual(["favoriteBook:b2"]);
      expect(await stored(main.page, "bookProgress:b1")).toBeUndefined();
      expect(await stored(main.page, "bookProgress:b3")).toBeUndefined();
    });

    test("ファイルをドラッグで移すと、登録は新しい場所に付き替わり、位置も残る", async ({
      main,
    }) => {
      await main.openAuthorA();
      await main.file("a1.zip").dragTo(main.treeNode("作者B"));
      await expect(main.file("a1.zip")).toHaveCount(0);
      expect(await main.folderContents("/m/manga/作者B")).toContain("a1.zip");

      await main.page.getByRole("button", { name: "本棚", exact: true }).click();
      const moved = main.page
        .getByRole("list", { name: "本棚" })
        .getByRole("listitem")
        .filter({ hasText: "28 / 196" });
      await expect(moved).toBeVisible();
      await expect(moved).not.toContainText("見つかりません");
      expect(await stored(main.page, "favoriteBook:b1")).toMatchObject({
        path: "/m/manga/作者B/a1.zip",
      });
      expect(await stored(main.page, "bookProgress:b1")).toMatchObject({
        position: { page: 27, pageCount: 196 },
      });
    });

    test("登録済みのファイルをゴミ箱へ移すと、確認に一文が出て、本棚から消える", async ({
      main,
    }) => {
      await main.openAuthorA();
      await main.file("a1.zip").click();
      await main.page.keyboard.press("Delete");
      await expect(main.dialog()).toContainText("本棚から 1 冊を出します");
      await main.confirmTrash();
      await expect(main.file("a1.zip")).toHaveCount(0);

      await main.page.getByRole("button", { name: "本棚", exact: true }).click();
      const shelf = main.page.getByRole("list", { name: "本棚" });
      await expect(shelf.getByRole("listitem")).toHaveCount(2);
      await expect(shelf).not.toContainText("28 / 196");
      expect(await stored(main.page, "favoriteBook:b1")).toBeUndefined();
      expect(await stored(main.page, "bookProgress:b1")).toBeUndefined();
    });

    test("登録していないファイルの確認には、その一文が出ない", async ({ main }) => {
      await main.openAuthorA();
      await main.file("a2.zip").click();
      await main.page.keyboard.press("Delete");
      await expect(main.dialog()).toBeVisible();
      await expect(main.dialog()).not.toContainText("本棚");
    });
  });
});

test.describe("ビューワーで続きから読む", () => {
  const FILE = "/lib/v2.zip";
  const TREE = { "/lib": ["v1.zip", "v2.zip", "v3.zip", "sub/"], "/lib/sub": [] };
  const pages40 = pagesOf(Array.from({ length: 40 }, () => PORTRAIT));
  const base = {
    tree: TREE,
    viewerFile: FILE,
    archives: { [FILE]: pages40, "/lib/sub/v2.zip": pages40 },
  };

  test.describe("位置が保存されているとき", () => {
    test.use({
      mockOptions: {
        ...base,
        rawStore: {
          "favoriteBook:b1": book(FILE),
          "bookProgress:b1": progress(27, 40),
        },
      },
    });

    test("保存したページから開き、知らせを出す。「最初から読む」で 1 ページ目へ", async ({
      viewer,
    }) => {
      await expect(viewer.notice()).toHaveCount(0);
      const resume = viewer.page.getByRole("status").filter({ hasText: "ページから開きました" });
      await expect(resume).toContainText("28 ページから開きました");
      // 知らせとフッターの位置は、同じページ単位で示す
      await expect(viewer.position()).toHaveText("28–29 / 40");
      await expect.poll(() => viewer.title()).toMatch(/^v2\.zip \[\d+(–\d+)?\/40\] - mekuri$/);
      expect(await viewer.settledPages()).toContain(28);
      expect(await seriousViolations(viewer.page)).toEqual([]);

      await resume.getByRole("button", { name: "最初から読む" }).click();
      await expect(resume).toHaveCount(0);
      await expect(viewer.position()).toHaveText("1 / 40");
      expect(await viewer.settledPages()).toEqual([1]);
      await expect.poll(() => viewer.title()).toBe("v2.zip [1/40] - mekuri");
    });

    test("ページを送ると、位置が保存される", async ({ viewer }) => {
      await expect(viewer.page.getByText("28 ページから開きました")).toBeVisible();
      await viewer.page.keyboard.press("Home");
      await viewer.page.keyboard.press("Space");
      await expect(viewer.position()).toHaveText("2–3 / 40");
      await expect
        .poll(async () => (await stored(viewer.page, "bookProgress:b1")) as { position: unknown })
        .toMatchObject({ position: { page: 1, pageCount: 40, entry: null }, finished: false });
    });
  });

  test.describe("読了の本", () => {
    test.use({
      mockOptions: {
        ...base,
        rawStore: {
          "favoriteBook:b1": book(FILE),
          "bookProgress:b1": { position: progress(39, 40).position, finished: true, readAt: now },
        },
      },
    });

    test("表紙から開き、知らせは出さない", async ({ viewer }) => {
      await expect(viewer.position()).toHaveText("1 / 40");
      await expect(viewer.page.getByText("ページから開きました")).toHaveCount(0);
    });
  });

  test.describe("最後の見開きまで読む", () => {
    test.use({
      mockOptions: {
        ...base,
        rawStore: { "favoriteBook:b1": book(FILE), "bookProgress:b1": progress(10, 40) },
      },
    });

    test("読了になり、次に開くときは表紙から始まる", async ({ viewer }) => {
      await expect(viewer.page.getByText("11 ページから開きました")).toBeVisible();
      await viewer.page.keyboard.press("End");
      await expect(viewer.position()).toHaveText("40 / 40");
      await expect
        .poll(async () => (await stored(viewer.page, "bookProgress:b1")) as { finished: boolean })
        .toMatchObject({ finished: true });

      // 前後のファイルへ移って戻る。読了の本は表紙から開く
      await viewer.page.keyboard.press("Alt+ArrowDown");
      await expect.poll(() => viewer.currentFile()).toBe("v3.zip");
      await viewer.page.keyboard.press("Alt+ArrowUp");
      await expect.poll(() => viewer.currentFile()).toBe("v2.zip");
      await expect(viewer.position()).toHaveText("1 / 40");
      await expect(viewer.page.getByText("ページから開きました")).toHaveCount(0);
    });
  });

  test.describe("登録していない本", () => {
    test.use({ mockOptions: base });

    test("★ で登録すると、そのページが保存される。もう一度押すと外れる", async ({ viewer }) => {
      await viewer.page.keyboard.press("Space");
      await viewer.page.keyboard.press("Space");
      await expect(viewer.position()).toHaveText("4–5 / 40");
      await expect(viewer.page.getByText("ページから開きました")).toHaveCount(0);

      await viewer.button("本棚に入れる").click();
      // 押すと何が起きるかを名前で示す（押した状態の切り替えボタンにはしない）
      const remove = viewer.button("本棚から出す（読んだ位置も消えます）");
      await expect(remove).toBeVisible();
      await expect(remove).not.toHaveAttribute("aria-pressed");
      await expect(remove).toHaveAttribute("title", "本棚から出す（読んだ位置も消えます）");
      await expect.poll(() => bookKeys(viewer.page)).toHaveLength(1);
      const [key] = await bookKeys(viewer.page);
      const id = key.slice("favoriteBook:".length);
      expect(await stored(viewer.page, key)).toMatchObject({ path: FILE });
      await expect
        .poll(() => stored(viewer.page, `bookProgress:${id}`))
        .toMatchObject({ position: { page: 3, pageCount: 40 }, finished: false });

      await viewer.button("本棚から出す（読んだ位置も消えます）").click();
      await expect.poll(() => bookKeys(viewer.page)).toHaveLength(0);
      expect(await stored(viewer.page, `bookProgress:${id}`)).toBeUndefined();
    });

    test.describe("登録を保存できないとき", () => {
      test.use({
        mockOptions: { ...base, fail: { "plugin:store|set": "disk full" } },
        expectedConsoleError: /disk full/,
      });

      test("★ を押すと、失敗をバナーで知らせ、閉じられる", async ({ viewer }) => {
        await viewer.button("本棚に入れる").click();
        const banner = viewer.page
          .getByRole("alert")
          .filter({ hasText: "本棚を更新できませんでした" });
        await expect(banner).toContainText("本棚を更新できませんでした: disk full");
        await expect(viewer.button("本棚に入れる")).toBeVisible();
        await banner.getByRole("button", { name: "閉じる" }).click();
        await expect(banner).toHaveCount(0);
      });
    });

    test("右クリックのメニューにも、登録と解除の項目が出る", async ({ viewer }) => {
      const menu = await viewer.openMenu();
      expect(menu.some((item) => item.text === "本棚に入れる")).toBe(true);
      await viewer.chooseMenu("本棚に入れる");
      await expect.poll(() => bookKeys(viewer.page)).toHaveLength(1);
      const after = await viewer.openMenu();
      expect(after.some((item) => item.text === "本棚から出す（読んだ位置も消えます）")).toBe(true);
    });
  });

  test.describe("登録済みの本をビューワーから動かす・消す", () => {
    test.use({
      mockOptions: {
        ...base,
        rawStore: { "favoriteBook:b1": book(FILE), "bookProgress:b1": progress(10, 40) },
      },
    });

    test("移動パネルで動かすと、登録は新しい場所に付き替わる", async ({ viewer }) => {
      await viewer.button("ファイルを移動").click();
      await viewer.page.locator(".subfolder-panel__chip", { hasText: "sub" }).click();
      await expect
        .poll(() => stored(viewer.page, "favoriteBook:b1"))
        .toMatchObject({
          path: "/lib/sub/v2.zip",
        });
      expect(await stored(viewer.page, "bookProgress:b1")).toMatchObject({
        position: { page: 9, pageCount: 40 },
      });
      // 移動を知らせる前に付け替える（知らせを受けた本棚が「見つかりません」を出さないように）
      const order = await viewer.page.evaluate(() => {
        const calls = (
          window as unknown as {
            __MOCK_CALLS__: { cmd: string; args: { key?: string; event?: string } }[];
          }
        ).__MOCK_CALLS__;
        return {
          relocated: calls.findIndex(
            (c) => c.cmd === "plugin:store|set" && c.args.key === "favoriteBook:b1",
          ),
          notified: calls.findIndex(
            (c) => c.cmd === "plugin:event|emit" && c.args.event === "file-moved",
          ),
        };
      });
      expect(order.relocated).toBeGreaterThanOrEqual(0);
      expect(order.relocated).toBeLessThan(order.notified);
    });

    test("ゴミ箱へ移す確認に一文が出て、移すと登録が外れる", async ({ viewer }) => {
      await viewer.page.keyboard.press("Delete");
      await expect(viewer.dialog()).toContainText("本棚から 1 冊を出します");
      await viewer.confirmTrash();
      await expect.poll(() => stored(viewer.page, "favoriteBook:b1")).toBeUndefined();
      expect(await stored(viewer.page, "bookProgress:b1")).toBeUndefined();
    });
  });
});
