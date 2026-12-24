// PDF の表示。モックの read_file_bytes に、テストの中で作った本物の PDF を返させる。
import { expect, test, type ViewerWindow } from "./helpers";
import { LANDSCAPE_PT, makePdf, PORTRAIT_PT, pdfOf } from "./pdf-fixtures";

const P = PORTRAIT_PT;
const L = LANDSCAPE_PT;
const TREE = {
  "/d": ["a.zip", "b.pdf", "c.pdf", "d.zip", "e.pdf", "sub/"],
  "/d/sub": ["s.zip"],
};
const PDFS = {
  "/d/b.pdf": pdfOf([P, P, P, P, P]),
  "/d/c.pdf": pdfOf([P, P, P]),
  "/d/e.pdf": pdfOf([P, P, P, P, P, P, P]),
};
const base = { tree: TREE, pdfs: PDFS, viewerFile: "/d/b.pdf" };
test.use({ mockOptions: base });

async function waitPages(viewer: ViewerWindow) {
  return viewer.settledPages();
}

/** 読み込み中の画面の文言が出たあと消えるまで待つ */
async function pdfReads(viewer: ViewerWindow): Promise<string[]> {
  return (await viewer.calls("read_file_bytes")).map((c) => String(c.path));
}

test.describe("P1 レンダリングと静的アセット", () => {
  test.use({
    mockOptions: {
      ...base,
      pdfs: {
        ...PDFS,
        "/d/b.pdf": makePdf({
          pages: [
            { ...P, text: "Hello", japanese: "日本語のテキスト" },
            { ...P, text: "Two" },
          ],
        }),
      },
    },
  });

  test("worker・CMap・標準フォントがビルドした画面で読め、ページが画像になる", async ({
    page,
    viewer,
  }) => {
    // fixture より前のリクエストも拾うため、読み直す
    const requests: { url: string; status: number }[] = [];
    page.on("response", (r) => {
      if (/pdfjs|pdf\.worker/.test(r.url())) requests.push({ url: r.url(), status: r.status() });
    });
    const consoleMsgs: string[] = [];
    page.on("console", (m) => consoleMsgs.push(`${m.type()}: ${m.text()}`));
    await page.reload();
    await expect(viewer.position()).toHaveText("1 / 2");
    const src = await page.locator(".spread-viewer__cell img").first().getAttribute("src");
    expect(src?.startsWith("data:image/png;base64,")).toBe(true);
    expect(requests.find((r) => /UniJIS-UCS2-H\.bcmap$/.test(r.url))?.status).toBe(200);
    expect(requests.find((r) => /pdf\.worker/.test(r.url))?.status).toBe(200);
    expect(consoleMsgs.filter((m) => /fake worker|Unable to load|CMap/i.test(m))).toEqual([]);
    // 日本語の行に黒い画素があるか（CMap が無いと字が出ない）
    const dark = await page.evaluate(async () => {
      const img = document.querySelector(".spread-viewer__cell img") as HTMLImageElement;
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext("2d") as CanvasRenderingContext2D;
      ctx.drawImage(img, 0, 0);
      // 日本語の行: y = height/2 - 60 (pt) → 画像では scale 2、上下反転
      const y = Math.round((420 - (420 / 2 - 60)) * 2) - 40;
      const data = ctx.getImageData(40, y, 500, 60).data;
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] < 80 && data[i + 1] < 80) n++;
      return { n, w: img.naturalWidth, h: img.naturalHeight };
    });
    expect(dark.w).toBe(600);
    expect(dark.n).toBeGreaterThan(50);
  });
});

test.describe("P2 読み方向の既定", () => {
  test("保存値が無ければ LTR（1 ページ目は単独、次は 2,3 が左から）", async ({ viewer }) => {
    await expect(viewer.directionButton()).toHaveAttribute("aria-label", /左から右。/);
    await viewer.page.keyboard.press("ArrowRight");
    expect(await waitPages(viewer)).toEqual([2, 3]);
  });

  test.describe("保存した RTL が優先", () => {
    test.use({
      mockOptions: {
        ...base,
        viewerSettings: { width: 1200, height: 900, readingDirection: "rtl" },
      },
    });
    test("RTL で並ぶ", async ({ viewer }) => {
      await expect(viewer.directionButton()).toHaveAttribute("aria-label", /右から左。/);
      await viewer.page.keyboard.press("ArrowLeft");
      expect(await waitPages(viewer)).toEqual([3, 2]);
    });
  });
});

