// 設定の保存と復元（settings.json）。ウィンドウのサイズは、tauri://resize のイベントをモックから届けて確かめる。
// @tauri-apps/api の onResized は payload を物理ピクセルとして渡す。モックのウィンドウの倍率は 2。
import type { Page } from "@playwright/test";
import { expect, openWithMock, test } from "./helpers";

type Call = { cmd: string; args: Record<string, unknown> };

const store = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __MOCK_STORE__: Record<string, unknown> }).__MOCK_STORE__,
  );
const callsOf = (page: Page, cmd: string) =>
  page.evaluate(
    (c) =>
      (window as unknown as { __MOCK_CALLS__: Call[] }).__MOCK_CALLS__
        .filter((x) => x.cmd === c)
        .map((x) => x.args),
    cmd,
  );
/** 実機の tauri://resize と同じく、物理ピクセルの大きさを届ける */
const resizeTo = (page: Page, physical: { width: number; height: number }) =>
  page.evaluate((p) => {
    (window as unknown as { __MOCK_EMIT__: (e: string, p: unknown) => void }).__MOCK_EMIT__(
      "tauri://resize",
      p,
    );
  }, physical);
const createdViewer = async (page: Page) => {
  await expect
    .poll(async () => (await callsOf(page, "plugin:webview|create_webview_window")).length)
    .toBe(1);
  const [call] = await callsOf(page, "plugin:webview|create_webview_window");
  return call.options as Record<string, unknown>;
};

test.describe("ウィンドウのサイズは論理ピクセルで保存し、そのまま復元する（倍率 2）", () => {
  test("メイン: 物理 2400x1600 に変わったら、論理 1200x800 を保存する", async ({ main }) => {
    await expect
      .poll(async () => (await callsOf(main.page, "plugin:window|set_size")).length)
      .toBe(1);
    await resizeTo(main.page, { width: 2400, height: 1600 });
    await expect
      .poll(async () => (await store(main.page)).mainWindowSize)
      .toEqual({
        width: 1200,
        height: 800,
      });
  });

  for (const [scaleFactor, physical, logical] of [
    [1, { width: 1501, height: 1001 }, { width: 1501, height: 1001 }],
    [1.25, { width: 1501, height: 1001 }, { width: 1201, height: 801 }],
    [1.5, { width: 1001, height: 701 }, { width: 667, height: 467 }],
  ] as const) {
    test.describe(`倍率 ${scaleFactor}`, () => {
      test.use({ mockOptions: { scaleFactor } });

      test(`物理 ${physical.width}x${physical.height} を、論理ピクセルに丸めて保存する`, async ({
        main,
      }) => {
        await expect
          .poll(async () => (await callsOf(main.page, "plugin:window|set_size")).length)
          .toBe(1);
        await resizeTo(main.page, physical);
        await expect.poll(async () => (await store(main.page)).mainWindowSize).toEqual(logical);
      });
    });
  }

  test.describe("保存してあったメインのサイズ", () => {
    test.use({ mockOptions: { rawStore: { mainWindowSize: { width: 1200, height: 800 } } } });

    test("論理ピクセルのまま復元する", async ({ main }) => {
      await expect
        .poll(async () => (await callsOf(main.page, "plugin:window|set_size")).map((c) => c.value))
        .toEqual([{ Logical: { width: 1200, height: 800 } }]);
    });
  });

  test("ビューワー: 物理 2400x1800 に変わったら、論理 1200x900 を保存する", async ({ viewer }) => {
    await resizeTo(viewer.page, { width: 2400, height: 1800 });
    await expect.poll(() => viewer.savedSettings()).toMatchObject({ width: 1200, height: 900 });
  });

  test.describe("保存してあったビューワーのサイズ", () => {
    test.use({ mockOptions: { viewerSettings: { width: 1400, height: 950 } } });

    test("次に開くビューワーを、そのサイズ（論理ピクセル）で作る", async ({ main }) => {
      await main.openAuthorA();
      await main.file("a1.zip").dblclick();
      expect(await createdViewer(main.page)).toMatchObject({ width: 1400, height: 950 });
    });
  });

  test.describe("前の版が物理ピクセルで保存したサイズ", () => {
    test.use({
      mockOptions: {
        rawStore: {
          windowSettings: { width: 2400, height: 1600, treeColumnWidth: 420 },
          viewerSettings: {
            width: 2400,
            height: 1800,
            viewMode: "single",
            readingDirection: "ltr",
          },
        },
      },
    });

    test("単位が分からないサイズは使わずに既定に戻し、カラム幅は引き継ぐ", async ({ main }) => {
      await expect
        .poll(async () => (await callsOf(main.page, "plugin:window|set_size")).map((c) => c.value))
        .toEqual([{ Logical: { width: 1000, height: 700 } }]);
      await main.favorite("manga").click();
      expect(await main.page.locator(".app__tree-column").evaluate((el) => el.clientWidth)).toBe(
        420,
      );
      await main.openAuthorA();
      await main.file("a1.zip").dblclick();
      expect(await createdViewer(main.page)).toMatchObject({ width: 1200, height: 900 });
    });
  });
});

