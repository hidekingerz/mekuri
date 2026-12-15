// README と docs/manual.md のスクリーンショット。`pnpm screenshots` で docs/images/ に撮り直す。
// 見本の本・フォルダ・表紙はすべて架空のもの（sampleArt.ts）。
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { type MockOptions, openWithMock } from "../helpers";
import { type CoverSpec, cover, PAGE_HEIGHT, PAGE_WIDTH, page as samplePage } from "./sampleArt";

const IMAGES = fileURLToPath(new URL("../../docs/images/", import.meta.url));

const DAY = 24 * 60 * 60 * 1000;
const MONTH = 30 * DAY;
const now = Date.now();

const ROOT = "/Users/yomu/本";
const MANGA = `${ROOT}/漫画`;
const MAG = `${ROOT}/雑誌`;

type Series = {
  folder: string;
  files: string[];
  cover: Omit<CoverSpec, "volume">;
  /** ファイル名から表紙の添え書きを作る */
  volume?: (file: string) => string;
};

const volumeNumber = (file: string) => file.match(/ (\S+)\.\w+$/)?.[1] ?? "";

const SERIES: Series[] = [
  {
    folder: `${MANGA}/灯台守ミナトの記録`,
    files: [1, 2, 3, 4, 5].map((n) => `灯台守ミナトの記録 0${n}.zip`),
    cover: {
      title: "灯台守ミナトの記録",
      colors: ["#dfe9ef", "#2f5d7c", "#14283a"],
      motif: "lighthouse",
    },
    volume: (f) => String(Number(volumeNumber(f))),
  },
  {
    folder: `${MANGA}/雨音ベーカリー`,
    files: [1, 2, 3, 4].map((n) => `雨音ベーカリー ${n}.cbz`),
    cover: { title: "雨音ベーカリー", colors: ["#f6eadb", "#b5763a", "#4a2c14"], motif: "bread" },
    volume: volumeNumber,
  },
  {
    folder: `${MANGA}/夜行列車と猫の地図`,
    files: [1, 2, 3].map((n) => `夜行列車と猫の地図 ${n}.zip`),
    cover: {
      title: "夜行列車と猫の地図",
      colors: ["#232946", "#eebbc3", "#fffffe"],
      motif: "train",
    },
    volume: volumeNumber,
  },
  {
    folder: `${MANGA}/月曜天文部`,
    files: ["月曜天文部 上.zip", "月曜天文部 下.zip"],
    cover: { title: "月曜天文部", colors: ["#10172a", "#f2d16b", "#f5f1e6"], motif: "stars" },
    volume: volumeNumber,
  },
];

const ONE_SHOTS: { file: string; cover: CoverSpec }[] = [
  {
    file: "鉄塔のふもとで.zip",
    cover: { title: "鉄塔のふもとで", colors: ["#e8e3d3", "#8a3b2e", "#2b1d16"], motif: "tower" },
  },
  {
    file: "霧の図書室.rar",
    cover: { title: "霧の図書室", colors: ["#d7dcd4", "#55705f", "#1f2b24"], motif: "books" },
  },
  {
    file: "紙ひこうき郵便.cbr",
    cover: { title: "紙ひこうき郵便", colors: ["#fdf6e3", "#d9534f", "#33302a"], motif: "plane" },
  },
];

const ONE_SHOT_DIR = `${MANGA}/読み切り`;
const SIDE_STORY_DIR = `${MANGA}/夜行列車と猫の地図/番外編`;
const SIDE_STORY = `${SIDE_STORY_DIR}/夜行列車と猫の地図 番外編.zip`;
/** ビューワーで開く本 */
const VIEWER_BOOK = `${MANGA}/灯台守ミナトの記録/灯台守ミナトの記録 01.zip`;
const VIEWER_PAGES = 24;

const tree: Record<string, string[]> = {
  [MANGA]: [...SERIES.map((s) => `${s.folder.slice(MANGA.length + 1)}/`), "読み切り/"],
  [MAG]: ["港町レシピ帖/", "庭しごと便り 2026年秋号.pdf"],
  [`${MAG}/港町レシピ帖`]: ["港町レシピ帖 2026年春号.pdf", "港町レシピ帖 2026年夏号.pdf"],
  [ONE_SHOT_DIR]: ONE_SHOTS.map((b) => b.file),
  [SIDE_STORY_DIR]: ["夜行列車と猫の地図 番外編.zip"],
};
for (const s of SERIES) tree[s.folder] = [...s.files];
tree[`${MANGA}/夜行列車と猫の地図`].unshift("番外編/");
// ビューワーの移動パネルに出す、読んだ本を分けるフォルダ
tree[SERIES[0].folder].unshift("あとで読む/", "読み終えた/");
tree[`${SERIES[0].folder}/あとで読む`] = [];
tree[`${SERIES[0].folder}/読み終えた`] = [];

