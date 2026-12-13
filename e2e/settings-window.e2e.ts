// 設定ウィンドウ（settings.html）。キーの割り当てとホイールの間隔を、その場で保存する。
import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { expect, type MockOptions, openWithMock, test } from "./helpers";

type Call = { cmd: string; args: Record<string, unknown> };

const store = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __MOCK_STORE__: Record<string, unknown> }).__MOCK_STORE__,
  );
const emitted = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __MOCK_CALLS__: Call[] }).__MOCK_CALLS__
      .filter((c) => c.cmd === "plugin:event|emit")
      .map((c) => c.args.event),
  );

const plain = (key: string, mods: Record<string, boolean> = {}) => ({
  key,
  meta: false,
  alt: false,
  ctrl: false,
  shift: false,
  ...mods,
});

async function openSettings(page: Page, options: MockOptions = {}) {
  await openWithMock(page, "/settings.html", options, "settings");
  await expect(page.getByRole("heading", { name: "キーの割り当て" })).toBeVisible();
  await expect(rows(page)).toHaveCount(8);
}

const rows = (page: Page) => page.getByRole("list").getByRole("listitem");
// 行の知らせに、ほかの操作の名前が入ることがある（『最後のページ』から外しました）ので、名前は完全一致で探す
const row = (page: Page, name: string) =>
  rows(page).filter({ has: page.getByText(name, { exact: true }) });

/** 行に割り当てられたキーを、×（「<キー> の割り当てを外す」）のボタンの名前で、並び順に確かめる */
async function expectKeys(r: Locator, caps: string[]) {
  const removes = r.getByRole("button", { name: / の割り当てを外す$/ });
  await expect(removes).toHaveCount(caps.length);
  for (const [i, cap] of caps.entries()) {
    await expect(removes.nth(i)).toHaveAccessibleName(`${cap} の割り当てを外す`);
    await expect(r).toContainText(cap);
  }
}
// axe の重大な違反
const seriousViolations = async (page: Page) =>
  (
    await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
      .analyze()
  ).violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);

const intervalField = (page: Page) => page.getByRole("textbox", { name: "ページを送る間隔" });