test.describe("P3 開けなかった PDF の worker", () => {
  const cases: [string, string][] = [
    ["壊れている", Buffer.from("not a pdf at all").toString("base64")],
    ["パスワード", makePdf({ pages: [P], encrypted: true })],
  ];
  for (const [name, pdf] of cases) {
    test.describe(name, () => {
      test.use({ mockOptions: { ...base, pdfs: { ...PDFS, "/d/b.pdf": pdf } } });

      test(`${name}: 開けなかったときも、pdf.js の worker が閉じる`, async ({ viewer }) => {
        let created = 0;
        let closed = 0;
        viewer.page.on("worker", (worker) => {
          created++;
          worker.on("close", () => closed++);
        });
        await viewer.page.reload();
        await expect(viewer.notice()).toHaveAttribute("role", "alert");
        expect(created).toBe(1);
        await expect.poll(() => closed).toBe(1);
      });
    });
  }
});

test.describe("P3 開けない PDF", () => {
  const cases: [string, Record<string, unknown>, RegExp][] = [
    [
      "壊れている",
      { pdfs: { ...PDFS, "/d/b.pdf": Buffer.from("not a pdf at all").toString("base64") } },
      /この PDF ファイルは壊れているか、PDF 形式ではありません/,
    ],
    [
      "パスワード",
      { pdfs: { ...PDFS, "/d/b.pdf": makePdf({ pages: [P], encrypted: true }) } },
      /パスワードで保護された PDF は開けません/,
    ],
    ["見つからない", { pdfs: { "/d/c.pdf": PDFS["/d/c.pdf"] } }, /ファイルが見つかりません/],
    [
      "読めない",
      { broken: { "/d/b.pdf": "Failed to read file: Permission denied (os error 13)" } },
      /ファイルを読み取る権限がありません/,
    ],
    [
      "フォルダ（その他の失敗）",
      { broken: { "/d/b.pdf": "Failed to read file: Is a directory (os error 21)" } },
      /PDF を開けませんでした/,
    ],
  ];
  for (const [name, extra, summary] of cases) {
    test.describe(name, () => {
      test.use({ mockOptions: { ...base, ...extra } });
      test(`${name}: 一次文と詳細、前後・閉じる・ゴミ箱`, async ({ viewer }) => {
        await expect(viewer.notice()).toHaveAttribute("role", "alert");
        await expect(viewer.notice().locator(".viewer-notice__title")).toHaveText(summary);
        const detail = await viewer.notice().locator(".viewer-notice__detail").textContent();
        expect(detail?.length).toBeGreaterThan(0);
        await expect(viewer.page.getByRole("button", { name: "前のファイル" })).toBeEnabled();
        await expect(viewer.page.getByRole("button", { name: "次のファイル" })).toBeEnabled();
        await viewer.page.keyboard.press("Meta+Backspace");
        await viewer.confirmTrash();
        await expect.poll(() => viewer.folderContents("/d")).not.toContain("b.pdf");
        // 次（c.pdf）へ移る
        await expect.poll(() => pdfReads(viewer)).toContain("/d/c.pdf");
        await expect(viewer.position()).toHaveText("1 / 3");
        await viewer.page.getByRole("button", { name: "前のファイル", exact: true }).click();
        await expect.poll(() => viewer.currentFile()).toBe("a.zip");
      });
    });
  }

  test.describe("ページが無い", () => {
    test.use({
      mockOptions: {
        ...base,
        pdfs: { ...PDFS, "/d/b.pdf": makePdf({ pages: [] }) },
      },
    });
    test("この PDF にはページがありません", async ({ viewer }) => {
      await expect(viewer.notice()).toContainText("この PDF にはページがありません");
      await viewer.page.getByRole("button", { name: "閉じる" }).click();
      expect(await viewer.closed()).toBe(true);
    });
  });
});