// 本ごとの表紙（1 ページ目）。ビューワーで開く本だけは、2 ページ目からも絵を描く
const images: Record<string, string[]> = {};
for (const s of SERIES) {
  for (const f of s.files) {
    images[`${s.folder}/${f}`] = [cover({ ...s.cover, volume: s.volume?.(f) })];
  }
}
for (const b of ONE_SHOTS) images[`${ONE_SHOT_DIR}/${b.file}`] = [cover(b.cover)];
images[SIDE_STORY] = [cover({ ...SERIES[2].cover, volume: "番外編" })];
images[VIEWER_BOOK] = [
  images[VIEWER_BOOK][0],
  ...Array.from({ length: VIEWER_PAGES - 1 }, (_, i) => samplePage(i + 1)),
];

const pagesOf = (count: number): [string, number, number][] =>
  Array.from({ length: count }, (_, i) => [
    `${String(i + 1).padStart(3, "0")}.jpg`,
    PAGE_WIDTH,
    PAGE_HEIGHT,
  ]);

const book = (path: string, addedAt: number) => ({ path, addedAt });
const progress = (pageIndex: number, pageCount: number, readAt: number, finished = false) => ({
  position: { page: pageIndex, pageCount, entry: null },
  finished,
  readAt,
});

const p = (series: number, file: number) =>
  `${SERIES[series].folder}/${SERIES[series].files[file]}`;

/** 本棚の本（最後に読んだ順に並ぶ） */
const SHELF: [string, ReturnType<typeof progress>][] = [
  [p(0, 2), progress(27, 40, now - 2 * 60 * 60 * 1000)],
  [p(2, 0), progress(11, 36, now - DAY)],
  [p(1, 1), progress(31, 32, now - 3 * DAY, true)],
  [p(3, 0), progress(4, 30, now - 9 * DAY)],
  [`${ONE_SHOT_DIR}/${ONE_SHOTS[0].file}`, progress(15, 28, now - 20 * DAY)],
];

/** しばらく開いていない本（平台の「3 か月以上開いていない本」に出る） */
const LAST_OPENED: [string, number][] = [
  [p(0, 0), now - 4 * MONTH],
  [p(0, 1), now - 5 * MONTH],
  [p(1, 0), now - 7 * MONTH],
  [p(1, 2), now - 14 * MONTH],
  [p(2, 1), now - 4 * MONTH],
  [p(3, 1), now - 26 * MONTH],
  [`${ONE_SHOT_DIR}/${ONE_SHOTS[1].file}`, now - 10 * MONTH],
  [`${ONE_SHOT_DIR}/${ONE_SHOTS[2].file}`, now - 3 * MONTH - 5 * DAY],
  [SIDE_STORY, now - 18 * MONTH],
  [p(0, 3), now - 2 * DAY],
];

const rawStore: Record<string, unknown> = {
  hiradaiCondition: { kind: "stale", months: 3 },
  hiradaiFolders: [`${MANGA}/夜行列車と猫の地図`],
  lastOpenedSeeded: true,
};
SHELF.forEach(([path, prog], i) => {
  rawStore[`favoriteBook:s${i}`] = book(path, now - (40 + i) * DAY);
  rawStore[`bookProgress:s${i}`] = prog;
  rawStore[`lastOpened:${path}`] = prog.readAt;
});
for (const [path, at] of LAST_OPENED) rawStore[`lastOpened:${path}`] = at;

const archives: Record<string, [string, number, number][]> = {
  [VIEWER_BOOK]: pagesOf(VIEWER_PAGES),
};
for (const [path, prog] of SHELF) archives[path] = pagesOf(prog.position.pageCount);

