// README と docs/manual.md のスクリーンショット。`pnpm screenshots` で docs/images/ に撮り直す。
// 見本は架空の楽譜（sampleArt.ts）。曲名は形式名と番号だけで、作曲家名は付けない。
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { type MockOptions, openWithMock } from "../helpers";
import { type CoverSpec, cover, PAGE_HEIGHT, PAGE_WIDTH, page as samplePage } from "./sampleArt";

const IMAGES = fileURLToPath(new URL("../../docs/images/", import.meta.url));

const DAY = 24 * 60 * 60 * 1000;
const MONTH = 30 * DAY;
const now = Date.now();

const ROOT = "/Users/yomu/Music";
const SCORES = `${ROOT}/Scores`;
const LESSONS = `${ROOT}/Lessons`;

type Colors = CoverSpec["colors"];
type Motif = CoverSpec["motif"];

/** 楽器ごとのフォルダと、その中の曲（ファイル名 → 表紙の形式名と番号） */
type Shelf = {
  folder: string;
  instrument: string;
  colors: Colors;
  motif: Motif;
  files: string[];
};

const SHELVES: Shelf[] = [
  {
    folder: `${SCORES}/Piano`,
    instrument: "for Piano",
    colors: ["#f4efe3", "#8c6d3f", "#2b2118"],
    motif: "frame",
    files: [
      "Ballade No.1.zip",
      "Ballade No.2.zip",
      "Etude Op.10 No.3.zip",
      "Nocturne Op.9.cbz",
      "Prelude No.4.zip",
      "Sonata No.1.zip",
      "Sonata No.2.zip",
    ],
  },
  {
    folder: `${SCORES}/Orchestra`,
    instrument: "Full Score",
    colors: ["#1f3a4d", "#d8b25c", "#f6f1e4"],
    motif: "arc",
    files: ["Overture in D.zip", "Suite No.2.cbz", "Symphony No.1.zip", "Symphony No.5.zip"],
  },
  {
    folder: `${SCORES}/Violin`,
    instrument: "for Violin",
    colors: ["#6b2d2a", "#e9c9a3", "#fbf3e8"],
    motif: "diamond",
    files: ["Concerto No.1.zip", "Partita No.2.zip", "Romance in F.cbz"],
  },
  {
    folder: `${SCORES}/Violin/Duets`,
    instrument: "for Two Violins",
    colors: ["#6b2d2a", "#e9c9a3", "#fbf3e8"],
    motif: "diamond",
    files: ["Duet No.1.zip", "Duet No.2.zip"],
  },
  {
    folder: `${SCORES}/Cello`,
    instrument: "for Cello",
    colors: ["#e4e9e1", "#4f6b58", "#1d2a22"],
    motif: "staff",
    files: ["Sonata in G minor.zip", "Suite No.1.zip"],
  },
  {
    folder: `${SCORES}/Chamber`,
    instrument: "Chamber Music",
    colors: ["#ece6f2", "#5d4a7a", "#221a30"],
    motif: "frame",
    files: ["Piano Trio No.2.zip", "String Quartet No.1.zip"],
  },
];

/** 「Etude Op.10 No.3.zip」→ 形式名「Etude」と番号「Op.10 No.3」 */
function coverOf(shelf: Shelf, file: string): CoverSpec {
  const name = file.replace(/\.\w+$/, "");
  const at = name.search(/ (No\.|Op\.|in )/);
  return {
    form: at < 0 ? name : name.slice(0, at),
    number: at < 0 ? undefined : name.slice(at + 1),
    instrument: shelf.instrument,
    colors: shelf.colors,
    motif: shelf.motif,
  };
}

const PIANO = SHELVES[0].folder;
/** ビューワーで開く曲 */
const VIEWER_BOOK = `${PIANO}/Sonata No.1.zip`;
const VIEWER_PAGES = 24;

const tree: Record<string, string[]> = {
  [ROOT]: ["Scores/", "Lessons/"],
  [SCORES]: ["Cello/", "Chamber/", "Orchestra/", "Piano/", "Violin/"],
  [LESSONS]: ["Sight Reading/", "Scales and Arpeggios.pdf"],
  [`${LESSONS}/Sight Reading`]: ["Book 1.pdf", "Book 2.pdf"],
  // ビューワーの移動パネルに出す、練習中と弾ける曲を分けるフォルダ
  [`${PIANO}/Learning`]: [],
  [`${PIANO}/Repertoire`]: [],
};
for (const s of SHELVES) tree[s.folder] = [...s.files];
tree[PIANO].unshift("Learning/", "Repertoire/");
tree[`${SCORES}/Violin`].unshift("Duets/");

