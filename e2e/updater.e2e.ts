// アプリ内アップデーター。モックの plugin:updater|check / download_and_install（Channel で進捗）と
// plugin:process|restart を、設計書の状態ごとに組み替える。
import type { Page } from "@playwright/test";
import { expect, openWithMock, test, WINDOWS_USER_AGENT } from "./helpers";

type Call = { cmd: string; args: Record<string, unknown> };
const count = (page: Page, cmd: string) =>
  page.evaluate(
    (c) =>
      (window as unknown as { __MOCK_CALLS__: Call[] }).__MOCK_CALLS__.filter((x) => x.cmd === c)
        .length,
    cmd,
  );
const checkBtn = (page: Page) => page.getByRole("button", { name: "アップデートを確認" });
/** アプリメニューの「アップデートを確認…」を選んだことを再現する（Rust が要求を置いて、イベントで知らせる） */
const chooseCheckMenu = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as {
      __MOCK_UPDATE_CHECK_REQUESTED__: boolean;
      __MOCK_EMIT__: (event: string) => void;
    };
    w.__MOCK_UPDATE_CHECK_REQUESTED__ = true;
    w.__MOCK_EMIT__("update-check-requested");
  });
const banner = (page: Page) => page.locator(".update-banner");
const setOpt = (page: Page, key: string, value: unknown) =>
  page.evaluate(
    ([k, v]) => {
      (window as unknown as { __MOCK_OPTS__: Record<string, unknown> }).__MOCK_OPTS__[k as string] =
        v;
    },
    [key, value] as const,
  );

test.describe("U1 自動確認", () => {
  test("3 秒後に 1 回だけ。最新なら何も出さない", async ({ main }) => {
    await main.page.waitForTimeout(2400);
    expect(await count(main.page, "plugin:updater|check")).toBe(0);
    await expect.poll(() => count(main.page, "plugin:updater|check"), { timeout: 2000 }).toBe(1);
    await main.page.waitForTimeout(3500);
    expect(await count(main.page, "plugin:updater|check")).toBe(1);
    await expect(banner(main.page)).toHaveCount(0);
  });

  test.describe("失敗", () => {
    test.use({ mockOptions: { fail: { "plugin:updater|check": "network down" } } });
    test("自動確認の失敗は何も出さない", async ({ main }) => {
      await expect.poll(() => count(main.page, "plugin:updater|check"), { timeout: 5000 }).toBe(1);
      await main.page.waitForTimeout(300);
      await expect(banner(main.page)).toHaveCount(0);
    });
  });

  test.describe("更新あり", () => {
    test.use({ mockOptions: { update: { version: "2.0.0" } } });
    test("版の番号・更新・閉じる", async ({ main }) => {
      await expect(banner(main.page)).toContainText("v2.0.0 が利用できます", { timeout: 5000 });
      await expect(banner(main.page)).toHaveRole("status");
      await expect(banner(main.page).getByRole("button", { name: "更新" })).toBeVisible();
      await banner(main.page).getByRole("button", { name: "閉じる" }).click();
      await expect(banner(main.page)).toHaveCount(0);
    });
  });

  test("ビューワーでは確認しない", async ({ viewer }) => {
    await viewer.page.waitForTimeout(4000);
    expect(await count(viewer.page, "plugin:updater|check")).toBe(0);
  });
});

test.describe("確認の入口", () => {
  test("macOS ではツールバーに確認のボタンを出さない（アプリメニューから確かめる）", async ({
    main,
  }) => {
    await expect(main.page.locator(".toolbar").getByRole("button")).toHaveText([
      "フォルダを追加",
      "再読み込み",
    ]);
    await expect(checkBtn(main.page)).toHaveCount(0);
  });

  test.describe("Windows", () => {
    test.use({
      userAgent: WINDOWS_USER_AGENT,
      mockOptions: { delay: { "plugin:updater|check": 600 } },
    });
    test("ツールバーのボタンで確認でき、確認中は押せない", async ({ main }) => {
      await checkBtn(main.page).click();
      await expect(checkBtn(main.page)).toBeDisabled();
      await expect(banner(main.page)).toHaveText("最新の状態です");
      await expect(checkBtn(main.page)).toBeEnabled();
    });
  });

  test.describe("メインウィンドウを閉じていたあいだにメニューで選んだ", () => {
    test.use({ mockOptions: { updateCheckRequested: true } });
    test("開き直したメインウィンドウが、3 秒を待たずに手動の確認として確かめる", async ({
      main,
    }) => {
      await expect(banner(main.page)).toHaveText("最新の状態です", { timeout: 2000 });
      expect(await count(main.page, "plugin:updater|check")).toBe(1);
      await main.page.waitForTimeout(3500);
      expect(await count(main.page, "plugin:updater|check")).toBe(1);
    });
  });
});

test.describe("U2 手動確認", () => {
  test.use({ mockOptions: { delay: { "plugin:updater|check": 600 } } });
  test("確認中にもう一度選んでも重ねて確認せず、最新なら『最新の状態です』が数秒で消える", async ({
    main,
  }) => {
    await chooseCheckMenu(main.page);
    await expect(banner(main.page)).toHaveText("アップデートを確認中…");
    await chooseCheckMenu(main.page);
    await expect(banner(main.page)).toHaveText("最新の状態です");
    await expect(banner(main.page)).toHaveCount(0, { timeout: 4000 });
    // 手動で確認したあと、3 秒の自動確認は走らない（既に確認済みでも、走るなら回数に出る）
    await main.page.waitForTimeout(3000);
    expect(await count(main.page, "plugin:updater|check")).toBe(1);
  });

  test("手動確認の失敗はメッセージと再試行。再試行でもう一度確認する", async ({ main }) => {
    await setOpt(main.page, "fail", { "plugin:updater|check": "network down" });
    await chooseCheckMenu(main.page);
    const alert = main.page.getByRole("alert");
    await expect(alert).toContainText("アップデートに失敗しました: network down");
    await setOpt(main.page, "fail", {});
    await alert.getByRole("button", { name: "再試行" }).click();
    await expect(banner(main.page)).toHaveText("最新の状態です");
    expect(await count(main.page, "plugin:updater|check")).toBe(2);
  });
});

