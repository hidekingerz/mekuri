// 紙と帯の見た目。書体・地の色・選んだ行の墨の印を、計算後のスタイルで確かめる
import type { Locator } from "@playwright/test";
import { expect, openWithMock, test } from "./helpers";

const PAPER = "rgb(251, 251, 248)";
const INK = "rgb(29, 29, 27)";
const MINCHO = /^"?Hiragino Mincho ProN"?/;
const SANS = /^"?Hiragino Sans"?/;
/** 作り直す前のビューワーの下のバー（ボタンの段）の高さ */
const NAV_HEIGHT = 38;

const font = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).fontFamily);

test("body text uses Hiragino Sans at 13px on paper", async ({ main }) => {
  const body = await main.page.evaluate(() => {
    const s = getComputedStyle(document.body);
    return { font: s.fontFamily, size: s.fontSize, bg: s.backgroundColor };
  });
  expect(body.font).toMatch(SANS);
  expect(body.size).toBe("13px");
  expect(body.bg).toBe(PAPER);
});

test("headings use Hiragino Mincho, counts and file names stay in the body face", async ({
  main,
}) => {
  await main.openAuthorA();
  const header = main.page.locator(".file-list__header-title").first();
  expect(await font(header)).toMatch(MINCHO);
  expect(await font(header.locator(".file-list__count"))).toMatch(SANS);
  expect(await font(main.file("a1.zip").locator(".file-list__name"))).toMatch(SANS);
  expect(await font(main.page.locator(".favorites-sidebar__header"))).toMatch(MINCHO);
});

test("settings headings use Hiragino Mincho", async ({ page }) => {
  await openWithMock(page, "/settings.html", {}, "settings");
  const heading = page.locator(".settings__heading").first();
  await expect(heading).toBeVisible();
  expect(await font(heading)).toMatch(MINCHO);
});

test("the selected row keeps the ink bar while hovered and after focus leaves", async ({
  main,
}) => {
  await main.openAuthorA();
  const row = main.file("a1.zip");
  const shadow = () => row.evaluate((el) => getComputedStyle(el).boxShadow);
  await row.click();
  await main.page.mouse.move(0, 0);
  expect(await shadow()).toContain(INK);
  await row.hover();
  expect(await shadow()).toContain(INK);
  await main.searchBox().focus();
  await main.page.mouse.move(0, 0);
  expect(await shadow()).toContain(INK);
});

test("at 600px the header buttons neither wrap their text nor leave the column", async ({
  main,
}) => {
  await main.openAuthorA();
  const header = main.page.locator(".file-list__header").first();
  const buttons = header.locator("button, select");
  const heights = async () =>
    buttons.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
  const wide = await heights();
  await main.page.setViewportSize({ width: 600, height: 400 });
  expect(await heights()).toEqual(wide);
  const column = await main.page.locator(".file-list").boundingBox();
  for (const box of await buttons.evaluateAll((els) =>
    els.map((el) => el.getBoundingClientRect().right),
  )) {
    expect(box).toBeLessThanOrEqual((column?.x ?? 0) + (column?.width ?? 0));
  }
});

test("list rows and the search box use the body line height, not the taller Hiragino default", async ({
  main,
}) => {
  await main.openAuthorA();
  const lineHeight = (locator: Locator) =>
    locator.evaluate((el) => getComputedStyle(el).lineHeight);
  expect(await lineHeight(main.file("a1.zip"))).not.toBe("normal");
  expect(await lineHeight(main.favorite("manga"))).not.toBe("normal");
  expect(await lineHeight(main.searchBox())).not.toBe("normal");
  // 行の高さは、上下の余白（6px ずつ）と本文の行の高さで決まる
  const row = await main
    .file("a1.zip")
    .evaluate((el) => [
      el.getBoundingClientRect().height,
      parseFloat(getComputedStyle(el).lineHeight),
    ]);
  expect(row[0]).toBeCloseTo(12 + row[1], 0);
});

test("the viewer footer keeps its height with the new typeface", async ({ viewer }) => {
  const nav = viewer.page.locator(".spread-viewer__nav");
  expect(await nav.evaluate((el) => el.getBoundingClientRect().height)).toBe(NAV_HEIGHT);
});
