import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./helpers";

test.describe("ページの読み込み中と失敗", () => {
  test("読み込みが 300ms を超えたら、ページの場所に読み込み中を出し、届いたら消す", async ({
    viewer,
  }) => {
    expect(await viewer.settledPages()).toEqual([1]);
    const pages = viewer.page.locator(".spread-viewer__pages");
    const spinner = pages.locator(".spread-viewer__spinner");
    await expect(pages).not.toHaveAttribute("aria-busy", "true");

    await viewer.setDelay("get_archive_image", 1500);
    await viewer.page.keyboard.press("Space");
    await expect(pages).toHaveAttribute("aria-busy", "true");
    // すぐには出さない（速く読み込めたときにちらつかないように）
    await expect(spinner).toBeAttached();
    await expect(spinner).toBeHidden();
    await expect(spinner).toBeVisible();

    expect(await viewer.settledPages()).toEqual([3, 2]);
    await expect(pages).not.toHaveAttribute("aria-busy", "true");
    await expect(spinner).toHaveCount(0);
  });

  test.describe("読み込めなかったとき", () => {
    test.use({
      mockOptions: { fail: { get_archive_image: "Failed to read entry: 001.jpg" } },
      expectedConsoleError: /Failed to read entry/,
    });

    test("理由と「再読み込み」を出し、押すと同じページを読み直す", async ({ viewer }) => {
      const alert = viewer.alerts().filter({ hasText: "画像を読み込めませんでした" });
      await expect(alert).toContainText("Failed to read entry: 001.jpg");
      const pages = viewer.page.locator(".spread-viewer__pages");
      await expect(pages).not.toHaveAttribute("aria-busy", "true");
      await expect(pages.locator(".spread-viewer__spinner")).toHaveCount(0);

      const axe = await new AxeBuilder({ page: viewer.page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      expect(
        axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical"),
      ).toEqual([]);

      // 失敗が続くあいだは、読み直しても同じ知らせのまま
      const before = (await viewer.calls("get_archive_image")).length;
      await alert.getByRole("button", { name: "再読み込み" }).click();
      await expect
        .poll(async () => (await viewer.calls("get_archive_image")).length)
        .toBeGreaterThan(before);
      await expect(alert).toBeVisible();

      await viewer.stopFailing("get_archive_image");
      await alert.getByRole("button", { name: "再読み込み" }).click();
      expect(await viewer.settledPages()).toEqual([1]);
      await expect(alert).toHaveCount(0);
      // ボタンを押してもページは送らない
      await expect(viewer.position()).toHaveText("1 / 10");
    });
  });
});