// 曲ごとの表紙（1 ページ目）。ビューワーで開く曲だけは、2 ページ目から五線譜を描く
const images: Record<string, string[]> = {};
for (const s of SHELVES) {
  for (const f of s.files) images[`${s.folder}/${f}`] = [cover(coverOf(s, f))];
}
images[VIEWER_BOOK] = [
  images[VIEWER_BOOK][0],
  ...Array.from({ length: VIEWER_PAGES - 1 }, (_, i) =>
    samplePage(i + 1, i === 0 ? { title: "Sonata No.1", tempo: "Allegro con brio" } : undefined),
  ),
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

/** SHELVES[shelf] の files[file] のパス */
const p = (shelf: number, file: string) => `${SHELVES[shelf].folder}/${file}`;

/** 本棚の曲（最後に読んだ順に並ぶ） */
const SHELF: [string, ReturnType<typeof progress>][] = [
  [p(0, "Ballade No.1.zip"), progress(9, 16, now - 2 * 60 * 60 * 1000)],
  [p(2, "Partita No.2.zip"), progress(11, 36, now - DAY)],
  [p(0, "Nocturne Op.9.cbz"), progress(7, 8, now - 3 * DAY, true)],
  [p(1, "Symphony No.5.zip"), progress(41, 120, now - 9 * DAY)],
  [p(4, "Suite No.1.zip"), progress(5, 12, now - 20 * DAY)],
];

/** しばらく開いていない曲（平台の「3 か月以上開いていない本」に出る） */
const LAST_OPENED: [string, number][] = [
  [p(0, "Etude Op.10 No.3.zip"), now - 4 * MONTH],
  [p(0, "Sonata No.2.zip"), now - 5 * MONTH],
  [p(0, "Prelude No.4.zip"), now - 7 * MONTH],
  [p(1, "Overture in D.zip"), now - 14 * MONTH],
  [p(1, "Suite No.2.cbz"), now - 4 * MONTH],
  [p(2, "Romance in F.cbz"), now - 26 * MONTH],
  [p(3, "Duet No.1.zip"), now - 10 * MONTH],
  [p(5, "String Quartet No.1.zip"), now - 3 * MONTH - 5 * DAY],
  [p(4, "Sonata in G minor.zip"), now - 18 * MONTH],
  [p(0, "Sonata No.1.zip"), now - 2 * DAY],
];

const rawStore: Record<string, unknown> = {
  hiradaiCondition: { kind: "stale", months: 3 },
  hiradaiFolders: [PIANO],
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
  favorites: [SCORES, LESSONS],
  recentFolders: [
    { folder: PIANO, file: p(0, "Ballade No.1.zip"), openedAt: now - 2 * 60 * 60 * 1000 },
    { folder: SHELVES[2].folder, file: p(2, "Partita No.2.zip"), openedAt: now - DAY },
  ],
  archives,
  images,
  rawStore,
  // 楽譜は左綴じで読む
  viewerSettings: { readingDirection: "ltr" },
  fileMeta: Object.fromEntries(
    SHELVES.flatMap((s, i) =>
      s.files.map((f, j) => [
        `${s.folder}/${f}`,
        { modified_ms: now - (i * 5 + j) * 9 * DAY, size: (4 + i * 3 + j) * 1024 * 1024 },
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
    await page.locator(".favorites-sidebar__item", { hasText: "Scores" }).click();
    const node = (name: string) =>
      page.locator('[aria-label="フォルダツリー"] .tree-node', {
        has: page.locator(".tree-node__name", { hasText: new RegExp(`^${name}$`) }),
      });
    await node("Violin").locator(".tree-node__chevron").click();
    await expect(node("Duets")).toBeVisible();
    await node("Piano").click();
    const files = page.locator(".file-list__item[data-path]");
    await expect(files).toHaveCount(SHELVES[0].files.length);
    await files.nth(2).click();
    await files.nth(4).click({ modifiers: ["Shift"] });
    await page.mouse.move(0, 0);
    await shot(page, "main-folder");
  });

  test("ビューワーの見開きと 3 ページ表示（左綴じ）", async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 760 });
    await openWithMock(
      page,
      `/viewer.html?archive=${encodeURIComponent(VIEWER_BOOK)}`,
      OPTIONS,
      "viewer-1",
    );
    const info = page.locator(".spread-viewer__info");
    await expect(info).toBeVisible();
    // 表紙の次の見開き（曲名とテンポ表記のあるページから）を出す
    await page.keyboard.press("Space");
    await expect(info).toHaveText("2–3 / 24");
    await imagesLoaded(page);
    await page.mouse.move(0, 0);
    await shot(page, "viewer-spread");

    await page.getByRole("button", { name: "ファイルを移動", exact: true }).click();
    await expect(page.locator(".subfolder-panel__chip").first()).toBeVisible();
    await page.mouse.move(0, 0);
    await shot(page, "viewer-move-panel");
    await page.getByRole("button", { name: "ファイルを移動", exact: true }).click();
    await expect(page.locator(".subfolder-panel")).toHaveCount(0);

    await page.getByRole("button", { name: "3ページ表示", exact: true }).click();
    await expect(page.locator(".spread-viewer__cell img")).toHaveCount(3);
    // 3 ページ表示では表紙も組に入る（1–3）ので、1 組送って五線譜だけの 4–6 を出す
    await expect(info).toHaveText("1–3 / 24");
    await page.keyboard.press("Space");
    await expect(info).toHaveText("4–6 / 24");
    await imagesLoaded(page);
    await page.mouse.move(0, 0);
    await shot(page, "viewer-triple");
  });

  test("設定ウィンドウ", async ({ page }) => {
    // 実際のウィンドウの大きさ（settings_window.rs の inner_size）
    await page.setViewportSize({ width: 560, height: 600 });
    await openWithMock(page, "/settings.html", OPTIONS, "settings");
    await expect(page.getByRole("heading", { name: "キーの割り当て" })).toBeVisible();
    await shot(page, "settings");
  });
});