const OPTIONS: MockOptions = {
  tree,
  favorites: [MANGA, MAG],
  recentFolders: [
    { folder: SERIES[0].folder, file: p(0, 2), openedAt: now - 2 * 60 * 60 * 1000 },
    { folder: SERIES[2].folder, file: p(2, 0), openedAt: now - DAY },
  ],
  archives,
  images,
  rawStore,
  fileMeta: Object.fromEntries(
    SERIES.flatMap((s, i) =>
      s.files.map((f, j) => [
        `${s.folder}/${f}`,
        { modified_ms: now - (i * 5 + j) * 9 * DAY, size: (38 + i * 7 + j * 3) * 1024 * 1024 },
      ]),
    ),
  ),
};

/** 平台の選び方（無作為）を毎回同じにする */
async function fixRandom(page: Page) {
  await page.addInitScript(() => {
    let seed = 20261215;
    Math.random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
  });
}

/** 画像がすべて読み込まれるまで待つ */
async function imagesLoaded(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() =>
        Array.from(document.images).every((img) => img.complete && img.naturalWidth > 0),
      ),
    )
    .toBe(true);
}

const shot = (page: Page, name: string) =>
  page.screenshot({ path: `${IMAGES}${name}.png`, animations: "disabled", caret: "hide" });

test.describe("ドキュメントのスクリーンショット", () => {
  test.use({ viewport: { width: 1100, height: 720 } });

  test("ホーム（平台と本棚）", async ({ page }) => {
    await fixRandom(page);
    await openWithMock(page, "/index.html", OPTIONS);
    const shelf = page.getByRole("list", { name: "本棚", exact: true });
    await expect(shelf.locator("img.bookshelf__image")).toHaveCount(SHELF.length);
    await expect(page.locator(".hiradai img.hiradai__image").first()).toBeVisible();
    await imagesLoaded(page);
    await shot(page, "main-home");

    await page.getByRole("button", { name: /^全部見る/ }).click();
    const all = page.getByRole("list", { name: "平台の本すべて" });
    await expect(all.locator(".hiradai__book").first()).toBeVisible();
    await expect
      .poll(async () => {
        const total = await all.locator(".hiradai__book").count();
        return (await all.locator("img.hiradai__image").count()) === total;
      })
      .toBe(true);
    await imagesLoaded(page);
    await shot(page, "main-all-books");
  });

  test("フォルダを選んだ状態（ツリーとファイル一覧）", async ({ page }) => {
    await openWithMock(page, "/index.html", OPTIONS);
    await page.locator(".favorites-sidebar__item", { hasText: "漫画" }).click();
    const node = (name: string) =>
      page.locator('[aria-label="フォルダツリー"] .tree-node', {
        has: page.locator(".tree-node__name", { hasText: new RegExp(`^${name}$`) }),
      });
    await node("夜行列車と猫の地図").locator(".tree-node__chevron").click();
    await expect(node("番外編")).toBeVisible();
    await node("灯台守ミナトの記録").click();
    const files = page.locator(".file-list__item[data-path]");
    await expect(files).toHaveCount(5);
    await files.nth(1).click();
    await files.nth(3).click({ modifiers: ["Shift"] });
    await page.mouse.move(0, 0);
    await shot(page, "main-folder");
  });

  test("ビューワーの見開き", async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 760 });
    await openWithMock(
      page,
      `/viewer.html?archive=${encodeURIComponent(VIEWER_BOOK)}`,
      OPTIONS,
      "viewer-1",
    );
    const info = page.locator(".spread-viewer__info");
    await expect(info).toBeVisible();
    // 表紙の次の見開きを 2 回送って、4–5 ページを出す
    for (let i = 0; i < 2; i++) await page.keyboard.press("Space");
    await expect(info).toHaveText("4–5 / 24");
    await imagesLoaded(page);
    await page.mouse.move(0, 0);
    await shot(page, "viewer-spread");

    await page.getByRole("button", { name: "ファイルを移動", exact: true }).click();
    await expect(page.locator(".subfolder-panel__chip").first()).toBeVisible();
    await page.mouse.move(0, 0);
    await shot(page, "viewer-move-panel");
  });

  test("設定ウィンドウ", async ({ page }) => {
    // 実際のウィンドウの大きさ（settings_window.rs の inner_size）
    await page.setViewportSize({ width: 560, height: 600 });
    await openWithMock(page, "/settings.html", OPTIONS, "settings");
    await expect(page.getByRole("heading", { name: "キーの割り当て" })).toBeVisible();
    await shot(page, "settings");
  });
});