test.describe("P4 表示モード・横長・移動パネル", () => {
  test.use({
    mockOptions: {
      ...base,
      pdfs: {
        ...PDFS,
        "/d/b.pdf": pdfOf([P, P, L, P, P, P, P, P]),
        "/d/sub/b.pdf": pdfOf([P, P, L, P, P, P, P, P]),
      },
    },
  });

  for (const dir of ["ltr", "rtl"] as const) {
    test(`${dir}: 単ページ・見開き・3 ページ・ウィンドウ追従と横長の単独表示`, async ({
      viewer,
    }) => {
      if (dir === "rtl") await viewer.directionButton().click();
      const fwd = dir === "ltr" ? "ArrowRight" : "ArrowLeft";
      const order = (xs: number[]) => (dir === "ltr" ? xs : [...xs].reverse());
      // 見開き: [1] [2] [3(横長)] [4,5]
      expect(await waitPages(viewer)).toEqual([1]);
      await viewer.page.keyboard.press(fwd);
      expect(await waitPages(viewer)).toEqual([2]);
      await viewer.page.keyboard.press(fwd);
      expect(await waitPages(viewer)).toEqual([3]);
      await viewer.page.keyboard.press(fwd);
      expect(await waitPages(viewer)).toEqual(order([4, 5]));
      await expect(viewer.progress()).toHaveAttribute("aria-valuenow", /.+/);

      await viewer.button("単ページ表示").click();
      expect(await waitPages(viewer)).toEqual([4]);
      await viewer.button("3ページ表示").click();
      const triple = await waitPages(viewer);
      expect(triple.length).toBe(3);
      await viewer.button("ウィンドウ追従表示").click();
      const fit = await waitPages(viewer);
      expect(fit.length).toBeGreaterThan(0);
      expect(fit).toContain(4);
      // 保存
      await expect.poll(async () => (await viewer.savedSettings())?.viewMode).toBe("fit");
      await expect
        .poll(async () => (await viewer.savedSettings())?.readingDirection)
        .toBe(dir === "rtl" ? "rtl" : undefined);
    });
  }

  test("移動パネルで PDF を動かすと同じページから再開する", async ({ viewer }) => {
    await viewer.page.keyboard.press("ArrowRight");
    await viewer.settledPages();
    await viewer.page.keyboard.press("ArrowRight");
    await viewer.settledPages();
    await expect(viewer.position()).toHaveText("3 / 8");
    expect(await viewer.shownPages()).toEqual([3]);
    await viewer.button("ファイルを移動").click();
    await viewer.page.locator(".subfolder-panel__chip", { hasText: "sub" }).click();
    await expect
      .poll(() => viewer.calls("move_file"))
      .toEqual([{ src: "/d/b.pdf", destDir: "/d/sub" }]);
    // モックは移動先のパスの PDF を持たないので、移動先でも同じ中身を返させる
    await expect.poll(() => pdfReads(viewer)).toContain("/d/sub/b.pdf");
    await expect(viewer.position()).toHaveText(/^3 \/ /);
    expect(await viewer.settledPages()).toEqual([3]);
  });
});

