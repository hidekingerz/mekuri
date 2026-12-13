// OS の「視差効果を減らす」（prefers-reduced-motion: reduce）のとき、動き続ける表示と位置が動く transition を止める
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./helpers";

const style = (locator: Locator, prop: string) =>
  locator.evaluate((el, p) => getComputedStyle(el).getPropertyValue(p), prop);
const chooseCheckMenu = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as {
      __MOCK_UPDATE_CHECK_REQUESTED__: boolean;
      __MOCK_EMIT__: (event: string) => void;
    };
    w.__MOCK_UPDATE_CHECK_REQUESTED__ = true;
    w.__MOCK_EMIT__("update-check-requested");
  });
const startDownload = async (page: Page) => {
  await chooseCheckMenu(page);
  await page.locator(".update-banner").getByRole("button", { name: "更新" }).click();
};

test.describe("アップデートのダウンロードのバー", () => {
  test.describe("全体が分からない", () => {
    test.use({
      mockOptions: {
        update: { version: "2.0.0" },
        holdDownload: true,
        updateEvents: [
          { event: "Started", data: {} },
          { event: "Progress", data: { chunkLength: 10 } },
        ],
      },
    });

    test("ふだんは流れる", async ({ main }) => {
      await startDownload(main.page);
      const bar = main.page.locator(
        ".update-banner__progress--indeterminate .update-banner__progress-bar",
      );
      await expect(bar).toHaveCount(1);
      expect(await style(bar, "animation-name")).toBe("update-banner-slide");
    });

    test("動きを減らす設定では流れず、止まったまま進行中に見える", async ({ main }) => {
      await main.page.emulateMedia({ reducedMotion: "reduce" });
      await startDownload(main.page);
      const track = main.page.locator(".update-banner__progress--indeterminate");
      const bar = track.locator(".update-banner__progress-bar");
      await expect(bar).toHaveCount(1);
      expect(await style(bar, "animation-name")).toBe("none");
      expect(await style(bar, "transform")).toBe("none");
      // 一部だけ塗ると「40% まで進んだ」と読めるので、全体に縞を出す
      const [barBox, trackBox] = [await bar.boundingBox(), await track.boundingBox()];
      expect(barBox?.width).toBe(trackBox?.width);
      expect(await style(bar, "background-image")).toContain("repeating-linear-gradient");
    });
  });

  test.describe("全体が分かる", () => {
    test.use({ mockOptions: { update: { version: "2.0.0" }, holdDownload: true } });

    test("動きを減らす設定では、進み具合の幅を transition させない", async ({ main }) => {
      await main.page.emulateMedia({ reducedMotion: "reduce" });
      await startDownload(main.page);
      const bar = main.page.locator(".update-banner__progress-bar");
      await expect(main.page.locator(".update-banner")).toContainText("45%");
      expect(await style(bar, "transition-duration")).toBe("0s");
    });
  });
});

test("動きを減らす設定では、フォルダの読み込み中の印は回らず、少し遅れて出る", async ({ main }) => {
  await main.page.emulateMedia({ reducedMotion: "reduce" });
  await main.favorite("manga").click();
  await expect(main.treeNode("作者A")).toBeVisible();
  await main.setMock("delay", "read_directory", 1500);
  await main.chevron("作者A").click();
  const spinner = main.treeNode("作者A").first().locator(".tree-node__spinner");
  await expect(spinner).toHaveCount(1);
  expect(await style(spinner, "opacity")).toBe("0");
  await expect(spinner).toHaveCSS("opacity", "1");
  expect(await style(spinner, "animation-name")).toBe("tree-node-spinner-appear");
  expect(await style(spinner, "transform")).toBe("none");
});

test("動きを減らす設定では、ビューワーのプログレスバーを transition させない", async ({
  viewer,
}) => {
  await viewer.page.emulateMedia({ reducedMotion: "reduce" });
  for (const cls of [".spread-viewer__progress-fill", ".spread-viewer__progress-thumb"]) {
    expect(await style(viewer.page.locator(cls), "transition-duration")).toBe("0s");
  }
});
