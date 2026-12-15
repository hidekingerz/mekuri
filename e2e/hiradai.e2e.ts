import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, MainWindow, openWithMock, test } from "./helpers";
import { PORTRAIT_PT, pdfOf } from "./pdf-fixtures";

/** 既定の木の /m/manga の下にある本の数（作者A 5・完結 4・連載中 2・作者B 2） */
const MANGA_BOOKS = 13;

/** 縮小版を作れるよう、既定の木の PDF に中身を置く（無いと読めずにコンソールにエラーが出る） */
const PDFS = {
  "/m/manga/作者A/a5.pdf": pdfOf([PORTRAIT_PT]),
  "/m/mag/m1.pdf": pdfOf([PORTRAIT_PT]),
};

/** 既定のお気に入りの先頭（/m/manga）だけを平台の候補にし、開いた記録のない本を探す */
const UNOPENED = { hiradaiCondition: { kind: "unopened" }, hiradaiFolders: ["/m/manga"] };

/** 今から n か月と 1 日前（UTC の暦で数える） */
function monthsAgo(n: number): number {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - n);
  return d.getTime() - 24 * 60 * 60 * 1000;
}

/** axe の違反のうち、重大度が serious 以上のもの（a11y.e2e.ts と同じ）。 */
async function seriousViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

const hiradai = (page: Page) => page.getByRole("region", { name: "平台" });
const shelf = (page: Page) => page.getByRole("list", { name: "平台", exact: true });
const books = (page: Page) => shelf(page).locator(".hiradai__book");