// モックの画面は倍率 2。作業領域は物理ピクセルで渡し、ウィンドウの枠はタイトルバーの論理 28px。
// 物理 2880x1750 の作業領域は論理 1440x875 で、置ける中身は 1440x847
test.describe("保存してあったサイズが、いまの画面の作業領域に収まらない", () => {
  const laptop = { workArea: { width: 2880, height: 1750 } };
  const centered = (page: Page) => callsOf(page, "plugin:window|center");
  const sizesSet = async (page: Page) =>
    (await callsOf(page, "plugin:window|set_size")).map((c) => c.value);

  test.describe("メイン: 幅も高さも大きい", () => {
    test.use({
      mockOptions: { monitor: laptop, rawStore: { mainWindowSize: { width: 2400, height: 1300 } } },
    });

    test("作業領域に収まる大きさに縮めて、中央に置く", async ({ main }) => {
      await expect
        .poll(() => sizesSet(main.page))
        .toEqual([{ Logical: { width: 1440, height: 847 } }]);
      await expect.poll(() => centered(main.page)).toHaveLength(1);
    });
  });

  test.describe("メイン: 高さだけが大きい", () => {
    test.use({
      mockOptions: { monitor: laptop, rawStore: { mainWindowSize: { width: 1200, height: 1300 } } },
    });

    test("高さだけを縮める", async ({ main }) => {
      await expect
        .poll(() => sizesSet(main.page))
        .toEqual([{ Logical: { width: 1200, height: 847 } }]);
      await expect.poll(() => centered(main.page)).toHaveLength(1);
    });
  });

  test.describe("メイン: 収まる", () => {
    test.use({
      mockOptions: { monitor: laptop, rawStore: { mainWindowSize: { width: 1440, height: 847 } } },
    });

    test("そのまま復元し、位置は動かさない", async ({ main }) => {
      await expect
        .poll(() => sizesSet(main.page))
        .toEqual([{ Logical: { width: 1440, height: 847 } }]);
      await expect(main.page.getByRole("button", { name: "フォルダを追加" }).first()).toBeVisible();
      expect(await centered(main.page)).toEqual([]);
    });
  });

  test.describe("メイン: 作業領域が、ウィンドウの最小の大きさより小さい", () => {
    test.use({
      mockOptions: {
        monitor: { workArea: { width: 1000, height: 700 } },
        rawStore: { mainWindowSize: { width: 1200, height: 800 } },
      },
    });

    test("最小の大きさ（600x400）より小さくはしない", async ({ main }) => {
      await expect
        .poll(() => sizesSet(main.page))
        .toEqual([{ Logical: { width: 600, height: 400 } }]);
    });
  });

  test.describe("メイン: 画面が分からない", () => {
    test.use({
      mockOptions: { monitor: null, rawStore: { mainWindowSize: { width: 2400, height: 1300 } } },
    });

    test("保存してあったサイズのまま復元する", async ({ main }) => {
      await expect
        .poll(() => sizesSet(main.page))
        .toEqual([{ Logical: { width: 2400, height: 1300 } }]);
      await expect(main.page.getByRole("button", { name: "フォルダを追加" }).first()).toBeVisible();
      expect(await centered(main.page)).toEqual([]);
    });
  });

  test.describe("メイン: 画面の問い合わせに失敗する", () => {
    test.use({
      expectedConsoleError: /monitor unavailable/,
      mockOptions: {
        fail: { "plugin:window|current_monitor": "monitor unavailable" },
        rawStore: { mainWindowSize: { width: 2400, height: 1300 } },
      },
    });

    test("保存してあったサイズのまま復元し、ウィンドウを表示する", async ({ main }) => {
      await expect
        .poll(() => sizesSet(main.page))
        .toEqual([{ Logical: { width: 2400, height: 1300 } }]);
      await expect.poll(() => callsOf(main.page, "plugin:window|show")).toHaveLength(1);
    });
  });

  test.describe("ビューワー", () => {
    test.use({ mockOptions: { monitor: laptop, viewerSettings: { width: 2400, height: 1300 } } });

    test("1 冊を開く: 収まる大きさで作り、中央に置く", async ({ main }) => {
      await main.openAuthorA();
      await main.file("a1.zip").dblclick();
      const options = await createdViewer(main.page);
      expect(options).toMatchObject({ width: 1440, height: 847, center: true });
      expect(options).not.toHaveProperty("x");
    });

    test("2 冊をまとめて開く: どちらも収まる大きさで、作業領域の中に並べる", async ({ main }) => {
      await main.openAuthorA();
      await main.file("a1.zip").click();
      await main.file("a2.zip").click({ modifiers: ["ControlOrMeta"] });
      await main.page.keyboard.press("Enter");
      await expect
        .poll(async () => (await callsOf(main.page, "plugin:webview|create_webview_window")).length)
        .toBe(2);
      const created = await callsOf(main.page, "plugin:webview|create_webview_window");
      for (const call of created) {
        const o = call.options as { width: number; height: number; x: number; y: number };
        expect(o).toMatchObject({ width: 1440, height: 847 });
        // 作業領域は論理ピクセルで x 0〜1440、y 25〜900
        expect(o.x).toBeGreaterThanOrEqual(0);
        expect(o.y).toBeGreaterThanOrEqual(25);
        expect(o.x + o.width).toBeLessThanOrEqual(1440);
        expect(o.y + o.height).toBeLessThanOrEqual(900);
      }
    });
  });

  test.describe("ビューワー: 収まる", () => {
    test.use({ mockOptions: { monitor: laptop, viewerSettings: { width: 1300, height: 800 } } });

    test("保存してあったサイズのまま作り、位置は決めない", async ({ main }) => {
      await main.openAuthorA();
      await main.file("a1.zip").dblclick();
      const options = await createdViewer(main.page);
      expect(options).toMatchObject({ width: 1300, height: 800 });
      expect(options).not.toHaveProperty("center");
      expect(options).not.toHaveProperty("x");
    });
  });

  test.describe("ビューワー: 画面が分からない", () => {
    test.use({ mockOptions: { monitor: null, viewerSettings: { width: 2400, height: 1300 } } });

    test("保存してあったサイズのまま作る", async ({ main }) => {
      await main.openAuthorA();
      await main.file("a1.zip").dblclick();
      const options = await createdViewer(main.page);
      expect(options).toMatchObject({ width: 2400, height: 1300 });
      expect(options).not.toHaveProperty("center");
    });
  });
});

