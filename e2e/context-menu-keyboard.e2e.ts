import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./helpers";

const menu = (page: Page) => page.getByRole("menu");
const focusedText = (page: Page) =>
  page.evaluate(() => (document.activeElement as HTMLElement | null)?.textContent?.trim() ?? "");

test.describe("右クリックメニューをキーボードで使う", () => {
  test("ファイル一覧: Shift+F10 で開き、↑↓ で動き、Esc で閉じて行へ戻る", async ({ main }) => {
    await main.openAuthorA();
    await main.file("a1.zip").focus();
    await main.page.keyboard.press("Shift+F10");
    await expect(menu(main.page)).toBeVisible();
    await expect(menu(main.page).getByRole("menuitem")).toHaveCount(2);
    await expect(menu(main.page).getByRole("menuitem").first()).toBeFocused();
    await main.page.keyboard.press("ArrowDown");
    expect(await focusedText(main.page)).toBe("ゴミ箱に移動");
    await main.page.keyboard.press("ArrowDown");
    expect(await focusedText(main.page)).toBe("本棚に入れる");
    await main.page.keyboard.press("End");
    expect(await focusedText(main.page)).toBe("ゴミ箱に移動");
    await main.page.keyboard.press("Home");
    expect(await focusedText(main.page)).toBe("本棚に入れる");
    const axe = await new AxeBuilder({ page: main.page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);

    await main.page.keyboard.press("Escape");
    await expect(menu(main.page)).toHaveCount(0);
    await expect(main.file("a1.zip")).toBeFocused();
  });

  test("ファイル一覧: メニューキーで開き、Enter で選んだ操作をする", async ({ main }) => {
    await main.openAuthorA();
    await main.file("a2.zip").focus();
    await main.page.keyboard.press("ContextMenu");
    await expect(menu(main.page).getByRole("menuitem").first()).toBeFocused();
    await main.page.keyboard.press("Enter");
    await expect(main.file("a2.zip").getByRole("img", { name: "本棚にある" })).toBeVisible();
  });

  test("フォルダツリー: Shift+F10 で開き、お気に入りに追加できる", async ({ main }) => {
    await main.favorite("manga").click();
    await main.treeNode("作者B").first().focus();
    await main.page.keyboard.press("Shift+F10");
    await expect(menu(main.page).getByRole("menuitem").first()).toBeFocused();
    expect(await focusedText(main.page)).toBe("お気に入りに追加");
    await main.page.keyboard.press("Enter");
    await expect.poll(() => main.favorites()).toContain("/m/manga/作者B");
  });

  test("お気に入り: Shift+F10 で開き、Esc で閉じて項目へ戻る", async ({ main }) => {
    await main.favorite("mag").focus();
    await main.page.keyboard.press("Shift+F10");
    await expect(menu(main.page).getByRole("menuitem").first()).toBeFocused();
    expect(await focusedText(main.page)).toBe("お気に入りから削除");
    await main.page.keyboard.press("Escape");
    await expect(main.favorite("mag")).toBeFocused();
  });

  test.describe("本棚", () => {
    test.use({
      mockOptions: {
        rawStore: { "favoriteBook:b1": { path: "/m/manga/作者A/a1.zip", addedAt: 1 } },
      },
    });

    test("Shift+F10 で開き、Enter で本棚から出せる", async ({ main }) => {
      const shelf = main.page.getByRole("list", { name: "本棚" });
      await shelf.getByRole("button", { name: /a1/ }).focus();
      await main.page.keyboard.press("Shift+F10");
      await expect(menu(main.page).getByRole("menuitem").first()).toBeFocused();
      await main.page.keyboard.press("Enter");
      await expect(shelf.getByRole("listitem")).toHaveCount(0);
    });
  });
});

test.describe("ネストしたアーカイブの選択画面", () => {
  test.use({
    mockOptions: {
      tree: { "/lib": ["v2.zip"] },
      viewerFile: "/lib/v2.zip",
      nested: { "/lib/v2.zip": ["inner/第1話.zip", "inner/第2話.zip", "inner/第3話.zip"] },
    },
  });

  test("最初の項目にフォーカスがあり、↑↓ で動いて Enter で開く", async ({ viewer }) => {
    await expect(viewer.nestedItems()).toHaveCount(3);
    await expect(viewer.nestedItems().first()).toBeFocused();
    await viewer.page.keyboard.press("ArrowDown");
    await viewer.page.keyboard.press("ArrowDown");
    await expect(viewer.nestedItems().nth(2)).toBeFocused();
    await viewer.page.keyboard.press("ArrowDown");
    await expect(viewer.nestedItems().nth(2)).toBeFocused();
    await viewer.page.keyboard.press("ArrowUp");
    await expect(viewer.nestedItems().nth(1)).toBeFocused();
    await viewer.page.keyboard.press("Enter");
    await expect(viewer.nestedItems()).toHaveCount(0);
    await expect.poll(() => viewer.title()).toMatch(/^v2\.zip \[/);
  });
});