test.describe("ホームの平台", () => {
  test.describe("開いた記録のない本", () => {
    test.use({ mockOptions: { pdfs: PDFS, rawStore: UNOPENED } });

    test("shows hiradai with unrecorded books on home", async ({ main }) => {
      const page = main.page;
      await expect(hiradai(page)).toBeVisible();
      await expect(page.getByLabel("平台の対象")).toHaveValue("/m/manga");
      await expect(page.getByLabel("探す条件")).toHaveValue("unopened");
      // 本は collect_books の応答と列の幅を待ってから出るので、出るまで待ってから数える
      await expect(books(page).first()).toBeVisible();
      const count = await books(page).count();
      expect(count).toBeGreaterThanOrEqual(3);
      expect(count).toBeLessThanOrEqual(8);
      for (let i = 0; i < count; i++) {
        await expect(books(page).nth(i).locator(".hiradai__obi")).toHaveText("開いた記録なし");
      }
      // 書名は DOM では表紙より前にあるが、見た目は表紙の下に出る
      const cover = await books(page).first().locator(".hiradai__cover").boundingBox();
      const title = await books(page).first().locator(".hiradai__title").boundingBox();
      expect(cover && title && title.y >= cover.y + cover.height).toBe(true);
      // 見えている本の縮小版が作られ、保存される
      await expect(shelf(page).locator("img.hiradai__image").first()).toBeVisible();
      expect((await main.calls("save_thumb")).length).toBeGreaterThan(0);
    });

    test("reshuffle keeps the count", async ({ main }) => {
      const page = main.page;
      await expect(books(page).first()).toBeVisible();
      const count = await books(page).count();
      const before = (await main.calls("collect_books")).length;
      for (let i = 0; i < 3; i++) {
        await page.getByRole("button", { name: "入れ替える" }).click();
        await expect(books(page)).toHaveCount(count);
      }
      // 入れ替えるときは、たどり直さない
      expect((await main.calls("collect_books")).length).toBe(before);
    });

    test("Enter opens a hiradai book in the viewer", async ({ main }) => {
      const page = main.page;
      const first = books(page).first();
      await expect(first).toBeVisible();
      const path = await first.getAttribute("data-path");
      await first.click();
      await page.keyboard.press("Enter");
      await expect
        .poll(() =>
          page.evaluate(
            () => (window as unknown as { __MOCK_WINDOWS__: string[] }).__MOCK_WINDOWS__.length,
          ),
        )
        .toBe(2);
      expect((await main.openedViewers()).map((v) => v.name)).toEqual([path?.split("/").pop()]);
    });

    test("fits three books at 600px", async ({ main }) => {
      const page = main.page;
      // tauri.conf.json のメインウィンドウの minWidth
      await page.setViewportSize({ width: 600, height: 400 });
      await page.getByRole("button", { name: "入れ替える" }).click();
      await expect(books(page)).toHaveCount(3);
      const column = await page.locator(".file-list").boundingBox();
      const section = await hiradai(page).boundingBox();
      const last = await books(page).last().boundingBox();
      expect(column && section && last).toBeTruthy();
      if (!column || !section || !last) return;
      expect(section.x + section.width).toBeLessThanOrEqual(column.x + column.width);
      expect(last.x + last.width).toBeLessThanOrEqual(column.x + column.width);
    });

    test("shows covers at full width when the column fits more than three books", async ({
      main,
    }) => {
      const page = main.page;
      await expect(books(page).first()).toBeVisible();
      // 列の幅の端数を変えて、平台の左右の余白を引かずに冊数を数えると表紙が縮む幅を含める
      for (let width = 900; width <= 1156; width += 32) {
        await page.setViewportSize({ width, height: 600 });
        // 幅が変わっても選び直さないので、入れ替えて今の冊数で選ばせる
        await page.getByRole("button", { name: "入れ替える" }).click();
        const grid = await shelf(page).boundingBox();
        expect(grid).toBeTruthy();
        if (!grid) return;
        const expected = Math.min(Math.floor((grid.width + 16) / 128), 8);
        await expect(books(page)).toHaveCount(Math.max(expected, 3));
        const first = await books(page).first().boundingBox();
        expect(first?.width, `viewport ${width}`).toBeGreaterThanOrEqual(111.5);
      }
    });

    test("home with hiradai passes axe", async ({ main }) => {
      const page = main.page;
      await expect(shelf(page).locator("img.hiradai__image").first()).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);

      await page.getByRole("button", { name: /^全部見る/ }).click();
      await expect(page.getByRole("list", { name: "平台の本すべて" })).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);
    });
  });

  test.describe("本棚に本があるとき", () => {
    test.use({
      mockOptions: {
        pdfs: PDFS,
        rawStore: {
          ...UNOPENED,
          "favoriteBook:b1": { path: "/m/manga/作者B/b1.zip", addedAt: Date.now() },
        },
      },
    });

    test("show all lists all 13 books and back returns to the bookshelf", async ({ main }) => {
      const page = main.page;
      const bookshelf = page.getByRole("list", { name: "本棚", exact: true });
      await expect(bookshelf).toBeVisible();
      await page.getByRole("button", { name: `全部見る（${MANGA_BOOKS} 冊）` }).click();
      const all = page.getByRole("list", { name: "平台の本すべて" });
      await expect(all.locator(".hiradai__book")).toHaveCount(MANGA_BOOKS);
      // 全部見るあいだは、本棚・最近の代わりに出す
      await expect(shelf(page)).toHaveCount(0);
      await expect(bookshelf).toHaveCount(0);

      await page.getByRole("button", { name: "戻る" }).click();
      await expect(all).toHaveCount(0);
      await expect(shelf(page)).toBeVisible();
      await expect(bookshelf).toBeVisible();
      await expect(
        page.getByRole("button", { name: `全部見る（${MANGA_BOOKS} 冊）` }),
      ).toBeFocused();
    });
  });

  test.describe("しばらく開いていない本", () => {
    test.use({
      mockOptions: {
        pdfs: PDFS,
        rawStore: {
          hiradaiCondition: { kind: "stale", months: 3 },
          hiradaiFolders: ["/m/manga"],
          "lastOpened:/m/manga/作者B/b1.zip": monthsAgo(4),
          "lastOpened:/m/manga/作者B/b2.zip": Date.now() - 24 * 60 * 60 * 1000,
        },
      },
    });

    test("stale condition shows unrecorded and long-ago books, not recent ones", async ({
      main,
    }) => {
      const page = main.page;
      await expect(page.getByLabel("探す条件")).toHaveValue("stale-3");
      await expect(books(page).first()).toBeVisible();
      // 最近開いた b2 だけが外れる
      await page.getByRole("button", { name: `全部見る（${MANGA_BOOKS - 1} 冊）` }).click();
      const list = page.getByRole("list", { name: "平台の本すべて" });
      const all = list.locator(".hiradai__book");
      await expect(all).toHaveCount(MANGA_BOOKS - 1);
      await expect(list.locator('[data-path="/m/manga/作者B/b2.zip"]')).toHaveCount(0);
      const b1 = list.locator('[data-path="/m/manga/作者B/b1.zip"]');
      await expect(b1.locator(".hiradai__obi")).toHaveText("4 か月ぶり");
      await expect(all.locator(".hiradai__obi", { hasText: "開いた記録なし" })).toHaveCount(
        MANGA_BOOKS - 2,
      );
    });
  });

  test.describe("平台の設定と関係のないフォルダやお気に入りを外すとき", () => {
    test.use({
      mockOptions: {
        pdfs: PDFS,
        rawStore: { ...UNOPENED, hiradaiFolders: ["/m/manga", "/m/mag"] },
      },
    });

    /** collect_books が n 回になるのを待ち、少し置いても増えないことを確かめる */
    async function expectCollectCalls(main: MainWindow, n: number) {
      await expect.poll(async () => (await main.calls("collect_books")).length).toBe(n);
      await main.page.waitForTimeout(300);
      expect((await main.calls("collect_books")).length).toBe(n);
    }

    test("trashing a folder walks once and does not pick again", async ({ main }) => {
      await expect(books(main.page).first()).toBeVisible();
      const collected = (await main.calls("collect_books")).length;
      await main.favorite("manga").click();
      await main.askToTrashFolder("作者B");
      await main.confirmTrash();
      await expect(main.treeNode("作者B")).toHaveCount(0);
      // 平台の指定は変わらないので読み直さない（選び直さない）。消えた本はファイルの変化による集め直しで外す
      await expectCollectCalls(main, collected + 1);
    });

    test("removing another favorite reloads the hiradai once", async ({ main }) => {
      const page = main.page;
      await expect(books(page).first()).toBeVisible();
      const collected = (await main.calls("collect_books")).length;
      await main.favorite("mag").click({ button: "right" });
      await main.menuItem("お気に入りから削除").click();
      await expect(main.favorite("mag")).toHaveCount(0);
      await expect(page.getByLabel("平台の対象").locator("option")).toHaveText(["manga"]);
      await expectCollectCalls(main, collected + 1);
    });
  });

  test("no hiradai without favorites", async ({ page }) => {
    // main のフィクスチャはお気に入りが出るまで待つので、ここでは直接開く
    await openWithMock(page, "/index.html", { favorites: [], recentFolders: [] });
    await expect(page.locator(".file-list")).toContainText(
      "漫画や PDF（ZIP・CBZ・RAR・PDF）の入ったフォルダを追加すると、ここに並びます",
    );
    await expect(hiradai(page)).toHaveCount(0);
  });

  test.describe("対象のフォルダが無いとき", () => {
    test.use({
      mockOptions: { favorites: ["/m/gone"], rawStore: { hiradaiFolders: ["/m/gone"] } },
    });

    test("target folder missing", async ({ main }) => {
      await expect(hiradai(main.page)).toContainText(
        "「gone」が見つかりません。ドライブを外しているかもしれません",
      );
      expect(await main.calls("collect_books")).toEqual([]);
    });
  });

  test.describe("指定したフォルダだけを候補にする", () => {
    const GUIDE =
      "平台に並べるフォルダがありません。フォルダツリーかお気に入りを右クリックして「平台の対象にする」を選んでください";

    test.describe("前の対象を引き継ぐ", () => {
      test.use({
        mockOptions: {
          pdfs: PDFS,
          rawStore: {
            ...UNOPENED,
            hiradaiFolders: null,
            hiradaiTarget: "/m/manga/作者A",
            hiradaiTargetsMigrated: false,
          },
        },
      });

      test("keeps only the saved target as a candidate", async ({ main }) => {
        const select = main.page.getByLabel("平台の対象");
        await expect(select).toHaveValue("/m/manga/作者A");
        await expect(select.locator("option")).toHaveText(["manga / 作者A"]);
      });
    });

    test.describe("候補が無いとき", () => {
      test.use({ mockOptions: { pdfs: PDFS, rawStore: { ...UNOPENED, hiradaiFolders: [] } } });

      test("favorite menu adds a target and removes it", async ({ main }) => {
        const page = main.page;
        await expect(hiradai(page)).toContainText(GUIDE);
        await expect(page.getByLabel("平台の対象")).toHaveCount(0);
        expect(await main.calls("collect_books")).toEqual([]);

        await main.favorite("manga").click({ button: "right" });
        await main.menuItem("平台の対象にする").click();
        await expect(page.getByLabel("平台の対象")).toHaveValue("/m/manga");
        await expect(books(page).first()).toBeVisible();

        await main.favorite("manga").click({ button: "right" });
        await main.menuItem("平台の対象から外す").click();
        await expect(hiradai(page)).toContainText(GUIDE);
        await expect(page.getByLabel("平台の対象")).toHaveCount(0);
      });
    });

    test.describe("指定したサブフォルダを外す", () => {
      test.use({
        mockOptions: {
          pdfs: PDFS,
          rawStore: {
            ...UNOPENED,
            hiradaiFolders: ["/m/manga", "/m/manga/作者A"],
            hiradaiTarget: "/m/manga/作者A",
          },
        },
      });

      test("tree menu removes the target and falls back to the first candidate", async ({
        main,
      }) => {
        const page = main.page;
        await expect(page.getByLabel("平台の対象")).toHaveValue("/m/manga/作者A");
        await main.favorite("manga").click();
        await main.treeNode("作者A").click({ button: "right" });
        await main.menuItem("平台の対象から外す").click();
        // 平台はホームにだけ出るので、保存された設定で開き直して確かめる
        const saved = await page.evaluate(
          () => (window as unknown as { __MOCK_STORE__: Record<string, unknown> }).__MOCK_STORE__,
        );
        expect(saved.hiradaiFolders).toEqual(["/m/manga"]);
        expect(saved.hiradaiTarget).toBeUndefined();
        await main.treeNode("作者B").click({ button: "right" });
        await expect(main.menuItem("平台の対象にする")).toBeVisible();
      });
    });
  });

  test.describe("フォルダツリーから対象を選ぶ", () => {
    test.use({ mockOptions: { pdfs: PDFS, rawStore: UNOPENED } });

    test("tree menu sets the hiradai target", async ({ main }) => {
      await main.favorite("manga").click();
      await main.treeNode("作者A").click({ button: "right" });
      await main.menuItem("平台の対象にする").click();
      await expect
        .poll(() =>
          main.page.evaluate(
            () =>
              (window as unknown as { __MOCK_STORE__: Record<string, unknown> }).__MOCK_STORE__
                .hiradaiTarget,
          ),
        )
        .toBe("/m/manga/作者A");

      // ホームへ戻る操作は無いので、保存された設定のまま開き直してホームを出す
      const saved = await main.page.evaluate(
        () => (window as unknown as { __MOCK_STORE__: Record<string, unknown> }).__MOCK_STORE__,
      );
      const page = await main.page.context().newPage();
      const errors: string[] = [];
      page.on("pageerror", (err) => errors.push(String(err)));
      page.on("console", (msg) => {
        if (msg.type() === "error" && !/favicon|404/.test(msg.text())) errors.push(msg.text());
      });
      await openWithMock(page, "/index.html", { pdfs: PDFS, rawStore: saved });
      const reopened = new MainWindow(page);
      await expect(page.getByLabel("平台の対象")).toHaveValue("/m/manga/作者A");
      await expect(page.getByLabel("平台の対象").locator("option:checked")).toHaveText(
        "manga / 作者A",
      );
      expect((await reopened.calls("collect_books")).at(-1)).toEqual({ path: "/m/manga/作者A" });
      await page.close();
      expect(errors).toEqual([]);
    });
  });
});