test.describe("P5 前後の移動で前の状態を出さない", () => {
  test("PDF → PDF（5 → 3 → 7 ページ）で、前のページ数を出さない", async ({ viewer }) => {
    await expect(viewer.position()).toHaveText("1 / 5");
    await viewer.page.keyboard.press("Alt+ArrowDown");
    await expect(viewer.position()).toHaveText("1 / 3");
    await viewer.page.keyboard.press("Alt+ArrowDown");
    await expect.poll(() => viewer.currentFile()).toBe("d.zip");
    await viewer.page.keyboard.press("Alt+ArrowDown");
    await expect(viewer.position()).toHaveText("1 / 7");
    const titles = (await viewer.calls("plugin:window|set_title")).map((c) => c.value);
    // 移った先のファイル名に、前のファイルのページ数を付けたタイトルを出さない
    const withCount = titles.filter((t) => /\[/.test(String(t)));
    expect(withCount).toEqual([
      "b.pdf [1/5] - mekuri",
      "c.pdf [1/3] - mekuri",
      "d.zip [1/10] - mekuri",
      "e.pdf [1/7] - mekuri",
    ]);
  });

  test("PDF → アーカイブ → 同じ PDF: 戻った直後に、破棄済みの文書でレンダリングしない", async ({
    page,
    viewer,
  }) => {
    await expect(viewer.position()).toHaveText("1 / 5");
    await page.evaluate(() => {
      const w = window as unknown as { __SEEN__: string[] };
      w.__SEEN__ = [];
      new MutationObserver(() => {
        const t = document.body.innerText;
        if (/画像を読み込めませんでした|PDF document not loaded/.test(t)) w.__SEEN__.push(t);
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    // b.pdf → c.pdf → d.zip → c.pdf と動かすと、c.pdf → d.zip → c.pdf になる
    await viewer.page.keyboard.press("Alt+ArrowDown");
    await expect(viewer.position()).toHaveText("1 / 3");
    await viewer.page.keyboard.press("Alt+ArrowDown");
    await expect.poll(() => viewer.currentFile()).toBe("d.zip");
    await expect(viewer.position()).toHaveText("1 / 10");
    const before = await page.evaluate(
      () => (window as unknown as { __MOCK_CALLS__: unknown[] }).__MOCK_CALLS__.length,
    );
    await viewer.page.keyboard.press("Alt+ArrowUp");
    await expect(viewer.position()).toHaveText("1 / 3");
    const after = await page.evaluate(
      (n) =>
        (
          window as unknown as { __MOCK_CALLS__: { cmd: string; args: Record<string, unknown> }[] }
        ).__MOCK_CALLS__
          .slice(n)
          .filter((c) => c.cmd === "plugin:window|set_title" || c.cmd === "read_file_bytes")
          .map((c) => `${c.cmd} ${JSON.stringify(c.args.value ?? c.args.path)}`),
      before,
    );
    const seen = await page.evaluate(() => (window as unknown as { __SEEN__: string[] }).__SEEN__);
    // 2 回目の読み込み（read_file_bytes）より前に、ページ数つきのタイトルを付けていないこと
    const firstRead = after.findIndex((s) => s.startsWith("read_file_bytes"));
    const staleTitles = after.slice(0, firstRead).filter((s) => /\[\d+\/\d+\]/.test(s));
    expect(staleTitles).toEqual([]);
    expect(seen).toEqual([]);
  });

  test("アーカイブ → PDF", async ({ viewer }) => {
    await viewer.page.keyboard.press("Alt+ArrowUp");
    await expect.poll(() => viewer.currentFile()).toBe("a.zip");
    await expect(viewer.position()).toHaveText("1 / 10");
    await viewer.page.keyboard.press("Alt+ArrowDown");
    await expect(viewer.position()).toHaveText("1 / 5");
  });

  test.describe("壊れた PDF → 正常な PDF → 壊れた PDF", () => {
    test.use({
      mockOptions: { ...base, broken: { "/d/c.pdf": "Invalid PDF structure." } },
    });
    test("前のエラーを持ち越さず、戻ったら再びエラー", async ({ viewer }) => {
      await expect(viewer.position()).toHaveText("1 / 5");
      await viewer.page.keyboard.press("Alt+ArrowDown");
      await expect(viewer.notice()).toContainText("壊れているか");
      await viewer.page.keyboard.press("Alt+ArrowDown");
      await expect(viewer.position()).toHaveText("1 / 10");
      await viewer.page.keyboard.press("Alt+ArrowUp");
      await expect(viewer.notice()).toContainText("壊れているか");
      await viewer.page.keyboard.press("Alt+ArrowUp");
      await expect(viewer.position()).toHaveText("1 / 5");
    });
  });
});

test.describe("P6 文書の破棄・速いページ送り", () => {
  test.use({
    mockOptions: {
      ...base,
      pdfs: {
        ...PDFS,
        // 大きいページ（scale 2 で 4000x5600 の canvas）にして、レンダリングを遅くする
        "/d/b.pdf": pdfOf(Array.from({ length: 12 }, () => ({ width: 2000, height: 2800 }))),
      },
    },
  });

  test("ファイルを切り替えるたびに pdf.js の worker が閉じる（destroy）", async ({
    page,
    viewer,
  }) => {
    const created: string[] = [];
    const closed: string[] = [];
    page.on("worker", (w) => {
      created.push(w.url());
      w.on("close", () => closed.push(w.url()));
    });
    await page.reload();
    await expect(viewer.position()).toHaveText("1 / 12");
    await viewer.page.keyboard.press("Alt+ArrowDown"); // c.pdf
    await expect(viewer.position()).toHaveText("1 / 3");
    await viewer.page.keyboard.press("Alt+ArrowDown"); // d.zip
    await expect(viewer.position()).toHaveText("1 / 10");
    await expect.poll(() => closed.length).toBe(2);
    expect(created.length).toBe(2);
  });

  test("レンダリングの途中で次へ・次へ・次のファイルへ", async ({ page, viewer }) => {
    await expect(viewer.position()).toHaveText("1 / 12");
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
    await expect(viewer.position()).toHaveText("8–9 / 12");
    expect(await waitPages(viewer)).toEqual([8, 9]);
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Alt+ArrowDown");
    await expect(viewer.position()).toHaveText("1 / 3");
    expect(await waitPages(viewer)).toEqual([1]);
    await expect(page.locator(".spread-viewer__error")).toHaveCount(0);
  });

  test("1 枚の画像に保持するのは表示中の組だけ（img の数）", async ({ page, viewer }) => {
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press("ArrowRight");
      await viewer.settledPages();
    }
    await expect(page.locator("img")).toHaveCount(2);
  });
});

test.describe("P4 ゴミ箱（表示中の PDF）", () => {
  test("Delete → 確認 → 次の PDF（c.pdf）を 1 ページ目から開く", async ({ viewer }) => {
    await viewer.page.keyboard.press("ArrowRight");
    await expect(viewer.position()).toHaveText("2–3 / 5");
    await viewer.page.keyboard.press("Delete");
    await viewer.confirmTrash();
    await expect.poll(() => viewer.folderContents("/d")).not.toContain("b.pdf");
    await expect(viewer.position()).toHaveText("1 / 3");
    await expect.poll(() => viewer.title()).toBe("c.pdf [1/3] - mekuri");
  });
});
