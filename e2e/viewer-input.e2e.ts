import { expect, test } from "./helpers";

// 割り当てを 1 つ作る（修飾キーなし）
const key = (k: string) => ({ key: k, meta: false, alt: false, ctrl: false, shift: false });

// v1.zip〜v3.zip が並ぶフォルダ。v2.zip（途中のファイル）を開く
const TREE = { "/lib": ["v1.zip", "v2.zip", "v3.zip"] };

test.describe("キーの割り当てを変えたビューワー", () => {
  test.describe("次のページを J にしたとき", () => {
    test.use({ mockOptions: { viewerInput: { keyBindings: { nextPage: [key("j")] } } } });

    test("J で次へ進み、Space では進まない", async ({ viewer }) => {
      await viewer.page.keyboard.press("j");
      await expect(viewer.position()).toHaveText("2–3 / 10");
      await viewer.page.keyboard.press("Space");
      await viewer.page.keyboard.press("j"); // Space のあとの J の結果で、Space が効かなかったことを確かめる
      await expect(viewer.position()).toHaveText("4–5 / 10");
    });

    test("ゴミ箱の確認を開いているあいだは、J でもページが動かない", async ({ viewer }) => {
      await viewer.page.keyboard.press("j");
      await expect(viewer.position()).toHaveText("2–3 / 10");
      await viewer.page.keyboard.press("Delete");
      await expect(viewer.dialog()).toBeVisible();
      await viewer.page.keyboard.press("j");
      await viewer.dialog().getByRole("button", { name: "キャンセル" }).click();
      await expect(viewer.dialog()).toHaveCount(0);
      await expect(viewer.position()).toHaveText("2–3 / 10");
    });

    test("⌘+Space では、フォーカスのあるボタンが押されない", async ({ viewer }) => {
      await viewer.button("単ページ表示").focus();
      await viewer.page.keyboard.press("Meta+Space");
      await expect(viewer.button("単ページ表示")).toHaveAttribute("aria-pressed", "false");
      await expect(viewer.position()).toHaveText("1 / 10");
    });
  });

  test.describe("前のページが無かった版で保存した割り当て", () => {
    test.use({
      mockOptions: {
        viewerInput: {
          keyBindings: {
            nextPage: [key(" ")],
            pageLeft: [key("ArrowLeft")],
            pageRight: [key("ArrowRight")],
            firstPage: [key("Home")],
            lastPage: [key("End")],
            nextFile: [{ ...key("ArrowDown"), alt: true }],
            prevFile: [{ ...key("ArrowUp"), alt: true }],
          },
        },
      },
    });

    test("既定の Shift+Space で前の見開きへ戻る", async ({ viewer }) => {
      await viewer.page.keyboard.press("Space");
      await expect(viewer.position()).toHaveText("2–3 / 10");
      await viewer.page.keyboard.press("Shift+Space");
      await expect(viewer.position()).toHaveText("1 / 10");
    });
  });

  test.describe("次のファイルを N にしたとき", () => {
    test.use({
      mockOptions: {
        tree: TREE,
        viewerFile: "/lib/v2.zip",
        viewerInput: { keyBindings: { nextFile: [key("n")] } },
      },
    });

    test("N で次のファイルへ移り、Alt+↓ では移らない", async ({ viewer }) => {
      await viewer.page.keyboard.press("Alt+ArrowDown");
      await viewer.page.waitForTimeout(200);
      expect(await viewer.currentFile()).toBe("v2.zip");
      await viewer.page.keyboard.press("n");
      await expect.poll(() => viewer.currentFile()).toBe("v3.zip");
    });
  });

  test.describe("左のページへの割り当てを空にしたとき", () => {
    test.use({ mockOptions: { viewerInput: { keyBindings: { pageLeft: [] } } } });

    test("← では何も起きず、Space とクリックでは進める", async ({ viewer }) => {
      await viewer.page.keyboard.press("ArrowLeft");
      await viewer.page.waitForTimeout(100);
      await expect(viewer.position()).toHaveText("1 / 10");
      await viewer.page.keyboard.press("Space");
      await expect(viewer.position()).toHaveText("2–3 / 10");
      await viewer.clickHalf("left");
      await expect(viewer.position()).toHaveText("4–5 / 10");
    });
  });

  test("開いたあとに割り当てが変わると、新しいキーが効く", async ({ viewer }) => {
    await viewer.inputChangedElsewhere({ keyBindings: { lastPage: [key("l")] } });
    // 読み直しを待つ。L は何度押しても最後の見開きに留まる
    await expect(async () => {
      await viewer.page.keyboard.press("l");
      await expect(viewer.position()).toHaveText("10 / 10", { timeout: 100 });
    }).toPass();
    await viewer.page.keyboard.press("Home");
    await expect(viewer.position()).toHaveText("1 / 10");
    await viewer.page.keyboard.press("End");
    await viewer.page.waitForTimeout(100);
    await expect(viewer.position()).toHaveText("1 / 10");
  });
});

test.describe("ホイールの間隔", () => {
  test.describe("0ms（間引かない）", () => {
    test.use({ mockOptions: { viewerInput: { wheelIntervalMs: 0 } } });

    test("続けて届いたホイールの数だけ進む", async ({ viewer }) => {
      await viewer.wheelBurst(5, 30);
      await expect(viewer.position()).toHaveText("10 / 10");
    });
  });

  test.describe("1000ms", () => {
    test.use({ mockOptions: { viewerInput: { wheelIntervalMs: 1000 } } });

    test("1 秒に満たない間隔のホイールでは、1 回ぶんだけ進む", async ({ viewer }) => {
      // 300ms おきに 4 回（約 0.9 秒）。既定の 200ms なら 4 回とも進む
      await viewer.wheelBurst(4, 300);
      await viewer.page.waitForTimeout(100);
      await expect(viewer.position()).toHaveText("2–3 / 10");
    });
  });
});