test.describe("U3〜U5 ダウンロードと再起動", () => {
  test.use({ mockOptions: { update: { version: "2.0.0" }, holdDownload: true } });

  test("進捗（全体が分かる）→ 再起動。ダウンロード中・再起動待ちはメニューで選んでも確認せず、閉じるも無い", async ({
    main,
  }) => {
    await chooseCheckMenu(main.page);
    await banner(main.page).getByRole("button", { name: "更新" }).click();
    await expect(banner(main.page)).toContainText("v2.0.0 をダウンロード中… 45%");
    await chooseCheckMenu(main.page);
    await expect(banner(main.page).getByRole("button")).toHaveCount(0);
    const progress = main.page.getByRole("progressbar", { name: "ダウンロードの進み具合" });
    await expect(progress).toHaveAttribute("aria-valuenow", "45");
    await main.page.evaluate(() =>
      (window as unknown as { __MOCK_UPDATE_RELEASE__: () => void }).__MOCK_UPDATE_RELEASE__(),
    );
    await expect(banner(main.page)).toContainText(
      "v2.0.0 をインストールしました。再起動して完了します",
    );
    await chooseCheckMenu(main.page);
    await expect(banner(main.page).getByRole("button", { name: "閉じる" })).toHaveCount(0);
    expect(await count(main.page, "plugin:updater|check")).toBe(1);
    await banner(main.page).getByRole("button", { name: "再起動" }).click();
    await expect.poll(() => count(main.page, "plugin:process|restart")).toBe(1);
  });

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
    test("％を出さず、不定の表示", async ({ main }) => {
      await chooseCheckMenu(main.page);
      await banner(main.page).getByRole("button", { name: "更新" }).click();
      await expect(banner(main.page).locator(".update-banner__message")).toHaveText(
        "v2.0.0 をダウンロード中…",
      );
      await expect(
        banner(main.page).locator(".update-banner__progress--indeterminate"),
      ).toHaveCount(1);
    });
  });

  test.describe("失敗と再試行", () => {
    test.use({
      mockOptions: {
        update: { version: "2.0.0" },
        fail: { "plugin:updater|download_and_install": "signature mismatch" },
      },
    });
    test("メッセージと再試行。再試行で更新を押せる状態に戻り、2 回目は成功する", async ({
      main,
    }) => {
      await chooseCheckMenu(main.page);
      await banner(main.page).getByRole("button", { name: "更新" }).click();
      const alert = main.page.getByRole("alert");
      await expect(alert).toContainText("アップデートに失敗しました: signature mismatch");
      await setOpt(main.page, "fail", {});
      await alert.getByRole("button", { name: "再試行" }).click();
      await expect(banner(main.page)).toContainText("v2.0.0 が利用できます");
      await banner(main.page).getByRole("button", { name: "更新" }).click();
      await expect(banner(main.page)).toContainText("再起動して完了します");
      expect(await count(main.page, "plugin:updater|download_and_install")).toBe(2);
    });
  });

  test.describe("再起動の失敗", () => {
    test.use({
      mockOptions: { update: { version: "2.0.0" }, fail: { "plugin:process|restart": "denied" } },
    });
    test("手動で再起動してください", async ({ main }) => {
      await chooseCheckMenu(main.page);
      await banner(main.page).getByRole("button", { name: "更新" }).click();
      await banner(main.page).getByRole("button", { name: "再起動" }).click();
      const alert = main.page.getByRole("alert");
      await expect(alert).toContainText("再起動に失敗しました: denied");
      await expect(alert).toContainText("手動で再起動してください");
      await expect(alert.getByRole("button", { name: "再試行" })).toHaveCount(0);
      await alert.getByRole("button", { name: "閉じる" }).click();
      await expect(banner(main.page)).toHaveCount(0);
      // 閉じたあとは、メニューからもう一度確かめられる
      await chooseCheckMenu(main.page);
      await expect(banner(main.page)).toContainText("v2.0.0 が利用できます");
    });
  });
});

test.describe("U5 自動確認とダウンロードの重なり", () => {
  test.use({ mockOptions: { update: { version: "2.0.0" }, holdDownload: true } });
  test("3 秒前に手動で見つけてダウンロード中なら、3 秒の自動確認は走らない", async ({ main }) => {
    await chooseCheckMenu(main.page);
    await banner(main.page).getByRole("button", { name: "更新" }).click();
    await expect(banner(main.page)).toContainText("ダウンロード中");
    await main.page.waitForTimeout(3500);
    expect(await count(main.page, "plugin:updater|check")).toBe(1);
    await expect(banner(main.page)).toContainText("ダウンロード中");
  });
});

test("U6 ビューワーで updater を呼ぶ経路が無い（ソースの読み取りと合わせて確認）", async ({
  page,
}) => {
  await openWithMock(
    page,
    "/viewer.html?archive=%2Fm%2Fmanga%2F%E4%BD%9C%E8%80%85A%2Fa1.zip",
    {},
    "viewer-1",
  );
  await page.waitForTimeout(3500);
  expect(await count(page, "plugin:updater|check")).toBe(0);
  expect(await count(page, "plugin:process|restart")).toBe(0);
});