test.describe("書き込みすぎない", () => {
  test("リサイズが続くあいだは保存せず、止まってから 1 回だけ保存する", async ({ main }) => {
    await expect
      .poll(async () => (await callsOf(main.page, "plugin:window|set_size")).length)
      .toBe(1);
    const before = (await callsOf(main.page, "plugin:store|set")).length;
    for (let i = 0; i < 5; i++) {
      await resizeTo(main.page, { width: 2000 + i * 10, height: 1500 });
      await main.page.waitForTimeout(50);
    }
    await main.page.waitForTimeout(300);
    expect((await callsOf(main.page, "plugin:store|set")).length).toBe(before);
    await expect
      .poll(async () =>
        (await callsOf(main.page, "plugin:store|set")).slice(before).map((s) => s.key),
      )
      .toEqual(["mainWindowSize"]);
  });

  test("起動して保存値を読む前に届いたリサイズは、保存しない", async ({ page }) => {
    await openWithMock(page, "/index.html", {
      delay: { "plugin:store|get": 400 },
      rawStore: { mainWindowSize: { width: 900, height: 650 } },
    });
    await page.waitForTimeout(100);
    await resizeTo(page, { width: 2000, height: 1400 });
    await expect.poll(async () => (await callsOf(page, "plugin:window|set_size")).length).toBe(1);
    await page.waitForTimeout(900);
    expect((await store(page)).mainWindowSize).toEqual({ width: 900, height: 650 });
  });
});

