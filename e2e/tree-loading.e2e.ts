import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./helpers";

test.describe("フォルダを開くときの読み込み中と失敗", () => {
  test("読み込みに時間がかかると ▶ の代わりに読み込み中を出し、届いたら開く", async ({ main }) => {
    await main.favorite("manga").click();
    await expect(main.treeNode("作者A")).toBeVisible();
    await main.setMock("delay", "read_directory", 1500);
    await main.chevron("作者A").click();
    const row = main.treeNode("作者A").first();
    await expect(row).toHaveAttribute("aria-busy", "true");
    await expect(row.locator(".tree-node__spinner")).toBeVisible();
    await expect(main.treeNode("完結")).toBeVisible({ timeout: 5000 });
    await expect(row).not.toHaveAttribute("aria-busy", "true");
    await expect(row).toHaveAttribute("aria-expanded", "true");
  });

  test.describe("開けないとき", () => {
    test.use({ expectedConsoleError: /Failed to load folder/ });

    test("ツリーの上に理由と「再試行」を出し、再試行で開く", async ({ main }) => {
      await main.favorite("manga").click();
      await expect(main.treeNode("作者A")).toBeVisible();
      await main.setMock("fail", "read_directory", "Permission denied (os error 13)");
      await main.chevron("作者A").click();
      const alert = main.alerts().filter({ hasText: "開けませんでした" });
      await expect(alert).toContainText(
        "「作者A」を開けませんでした: Permission denied (os error 13)",
      );
      await expect(main.treeNode("作者A").first()).toHaveAttribute("aria-expanded", "false");
      const axe = await new AxeBuilder({ page: main.page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(axe.violations.map((v) => v.id)).toEqual([]);

      await main.setMock("fail", "read_directory", null);
      await alert.getByRole("button", { name: "再試行" }).click();
      await expect(main.treeNode("完結")).toBeVisible();
      await expect(alert).toHaveCount(0);
    });
  });

  test("ファイル一覧を読めなかったときは「再読み込み」で読み直せる", async ({ main }) => {
    await main.favorite("manga").click();
    await expect(main.treeNode("作者A")).toBeVisible();
    await main.setMock("fail", "read_directory", "Permission denied (os error 13)");
    await main.treeNode("作者A").first().click();
    const message = main.page.locator(".file-list__message--error");
    await expect(message).toContainText("読み込めませんでした");
    await main.setMock("fail", "read_directory", null);
    await message.getByRole("button", { name: "再読み込み" }).click();
    await expect(main.file("a1.zip")).toBeVisible();
  });

  test("お気に入りの直下を読めなかったときは「再読み込み」で読み直せる", async ({ main }) => {
    await main.setMock("fail", "read_directory", "Permission denied (os error 13)");
    await main.favorite("manga").click();
    const error = main.page.locator(".folder-tree-error");
    await expect(error).toContainText("フォルダを読み込めませんでした");
    await main.setMock("fail", "read_directory", null);
    await error.getByRole("button", { name: "再読み込み" }).click();
    await expect(main.treeNode("作者A")).toBeVisible();
  });
});