test.describe("設定ウィンドウ", () => {
  test("既定の 8 行とキーキャップが並ぶ", async ({ page }) => {
    await openSettings(page);
    await expect(page).toHaveTitle("設定");
    const expected: [string, string][] = [
      ["次のページ", "Space"],
      ["前のページ", "⇧Space"],
      ["左のページへ", "←"],
      ["右のページへ", "→"],
      ["最初のページ", "Home"],
      ["最後のページ", "End"],
      ["次のファイル", "⌥↓"],
      ["前のファイル", "⌥↑"],
    ];
    for (const [i, [name, cap]] of expected.entries()) {
      await expect(rows(page).nth(i).getByText(name, { exact: true })).toBeVisible();
      await expectKeys(row(page, name), [cap]);
    }
    await expect(page.getByRole("button", { name: "すべて既定に戻す" })).toBeDisabled();
  });

  test("J を追加すると保存し、viewer-input-changed を出す", async ({ page }) => {
    await openSettings(page);
    await page.getByRole("button", { name: "次のページにキーを追加" }).click();
    await expect(row(page, "次のページ")).toContainText("キーを押してください");
    await page.keyboard.press("j");
    await expectKeys(row(page, "次のページ"), ["Space", "J"]);
    await expect
      .poll(
        async () => ((await store(page)).viewerKeyBindings as Record<string, unknown>)?.nextPage,
      )
      .toEqual([plain(" "), plain("j")]);
    expect(await emitted(page)).toContain("viewer-input-changed");
    // 記録が終わったら、追加のボタンへフォーカスを戻す
    await expect(page.getByRole("button", { name: "次のページにキーを追加" })).toBeFocused();
  });

  test("× で外せる", async ({ page }) => {
    await openSettings(page);
    await page.getByRole("button", { name: "Home の割り当てを外す" }).click();
    await expect(row(page, "最初のページ")).toContainText("なし");
    await expect
      .poll(
        async () => ((await store(page)).viewerKeyBindings as Record<string, unknown>)?.firstPage,
      )
      .toEqual([]);
  });

  test("既定に戻す（行ごと、すべて）", async ({ page }) => {
    await openSettings(page, {
      viewerInput: { keyBindings: { nextPage: [plain("j")], lastPage: [plain("k")] } },
    });
    await expectKeys(row(page, "次のページ"), ["J"]);
    await page.getByRole("button", { name: "次のページを既定に戻す" }).click();
    await expectKeys(row(page, "次のページ"), ["Space"]);
    await expect(page.getByRole("button", { name: "次のページを既定に戻す" })).toBeDisabled();
    // 押したボタンが押せなくなるので、その行の「追加」へフォーカスを移す
    await expect(page.getByRole("button", { name: "次のページにキーを追加" })).toBeFocused();

    await page.getByRole("button", { name: "すべて既定に戻す" }).click();
    await expectKeys(row(page, "最後のページ"), ["End"]);
    await expect(page.getByRole("button", { name: "次のページにキーを追加" })).toBeFocused();
    await expect
      .poll(async () => (await store(page)).viewerKeyBindings)
      .toEqual({
        nextPage: [plain(" ")],
        prevPage: [plain(" ", { shift: true })],
        pageLeft: [plain("ArrowLeft")],
        pageRight: [plain("ArrowRight")],
        firstPage: [plain("Home")],
        lastPage: [plain("End")],
        nextFile: [plain("ArrowDown", { alt: true })],
        prevFile: [plain("ArrowUp", { alt: true })],
      });
  });

  test("行の「既定」で、ほかの操作から外したキーをその行に知らせる", async ({ page }) => {
    await openSettings(page, {
      viewerInput: {
        keyBindings: { nextPage: [plain("j")], lastPage: [plain("End"), plain(" ")] },
      },
    });
    await page.getByRole("button", { name: "次のページを既定に戻す" }).click();
    await expect(row(page, "次のページ")).toContainText(
      "「Space」を『最後のページ』から外しました",
    );
    await expectKeys(row(page, "次のページ"), ["Space"]);
    await expectKeys(row(page, "最後のページ"), ["End"]);
    expect(await seriousViolations(page)).toEqual([]);
    // 次にその行で「追加」を押したら消す
    await page.getByRole("button", { name: "次のページにキーを追加" }).click();
    await expect(row(page, "次のページ")).not.toContainText("から外しました");
  });

  test("保存値を修復したら先頭に知らせ、何か保存したら消す", async ({ page }) => {
    await openSettings(page, {
      viewerInput: { keyBindings: { pageLeft: "ArrowLeft" }, wheelIntervalMs: "fast" },
    });
    const notice = page.getByRole("status").filter({ hasText: "保存されていた設定" });
    await expect(notice).toHaveText(
      "保存されていた設定に読めない値があったため、その値を使わずに開きました（左のページへ、ホイールの間隔）。",
    );
    await expectKeys(row(page, "左のページへ"), ["←"]);
    await expect(intervalField(page)).toHaveValue("200");
    expect(await seriousViolations(page)).toEqual([]);
    await intervalField(page).fill("300");
    await intervalField(page).press("Enter");
    await expect.poll(async () => (await store(page)).wheelIntervalMs).toBe(300);
    await expect(notice).toHaveCount(0);
  });

  test("間隔の欄: 350 は保存し、1200 は保存せずに文言を出す", async ({ page }) => {
    await openSettings(page);
    await expect(intervalField(page)).toHaveValue("200");
    await intervalField(page).fill("350");
    await intervalField(page).press("Enter");
    await expect.poll(async () => (await store(page)).wheelIntervalMs).toBe(350);
    expect(await emitted(page)).toContain("viewer-input-changed");

    await intervalField(page).fill("1200");
    await intervalField(page).press("Enter");
    await expect(page.getByText("0 から 1000 の整数で入れてください")).toBeVisible();
    await expect(intervalField(page)).toHaveAttribute("aria-invalid", "true");
    expect((await store(page)).wheelIntervalMs).toBe(350);
  });

  test("間隔の欄: 1 文字ずつ打っても途中の値は保存せず、欄を離れたときに保存する", async ({
    page,
  }) => {
    await openSettings(page);
    await intervalField(page).fill("");
    await expect(page.getByText("0 から 1000 の整数で入れてください")).toHaveCount(0);
    await intervalField(page).pressSequentially("1200");
    await page.waitForTimeout(200);
    expect((await store(page)).wheelIntervalMs).toBeUndefined();
    await expect(page.getByText("0 から 1000 の整数で入れてください")).toHaveCount(0);

    await intervalField(page).press("Enter");
    await expect(page.getByText("0 から 1000 の整数で入れてください")).toBeVisible();
    expect((await store(page)).wheelIntervalMs).toBeUndefined();

    await intervalField(page).fill("120");
    await intervalField(page).press("Tab");
    await expect.poll(async () => (await store(page)).wheelIntervalMs).toBe(120);
    await expect(page.getByText("0 から 1000 の整数で入れてください")).toHaveCount(0);
  });

  test("間隔の欄: 全角の数字も受け付ける", async ({ page }) => {
    await openSettings(page);
    await intervalField(page).fill("３５０");
    await intervalField(page).blur();
    await expect.poll(async () => (await store(page)).wheelIntervalMs).toBe(350);
    await expect(intervalField(page)).toHaveAttribute("aria-invalid", "false");
  });

  test("記録中の Tab / Shift+Tab は取りやめて、その行の「追加」にフォーカスを置く", async ({
    page,
  }) => {
    await openSettings(page);
    const add = page.getByRole("button", { name: "左のページへにキーを追加" });
    for (const key of ["Tab", "Shift+Tab"]) {
      await add.click();
      await expect(row(page, "左のページへ")).toContainText("キーを押してください");
      await page.keyboard.press(key);
      await expect(row(page, "左のページへ")).not.toContainText("キーを押してください");
      await expect(add).toBeFocused();
    }
    expect((await store(page)).viewerKeyBindings).toBeUndefined();
  });

  test("× で外すと、その行の「追加」にフォーカスを置く", async ({ page }) => {
    await openSettings(page);
    await page.getByRole("button", { name: "End の割り当てを外す" }).click();
    await expect(page.getByRole("button", { name: "最後のページにキーを追加" })).toBeFocused();
  });

  test("記録していないとき、間隔の欄では ← → と数字がそのまま入力になる", async ({ page }) => {
    await openSettings(page);
    await intervalField(page).click();
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("5");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Backspace");
    // 200 → 2|00 → 25|00 → 250|0 → 25|0
    await expect(intervalField(page)).toHaveValue("250");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await store(page)).wheelIntervalMs).toBe(250);
    await expectKeys(row(page, "左のページへ"), ["←"]);
  });

  test("axe の重大な違反が無い（既定・記録中・エラー表示）", async ({ page }) => {
    await openSettings(page);
    const serious = () => seriousViolations(page);
    expect(await serious()).toEqual([]);

    await page.getByRole("button", { name: "次のページにキーを追加" }).click();
    await page.keyboard.press("End");
    await expect(page.getByText("『最後のページ』で使っています")).toBeVisible();
    expect(await serious()).toEqual([]);

    await page.keyboard.press("Escape");
    await intervalField(page).fill("abc");
    await intervalField(page).press("Enter");
    await expect(page.getByText("0 から 1000 の整数で入れてください")).toBeVisible();
    expect(await serious()).toEqual([]);
  });

  test.describe("設定を保存できないとき", () => {
    test.use({
      mockOptions: { fail: { "plugin:store|set": "disk full" } },
      expectedConsoleError: /Failed to save/,
    });

    test("保存できなかったことを知らせ、画面を保存されている値に戻す", async ({
      page,
      mockOptions,
    }) => {
      await openSettings(page, mockOptions);
      await page.getByRole("button", { name: "Home の割り当てを外す" }).click();
      const alert = page.getByRole("alert");
      await expect(alert).toContainText("キーの割り当てを保存できませんでした: disk full");
      await expect(page.getByRole("button", { name: "Home の割り当てを外す" })).toBeVisible();
      expect(await seriousViolations(page)).toEqual([]);

      await intervalField(page).fill("350");
      await intervalField(page).press("Enter");
      await expect(alert).toContainText("ホイールの間隔を保存できませんでした: disk full");
      await expect(intervalField(page)).toHaveValue("200");

      await alert.getByRole("button", { name: "閉じる" }).click();
      await expect(alert).toHaveCount(0);
    });
  });

  test.describe("設定を読めなかったとき", () => {
    test.use({
      mockOptions: { fail: { "plugin:store|get": "store unavailable" } },
      expectedConsoleError: /Failed to load/,
    });

    test("既定の値で開き、操作できる", async ({ page, mockOptions }) => {
      await openSettings(page, mockOptions);
      await expectKeys(row(page, "次のページ"), ["Space"]);
      await expect(intervalField(page)).toHaveValue("200");
      // 読み込みの失敗は保存値が壊れたとは限らないので、修復の知らせは出さない
      await expect(page.getByRole("status").filter({ hasText: "保存されていた設定" })).toHaveCount(
        0,
      );
    });
  });
});