test.describe("保存が重なっても、互いの設定を消さない", () => {
  // 実際の IPC と同じく、store|get は値を読んでから 200ms 遅れて返す
  test.use({ mockOptions: { latency: { "plugin:store|get": 200 } } });

  test.describe("読み方向が保存してある", () => {
    test.use({
      mockOptions: {
        latency: { "plugin:store|get": 200 },
        viewerSettings: { readingDirection: "ltr" },
      },
    });

    test("表示モードを変えても、そのあと変えた読み方向を古い値で上書きしない", async ({
      viewer,
    }) => {
      await expect(viewer.directionButton()).toHaveAttribute("aria-label", /左から右。/);
      await viewer.page.evaluate(() => {
        (document.querySelector('button[aria-label^="読み方向"]') as HTMLButtonElement).click();
        (document.querySelector('button[aria-label="単ページ表示"]') as HTMLButtonElement).click();
      });
      await viewer.page.waitForTimeout(600);
      expect(await viewer.savedSettings()).toMatchObject({
        viewMode: "single",
        readingDirection: "rtl",
      });
    });
  });

  test("表示モードと読み方向を続けて変える", async ({ viewer }) => {
    await viewer.page.evaluate(() => {
      (document.querySelector('button[aria-label="単ページ表示"]') as HTMLButtonElement).click();
      (document.querySelector('button[aria-label^="読み方向"]') as HTMLButtonElement).click();
    });
    await expect
      .poll(() => viewer.savedSettings())
      .toMatchObject({ viewMode: "single", readingDirection: "ltr" });
  });

  test("リサイズの保存と、表示モードの保存が重なる（別のウィンドウからの保存も同じ）", async ({
    viewer,
  }) => {
    await resizeTo(viewer.page, { width: 2800, height: 2000 });
    await viewer.page.waitForTimeout(520);
    await viewer.button("3ページ表示").click();
    await expect
      .poll(() => viewer.savedSettings())
      .toMatchObject({ viewMode: "triple", width: 1400, height: 1000 });
  });
});

test.describe("壊れた値・知らない値・型の違い", () => {
  test.describe("知らない表示モードと読み方向", () => {
    test.use({
      mockOptions: { viewerSettings: { viewMode: "quad", readingDirection: "sideways" } },
    });

    test("アーカイブの既定（見開き・右綴じ）で開く", async ({ viewer }) => {
      await expect(viewer.button("見開き表示")).toHaveAttribute("class", /active/);
      await expect(viewer.directionButton()).toHaveAttribute("aria-label", /右から左。/);
    });
  });

  for (const [name, value] of [
    ["幅が文字列", { width: "wide", height: 900 }],
    ["高さが無い", { width: 1400 }],
    ["幅が 0", { width: 0, height: 900 }],
    ["オブジェクトでない", "1400x900"],
  ] as const) {
    test.describe(`ビューワーのサイズの保存値: ${name}`, () => {
      test.use({ mockOptions: { rawStore: { viewerWindowSize: value } } });

      test("既定の 1200x900 でビューワーを作る", async ({ main }) => {
        await main.openAuthorA();
        await main.file("a1.zip").dblclick();
        expect(await createdViewer(main.page)).toMatchObject({ width: 1200, height: 900 });
      });
    });
  }

  for (const [name, raw, expected] of [
    ["メインのサイズが文字列", { mainWindowSize: "big" }, { width: 1000, height: 700 }],
    [
      "メインのサイズに高さが無い",
      { mainWindowSize: { width: 1300 } },
      { width: 1000, height: 700 },
    ],
  ] as const) {
    test(`${name}なら、既定のサイズで開く`, async ({ page }) => {
      await openWithMock(page, "/index.html", { rawStore: raw });
      await expect
        .poll(async () => (await callsOf(page, "plugin:window|set_size")).map((c) => c.value))
        .toEqual([{ Logical: expected }]);
    });
  }

  for (const [name, raw] of [
    ["カラム幅が文字列", { treeColumnWidth: "wide" }],
    ["カラム幅が負の数", { treeColumnWidth: -5 }],
  ] as const) {
    test.describe(name, () => {
      test.use({ mockOptions: { rawStore: raw } });

      test("既定の 300px で表示する", async ({ main }) => {
        await main.favorite("manga").click();
        expect(await main.page.locator(".app__tree-column").evaluate((el) => el.clientWidth)).toBe(
          300,
        );
      });
    });
  }

  for (const [name, favorites, expected] of [
    ["お気に入りが文字列", "oops", []],
    ["お気に入りに文字列でない要素", ["/m/manga", 3, null, ""], ["manga"]],
  ] as const) {
    test.describe(name, () => {
      test.use({ mockOptions: { rawStore: { favorites } } });

      test("使える項目だけを出し、画面は止まらない", async ({ page }) => {
        await openWithMock(page, "/index.html", { rawStore: { favorites } });
        await expect(page.getByRole("button", { name: "フォルダを追加" }).first()).toBeVisible();
        await expect(page.locator(".favorites-sidebar__item")).toHaveText([...expected]);
      });
    });
  }

  test.describe("並び順と最近開いたフォルダが知らない形", () => {
    test.use({
      mockOptions: {
        rawStore: { recentFolders: { a: 1 }, fileSort: { key: "color", direction: "up" } },
      },
    });

    test("画面は止まらず、並び順は名前の昇順", async ({ main }) => {
      await main.openAuthorA();
      await expect(main.page.getByRole("button", { name: "昇順。クリックで降順" })).toBeVisible();
    });
  });
});

