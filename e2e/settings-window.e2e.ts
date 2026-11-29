// 設定ウィンドウ（settings.html）。キーの割り当てとホイールの間隔を、その場で保存する。
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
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
  await expect(page.locator(".key-row")).toHaveCount(7);
}

const row = (page: Page, name: string) => page.locator(".key-row", { hasText: name });
const intervalField = (page: Page) => page.getByRole("textbox", { name: "ページを送る間隔" });

test.describe("設定ウィンドウ", () => {
  test("既定の 7 行とキーキャップが並ぶ", async ({ page }) => {
    await openSettings(page);
    await expect(page).toHaveTitle("設定");
    const expected: [string, string][] = [
      ["次のページ", "Space"],
      ["左のページへ", "←"],
      ["右のページへ", "→"],
      ["最初のページ", "Home"],
      ["最後のページ", "End"],
      ["次のファイル", "⌥↓"],
      ["前のファイル", "⌥↑"],
    ];
    await expect(page.locator(".key-row__name")).toHaveText(expected.map(([n]) => n));
    for (const [name, cap] of expected) {
      await expect(row(page, name).locator("kbd")).toHaveText([cap]);
    }
    await expect(page.getByRole("button", { name: "すべて既定に戻す" })).toBeDisabled();
  });

  test("J を追加すると保存し、viewer-input-changed を出す", async ({ page }) => {
    await openSettings(page);
    await page.getByRole("button", { name: "次のページにキーを追加" }).click();
    await expect(row(page, "次のページ")).toContainText("キーを押してください");
    await page.keyboard.press("j");
    await expect(row(page, "次のページ").locator("kbd")).toHaveText(["Space", "J"]);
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
    await expect(row(page, "次のページ").locator("kbd")).toHaveText(["J"]);
    await page.getByRole("button", { name: "次のページを既定に戻す" }).click();
    await expect(row(page, "次のページ").locator("kbd")).toHaveText(["Space"]);
    await expect(page.getByRole("button", { name: "次のページを既定に戻す" })).toBeDisabled();
    // 押したボタンが押せなくなるので、その行の「追加」へフォーカスを移す
    await expect(page.getByRole("button", { name: "次のページにキーを追加" })).toBeFocused();

    await page.getByRole("button", { name: "すべて既定に戻す" }).click();
    await expect(row(page, "最後のページ").locator("kbd")).toHaveText(["End"]);
    await expect(page.getByRole("button", { name: "次のページにキーを追加" })).toBeFocused();
    await expect
      .poll(async () => (await store(page)).viewerKeyBindings)
      .toEqual({
        nextPage: [plain(" ")],
        pageLeft: [plain("ArrowLeft")],
        pageRight: [plain("ArrowRight")],
        firstPage: [plain("Home")],
        lastPage: [plain("End")],
        nextFile: [plain("ArrowDown", { alt: true })],
        prevFile: [plain("ArrowUp", { alt: true })],
      });
  });

  test("間隔の欄: 350 は保存し、1200 は保存せずに文言を出す", async ({ page }) => {
    await openSettings(page);
    await expect(intervalField(page)).toHaveValue("200");
    await intervalField(page).fill("350");
    await expect.poll(async () => (await store(page)).wheelIntervalMs).toBe(350);
    expect(await emitted(page)).toContain("viewer-input-changed");

    await intervalField(page).fill("1200");
    await expect(page.getByText("0 から 1000 の整数で入れてください")).toBeVisible();
    await expect(intervalField(page)).toHaveAttribute("aria-invalid", "true");
    expect((await store(page)).wheelIntervalMs).toBe(350);
  });

  test("間隔の欄: 全角の数字も受け付ける", async ({ page }) => {
    await openSettings(page);
    await intervalField(page).fill("３５０");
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
    await expect.poll(async () => (await store(page)).wheelIntervalMs).toBe(250);
    await expect(row(page, "左のページへ").locator("kbd")).toHaveText(["←"]);
  });

  test("axe の重大な違反が無い（既定・記録中・エラー表示）", async ({ page }) => {
    await openSettings(page);
    const serious = async () =>
      (
        await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
          .analyze()
      ).violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
    expect(await serious()).toEqual([]);

    await page.getByRole("button", { name: "次のページにキーを追加" }).click();
    await page.keyboard.press("End");
    await expect(page.getByText("『最後のページ』で使っています")).toBeVisible();
    expect(await serious()).toEqual([]);

    await page.keyboard.press("Escape");
    await intervalField(page).fill("abc");
    await expect(page.getByText("0 から 1000 の整数で入れてください")).toBeVisible();
    expect(await serious()).toEqual([]);
  });

  test.describe("設定を読めなかったとき", () => {
    test.use({
      mockOptions: { fail: { "plugin:store|get": "store unavailable" } },
      expectedConsoleError: /Failed to load/,
    });

    test("既定の値で開き、操作できる", async ({ page, mockOptions }) => {
      await openSettings(page, mockOptions);
      await expect(row(page, "次のページ").locator("kbd")).toHaveText(["Space"]);
      await expect(intervalField(page)).toHaveValue("200");
    });
  });
});