test.describe("設定の読み込み・保存の失敗", () => {
  test.use({ expectedConsoleError: /store broken|disk full/ });

  test("読み込みが失敗しても、メインウィンドウを表示して操作できる", async ({ page }) => {
    await openWithMock(page, "/index.html", { fail: { "plugin:store|get": "store broken" } });
    await expect.poll(async () => (await callsOf(page, "plugin:window|show")).length).toBe(1);
    await expect(page.getByRole("button", { name: "フォルダを追加" }).first()).toBeVisible();
  });

  test("お気に入りを読み込めないときは、空とは分けて知らせ、「再読み込み」で出す", async ({
    page,
  }) => {
    await openWithMock(page, "/index.html", { fail: { "plugin:store|get": "store broken" } });
    const sidebar = page.getByRole("navigation", { name: "お気に入り" });
    const alert = sidebar.getByRole("alert");
    await expect(alert).toContainText("お気に入りを読み込めませんでした: store broken");
    await expect(sidebar).not.toContainText("お気に入りはまだありません");
    await expect(sidebar.getByRole("button", { name: "フォルダを追加" })).toHaveCount(0);

    await page.evaluate(() => {
      const o = (window as unknown as { __MOCK_OPTS__: { fail?: Record<string, string> } })
        .__MOCK_OPTS__;
      o.fail = {};
    });
    await alert.getByRole("button", { name: "再読み込み" }).click();
    await expect(alert).toHaveCount(0);
    await expect(sidebar.getByRole("button", { name: "manga" })).toBeVisible();
  });

  test("ビューワー: 保存が失敗しても、表示モードは切り替わる", async ({ viewer }) => {
    await viewer.page.evaluate(() => {
      const o = (window as unknown as { __MOCK_OPTS__: { fail?: Record<string, string> } })
        .__MOCK_OPTS__;
      o.fail = { ...o.fail, "plugin:store|set": "disk full" };
    });
    await viewer.button("単ページ表示").click();
    await expect(viewer.position()).toHaveText("1 / 10");
  });
});

test.describe("Finder から開いて起動", () => {
  test.use({ mockOptions: { openedViaFile: true } });

  test("メインウィンドウを表示しない", async ({ page }) => {
    await openWithMock(page, "/index.html", { openedViaFile: true });
    await expect.poll(async () => (await callsOf(page, "plugin:window|set_size")).length).toBe(1);
    await page.waitForTimeout(300);
    expect((await callsOf(page, "plugin:window|show")).length).toBe(0);
  });
});
