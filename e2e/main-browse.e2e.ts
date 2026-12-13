import { expect, openWithMock, test } from "./helpers";

test.describe("お気に入りの登録と削除", () => {
  test.describe("フォルダ選択ダイアログ", () => {
    test.use({ mockOptions: { dialog: "/m/manga/作者A" } });

    test("選んだフォルダを登録し、そのお気に入りを開く", async ({ main }) => {
      await main.toolbarButton("フォルダを追加").click();
      await expect(main.favorite("作者A")).toBeVisible();
      expect(await main.favorites()).toEqual(["/m/manga", "/m/mag", "/m/manga/作者A"]);
      await expect(main.favorite("作者A")).toHaveAttribute("aria-current", "true");
      expect(await main.treeNames()).toEqual(["完結", "連載中"]);
      await expect(main.file("a1.zip")).toBeVisible();
    });

    test("登録済みのフォルダは増やさず、そのお気に入りを開く", async ({ main }) => {
      await main.toolbarButton("フォルダを追加").click();
      await main.favorite("manga").click();
      await main.toolbarButton("フォルダを追加").click();
      await expect(main.favorite("作者A")).toHaveAttribute("aria-current", "true");
      expect(await main.favorites()).toEqual(["/m/manga", "/m/mag", "/m/manga/作者A"]);
    });
  });

  test("ダイアログをキャンセルしたら、何も変わらない", async ({ main }) => {
    await main.favorite("manga").click();
    await main.toolbarButton("フォルダを追加").click();
    await expect(main.favorite("manga")).toHaveAttribute("aria-current", "true");
    expect(await main.favorites()).toEqual(["/m/manga", "/m/mag"]);
  });

  test("ツリーのメニューから登録でき、2 回目は増えない", async ({ main }) => {
    await main.favorite("manga").click();
    for (let i = 0; i < 2; i++) {
      await main.treeNode("作者A").click({ button: "right" });
      await main.menuItem("お気に入りに追加").click();
      await expect(main.favorite("作者A")).toBeVisible();
    }
    expect(await main.favorites()).toEqual(["/m/manga", "/m/mag", "/m/manga/作者A"]);
    // 開いているお気に入りは変わらない
    await expect(main.favorite("manga")).toHaveAttribute("aria-current", "true");
  });

  test("選んでいないお気に入りを外しても、表示中のお気に入りはそのまま", async ({ main }) => {
    await main.favorite("manga").click();
    await main.favorite("mag").click({ button: "right" });
    await main.menuItem("お気に入りから削除").click();
    await expect(main.favorite("mag")).toHaveCount(0);
    expect(await main.favorites()).toEqual(["/m/manga"]);
    expect(await main.treeNames()).toEqual(["作者A", "作者B", "空フォルダ"]);
  });

  test("表示中のお気に入りを外すと、ツリー・一覧・検索・タイトルも閉じる", async ({ main }) => {
    await main.openAuthorA();
    await main.favorite("manga").click({ button: "right" });
    await main.menuItem("お気に入りから削除").click();
    await expect(main.favorite("manga")).toHaveCount(0);
    await expect(main.page.locator('[aria-label="フォルダツリー"]')).toHaveCount(0);
    await expect(main.file("a1.zip")).toHaveCount(0);
    await expect(main.searchBox()).toBeDisabled();
    await expect(main.toolbarButton("再読み込み")).toBeDisabled();
    await expect
      .poll(async () => (await main.calls("plugin:window|set_title")).at(-1)?.value)
      .toBe("mekuri");
  });

  test.describe("保存に失敗する", () => {
    test.use({ mockOptions: { dialog: "/m/manga/作者A" }, expectedConsoleError: /disk full/ });

    test("ダイアログからの登録の失敗を知らせる", async ({ main }) => {
      await main.setMock("fail", "plugin:store|set", "disk full");
      await main.toolbarButton("フォルダを追加").click();
      await expect(main.alerts()).toContainText("お気に入りを保存できませんでした: disk full");
      await expect(main.favorite("作者A")).toHaveCount(0);
    });

    test("ツリーのメニューからの登録の失敗を知らせる", async ({ main }) => {
      await main.favorite("manga").click();
      await main.setMock("fail", "plugin:store|set", "disk full");
      await main.treeNode("作者A").click({ button: "right" });
      await main.menuItem("お気に入りに追加").click();
      await expect(main.alerts()).toContainText("お気に入りを保存できませんでした: disk full");
      // 失敗が解けたあとにやり直せて、前の失敗の表示は消える
      await main.setMock("fail", "plugin:store|set", null);
      await main.treeNode("作者A").click({ button: "right" });
      await main.menuItem("お気に入りに追加").click();
      await expect(main.favorite("作者A")).toBeVisible();
      await expect(main.alerts()).toHaveCount(0);
    });

    test("外すときの失敗を知らせ、一覧には残す", async ({ main }) => {
      await main.favorite("manga").click();
      await main.setMock("fail", "plugin:store|set", "disk full");
      await main.favorite("mag").click({ button: "right" });
      await main.menuItem("お気に入りから削除").click();
      await expect(main.alerts()).toContainText("お気に入りを保存できませんでした: disk full");
      await expect(main.favorite("mag")).toBeVisible();
    });
  });
});

test.describe("フォルダツリー", () => {
  test("シェブロン・ダブルクリック・← → で開閉し、サブフォルダの無いフォルダにはシェブロンが無い", async ({
    main,
  }) => {
    await main.favorite("manga").click();
    expect(await main.treeNames()).toEqual(["作者A", "作者B", "空フォルダ"]);
    await expect(main.chevron("作者A")).toHaveCount(1);
    await expect(main.chevron("作者B")).toHaveCount(0);
    await expect(main.chevron("空フォルダ")).toHaveCount(0);
    await expect(main.treeNode("作者A")).toHaveAttribute("aria-expanded", "false");

    await main.chevron("作者A").click();
    expect(await main.treeNames()).toEqual(["作者A", "完結", "連載中", "作者B", "空フォルダ"]);
    await expect(main.treeNode("作者A")).toHaveAttribute("aria-expanded", "true");
    await main.chevron("作者A").click();
    expect(await main.treeNames()).toEqual(["作者A", "作者B", "空フォルダ"]);

    await main.treeNode("作者A").dblclick();
    await expect(main.treeNode("完結")).toBeVisible();
    await main.treeNode("作者A").focus();
    await main.page.keyboard.press("ArrowLeft");
    await expect(main.treeNode("完結")).toHaveCount(0);
    await main.page.keyboard.press("ArrowRight");
    await expect(main.treeNode("完結")).toBeVisible();
  });

  test("Enter でフォルダを選び、↑ ↓ Home End で項目を移る", async ({ main }) => {
    await main.favorite("manga").click();
    await main.treeNode("作者A").focus();
    await main.page.keyboard.press("ArrowDown");
    await expect(main.treeNode("作者B")).toBeFocused();
    await main.page.keyboard.press("Enter");
    await expect(main.file("b1.zip")).toBeVisible();
    expect(await main.selectedTreeNodes().allTextContents()).toEqual(["作者B"]);
    await main.page.keyboard.press("End");
    await expect(main.treeNode("空フォルダ")).toBeFocused();
    await main.page.keyboard.press("Home");
    await expect(main.treeNode("作者A")).toBeFocused();
    await main.page.keyboard.press("ArrowUp");
    await expect(main.treeNode("作者A")).toBeFocused();
  });

  test("サブフォルダの無いフォルダは、→ やダブルクリックでも開いた表示にならず、読み込みもしない", async ({
    main,
  }) => {
    await main.favorite("manga").click();
    const before = (await main.calls("read_directory")).length;
    const icon = await main.treeNode("作者B").locator(".tree-node__icon").innerHTML();
    await main.treeNode("作者B").focus();
    await main.page.keyboard.press("ArrowRight");
    await main.treeNode("作者B").dblclick();
    // ダブルクリックの 1 回目のクリックで選ばれるので、一覧の読み込みは 1 回ある
    await expect(main.file("b1.zip")).toBeVisible();
    expect(await main.treeNode("作者B").locator(".tree-node__icon").innerHTML()).toBe(icon);
    const reads = (await main.calls("read_directory")).slice(before).map((c) => c.path);
    expect(reads).toEqual(["/m/manga/作者B"]);
  });

  test("読み込むのは、選んだお気に入りの直下と、展開したフォルダの直下だけ", async ({ main }) => {
    await main.favorite("manga").click();
    await expect(main.treeNode("作者A")).toBeVisible();
    // ツリーと一覧が、それぞれお気に入りの直下を読む
    expect((await main.calls("read_directory")).map((c) => c.path)).toEqual([
      "/m/manga",
      "/m/manga",
    ]);
    await main.chevron("作者A").click();
    await expect(main.treeNode("完結")).toBeVisible();
    await main.chevron("作者A").click();
    await main.chevron("作者A").click();
    await expect(main.treeNode("完結")).toBeVisible();
    // 開き直しでは読み直さない
    expect((await main.calls("read_directory")).map((c) => c.path)).toEqual([
      "/m/manga",
      "/m/manga",
      "/m/manga/作者A",
    ]);
  });

  test.describe("隠しフォルダだけを持つフォルダ", () => {
    test.use({
      mockOptions: {
        tree: { "/r": ["H/", ".git/"], "/r/H": [".cache/"], "/r/H/.cache": [], "/r/.git": [] },
        favorites: ["/r"],
      },
    });

    test("隠しフォルダは出さず、シェブロンも出さない", async ({ main }) => {
      await main.favorite("r").click();
      expect(await main.treeNames()).toEqual(["H"]);
      await expect(main.chevron("H")).toHaveCount(0);
    });
  });

  test.describe("読み込みが遅い", () => {
    const tree = {
      "/r": ["X/", "Y/"],
      "/r/X": ["x1/"],
      "/r/X/x1": [],
      "/r/Y": ["y1/"],
      "/r/Y/y1": [],
      "/s": ["S1/"],
      "/s/S1": [],
    };
    test.use({ mockOptions: { tree, favorites: ["/r", "/s"] } });

    test("読み込みの途中でお気に入りを切り替えると、あとに選んだほうのツリーが出る", async ({
      main,
    }) => {
      await main.setMock("delay", "read_directory", 400);
      await main.favorite("r").click();
      await main.favorite("s").click();
      await expect(main.treeNode("S1")).toBeVisible();
      await main.page.waitForTimeout(600);
      expect(await main.treeNames()).toEqual(["S1"]);
    });

    test("お気に入りを切り替えたら、読み込みが終わるまで前のお気に入りのツリーを出さない", async ({
      main,
    }) => {
      await main.favorite("r").click();
      await main.chevron("X").click();
      await expect(main.treeNode("x1")).toBeVisible();
      await main.setMock("delay", "read_directory", 400);
      await main.favorite("s").click();
      await expect(main.page.locator(".folder-tree-loading")).toHaveText("読み込み中...");
      expect(await main.treeNames()).toEqual([]);
      await expect(main.treeNode("S1")).toBeVisible();
    });

    test("遅い展開の途中で別のフォルダを展開しても、両方が開く", async ({ main }) => {
      await main.favorite("r").click();
      await expect(main.treeNode("X")).toBeVisible();
      await main.setMock("delay", "read_directory", 500);
      await main.chevron("X").click();
      await main.setMock("delay", "read_directory", null);
      await main.chevron("Y").click();
      await expect(main.treeNode("y1")).toBeVisible();
      await expect(main.treeNode("x1")).toBeVisible();
      expect(await main.treeNames()).toEqual(["X", "x1", "Y", "y1"]);
    });

    test("展開の途中でお気に入りを切り替えても、前のお気に入りのツリーは出ない", async ({
      main,
    }) => {
      await main.favorite("r").click();
      await expect(main.treeNode("X")).toBeVisible();
      await main.setMock("delay", "read_directory", 500);
      await main.chevron("X").click();
      await main.setMock("delay", "read_directory", null);
      await main.favorite("s").click();
      await expect(main.treeNode("S1")).toBeVisible();
      await main.page.waitForTimeout(700);
      expect(await main.treeNames()).toEqual(["S1"]);
    });

    test("展開の途中で再読み込みしても、増えたフォルダが消えない", async ({ main }) => {
      await main.favorite("r").click();
      await expect(main.treeNode("X")).toBeVisible();
      await main.addFolder("/r", ["X/", "Y/", "Z/"]);
      await main.addFolder("/r/Z", []);
      await main.setMock("delay", "read_directory", 500);
      await main.chevron("X").click();
      await main.setMock("delay", "read_directory", null);
      await main.toolbarButton("再読み込み").click();
      await expect(main.treeNode("Z")).toBeVisible();
      await expect(main.treeNode("x1")).toBeVisible();
      expect(await main.treeNames()).toEqual(["X", "x1", "Y", "Z"]);
    });
  });

  test.describe("読み込みに失敗する", () => {
    test.use({
      mockOptions: { favorites: ["/m/later", "/m/manga"] },
      expectedConsoleError: /Failed to read directory|Failed to load/,
    });

    test("お気に入りを読めないときは理由を出し、読めるようになったら再読み込みで戻る", async ({
      main,
    }) => {
      await main.favorite("later").click();
      await expect(main.page.locator(".folder-tree-error")).toContainText(
        "フォルダを読み込めませんでした",
      );
      await expect(main.page.locator(".file-list__message--error")).toContainText(
        "読み込めませんでした",
      );
      // 読み込みを繰り返さない（ツリーと一覧で 1 回ずつ）
      await main.page.waitForTimeout(500);
      expect((await main.calls("read_directory")).length).toBe(2);

      await main.addFolder("/m/later", ["sub/", "n1.zip"]);
      await main.addFolder("/m/later/sub", []);
      await main.toolbarButton("再読み込み").click();
      await expect(main.treeNode("sub")).toBeVisible();
      await expect(main.file("n1.zip")).toBeVisible();
    });

    test("展開に失敗したフォルダは開いた表示にせず、あとで開き直せる", async ({ main }) => {
      await main.favorite("manga").click();
      await main.setMock("fail", "read_directory", "Failed to read directory: denied");
      await main.chevron("作者A").click();
      await expect(main.treeNode("作者A")).toHaveAttribute("aria-expanded", "false");
      await main.setMock("fail", "read_directory", null);
      await main.chevron("作者A").click();
      await expect(main.treeNode("完結")).toBeVisible();
    });
  });

  test("再読み込みで、外で増えた・消えたサブフォルダとシェブロンが合う", async ({ main }) => {
    await main.favorite("manga").click();
    await main.treeNode("空フォルダ").click();
    await main.addFolder("/m/manga/空フォルダ", ["新/"]);
    await main.addFolder("/m/manga/空フォルダ/新", []);
    await main.toolbarButton("再読み込み").click();
    await expect(main.chevron("空フォルダ")).toHaveCount(1);

    await main.chevron("作者A").click();
    await main.treeNode("作者A").click();
    await expect(main.treeNode("完結")).toBeVisible();
    await main.addFolder("/m/manga/作者A", ["a1.zip"]);
    await main.toolbarButton("再読み込み").click();
    await expect(main.treeNode("完結")).toHaveCount(0);
    await expect(main.chevron("作者A")).toHaveCount(0);
  });

  test("再読み込みは、選んでいるフォルダに関係なく、ツリー全体を取り直す", async ({ main }) => {
    await main.favorite("manga").click();
    await main.chevron("作者A").click();
    await main.chevron("完結").click();
    await main.treeNode("連載中").click();
    await expect(main.treeNode("シリーズX")).toBeVisible();

    // 選んでいるフォルダ（連載中）とは別の場所で、フォルダが増えたり消えたりする
    await main.addFolder("/m/manga", ["作者A/", "作者C/", "空フォルダ/"]);
    await main.addFolder("/m/manga/作者C", []);
    await main.addFolder("/m/manga/作者A", ["完結/", "連載中/", "休載中/", "a1.zip"]);
    await main.addFolder("/m/manga/作者A/休載中", []);
    await main.addFolder("/m/manga/作者A/完結", ["シリーズX/", "シリーズY/", "k1.zip"]);
    await main.addFolder("/m/manga/作者A/完結/シリーズY", []);
    await main.toolbarButton("再読み込み").click();

    await expect(main.treeNode("作者C")).toBeVisible();
    expect(await main.treeNames()).toEqual([
      "作者A",
      "休載中",
      "完結",
      "シリーズX",
      "シリーズY",
      "連載中",
      "作者C",
      "空フォルダ",
    ]);
    // 選択と、一覧の中身はそのまま
    expect(await main.selectedTreeNodes().allTextContents()).toEqual(["連載中"]);
    await expect(main.fileNames()).toHaveText(["a1.zip", "r2.zip"]);
  });

  test("再読み込みのとき、外で消されたフォルダは、開いていた中身ごとツリーから消える", async ({
    main,
  }) => {
    await main.favorite("manga").click();
    await main.chevron("作者A").click();
    await main.chevron("完結").click();
    await expect(main.treeNode("シリーズX")).toBeVisible();
    // 完結 が、中身ごと外で消された
    await main.page.evaluate(() => {
      const fs = (window as unknown as { __MOCK_FS__: Record<string, string[]> }).__MOCK_FS__;
      fs["/m/manga/作者A"] = fs["/m/manga/作者A"].filter((c) => c !== "完結/");
      delete fs["/m/manga/作者A/完結"];
      delete fs["/m/manga/作者A/完結/シリーズX"];
    });
    await main.toolbarButton("再読み込み").click();
    await expect(main.treeNode("完結")).toHaveCount(0);
    expect(await main.treeNames()).toEqual(["作者A", "連載中", "作者B", "空フォルダ"]);
  });

  test("開いているフォルダのサブフォルダが外で全部消えたら、お気に入りの再読み込みで子も消える", async ({
    main,
  }) => {
    await main.favorite("manga").click();
    await main.chevron("作者A").click();
    await expect(main.treeNode("完結")).toBeVisible();
    await main.addFolder("/m/manga/作者A", ["a1.zip"]);
    // 何も選んでいないので、お気に入りの直下を読み直す
    await main.toolbarButton("再読み込み").click();
    await expect(main.chevron("作者A")).toHaveCount(0);
    expect(await main.treeNames()).toEqual(["作者A", "作者B", "空フォルダ"]);
  });

  test("空だと分かっていたフォルダに外でサブフォルダが増えたら、シェブロンから開ける", async ({
    main,
  }) => {
    await main.favorite("manga").click();
    // 空フォルダを読み直して、子が 0 件であることを覚えさせる
    await main.treeNode("空フォルダ").click();
    await main.toolbarButton("再読み込み").click();
    await main.addFolder("/m/manga/空フォルダ", ["新/"]);
    await main.addFolder("/m/manga/空フォルダ/新", []);
    // フォルダの選択を外して、お気に入りの直下を読み直すと、シェブロンが出る
    await main.favorite("manga").click();
    await main.toolbarButton("再読み込み").click();
    await main.chevron("空フォルダ").click();
    await expect(main.treeNode("新")).toBeVisible();
  });

  test("最後のサブフォルダを消したフォルダに外でサブフォルダが増えたら、再読み込みのあと開ける", async ({
    main,
  }) => {
    await main.favorite("manga").click();
    await main.chevron("作者A").click();
    await main.chevron("完結").click();
    await expect(main.treeNode("シリーズX")).toBeVisible();
    await main.askToTrashFolder("シリーズX");
    await main.confirmTrash();
    await expect(main.treeNode("シリーズX")).toHaveCount(0);
    await expect(main.chevron("完結")).toHaveCount(0);

    await main.addFolder("/m/manga/作者A/完結", ["新シリーズ/", "k1.zip"]);
    await main.addFolder("/m/manga/作者A/完結/新シリーズ", []);
    await main.treeNode("作者A").click();
    await main.toolbarButton("再読み込み").click();
    await main.chevron("完結").click();
    await expect(main.treeNode("新シリーズ")).toBeVisible();
  });

  test.describe("サブフォルダが隠しフォルダだけのフォルダ", () => {
    test.use({
      mockOptions: {
        tree: {
          "/r": ["A/"],
          "/r/A": [".cache/"],
          "/r/A/.cache": ["deep/"],
          "/r/A/.cache/deep": ["d1.zip"],
        },
        favorites: ["/r"],
        recentFolders: [
          { folder: "/r/A/.cache/deep", file: "/r/A/.cache/deep/d1.zip", openedAt: 1 },
        ],
      },
    });

    test("最近開いたフォルダから中へ移っても、開いた表示のまま閉じられなくならない", async ({
      main,
    }) => {
      const closedIcon = async () => {
        await main.favorite("r").click();
        return main.treeNode("A").locator(".tree-node__icon").innerHTML();
      };
      const closed = await closedIcon();
      await main.page.getByRole("button", { name: "最近" }).click();
      await main.page.locator(".recent-folders__item").first().click();
      await expect(main.file("d1.zip")).toBeVisible();
      expect(await main.treeNode("A").locator(".tree-node__icon").innerHTML()).toBe(closed);
    });
  });

  test.describe("名前に \\ を含むフォルダ（macOS では名前に使える）", () => {
    test.use({
      mockOptions: {
        tree: {
          "/r": ["AC\\DC/", "other/"],
          "/r/AC\\DC": ["live/"],
          "/r/AC\\DC/live": ["l1.zip"],
          "/r/other": [],
        },
        favorites: ["/r"],
      },
    });

    test("検索から中のフォルダへ移ると、ツリーがそこまで開く", async ({ main }) => {
      await main.favorite("r").click();
      await main.searchBox().fill("live");
      await main.matchedFolder("live").click();
      await expect(main.file("l1.zip")).toBeVisible();
      expect(await main.treeNames()).toEqual(["AC\\DC", "live", "other"]);
      expect(await main.selectedTreeNodes().allTextContents()).toEqual(["live"]);
    });
  });

  test("再読み込みを押したあとも、お気に入りの切り替えで読み込みを重ねない", async ({ main }) => {
    await main.favorite("manga").click();
    await main.toolbarButton("再読み込み").click();
    await expect(main.treeNode("作者A")).toBeVisible();
    const before = (await main.calls("read_directory")).length;
    await main.favorite("mag").click();
    await expect(main.treeNode("月刊Y")).toBeVisible();
    await main.page.waitForTimeout(300);
    // ツリーと一覧で 1 回ずつ
    expect((await main.calls("read_directory")).slice(before).map((c) => c.path)).toEqual([
      "/m/mag",
      "/m/mag",
    ]);
  });

  test("メニューは 1 つだけ開く", async ({ main }) => {
    await main.openAuthorA();
    await main.favorite("mag").click({ button: "right" });
    await main.treeNode("作者B").click({ button: "right" });
    await expect(main.page.locator(".context-menu")).toHaveCount(1);
    await expect(main.menuItem("お気に入りに追加")).toBeVisible();
    await main.file("a1.zip").click({ button: "right" });
    await expect(main.page.locator(".context-menu")).toHaveCount(1);
    await expect(main.menuItem("お気に入りに追加")).toHaveCount(0);
  });
});

test.describe("ファイル一覧の表示", () => {
  test("アーカイブと PDF だけを出し、件数を見出しに出す", async ({ main }) => {
    await main.openAuthorA();
    await expect(main.fileNames()).toHaveText(["a1.zip", "a2.zip", "a3.zip", "a4.cbz", "a5.pdf"]);
    await expect(main.page.locator(".file-list__count")).toHaveText("5 件");
    await expect(main.page.getByLabel("並び順")).toBeVisible();
    // PDF は別のアイコン
    const icon = (name: string) => main.file(name).locator("svg").first().innerHTML();
    expect(await icon("a1.zip")).toBe(await icon("a4.cbz"));
    expect(await icon("a5.pdf")).not.toBe(await icon("a1.zip"));

    await main.treeNode("空フォルダ").click();
    await expect(main.page.locator(".file-list__message")).toHaveText(
      "このフォルダにアーカイブや PDF はありません",
    );
    await main.favorite("mag").click();
    await expect(main.page.locator(".file-list__count")).toHaveText("1 件");
    // 1 件のときは並べ替えの欄を出さない
    await expect(main.page.getByLabel("並び順")).toHaveCount(0);
  });

  test.describe("名前の並び", () => {
    test.use({
      mockOptions: {
        tree: { "/r": ["v10.zip", "V2.zip", "b/", "v1.zip", "A10/", "a2/", "v02.pdf"] },
        favorites: ["/r"],
      },
    });

    test("フォルダもファイルも、数字は数値として、大文字と小文字は区別せずに並ぶ", async ({
      main,
    }) => {
      await main.favorite("r").click();
      expect(await main.treeNames()).toEqual(["a2", "A10", "b"]);
      await expect(main.fileNames()).toHaveText(["v1.zip", "v02.pdf", "V2.zip", "v10.zip"]);
    });
  });

  test("フォルダの切り替えが速いとき、あとに選んだフォルダの中身が出る", async ({ main }) => {
    await main.favorite("manga").click();
    await expect(main.treeNode("作者A")).toBeVisible();
    await main.setMock("delay", "read_directory", 400);
    await main.treeNode("作者A").click();
    await main.setMock("delay", "read_directory", null);
    await main.treeNode("作者B").click();
    await expect(main.fileNames()).toHaveText(["b1.zip", "b2.zip"]);
    await main.page.waitForTimeout(600);
    await expect(main.fileNames()).toHaveText(["b1.zip", "b2.zip"]);
  });

  test.describe("ファイルの多いフォルダ", () => {
    const names = Array.from({ length: 80 }, (_, i) => `f${String(i + 1).padStart(2, "0")}.zip`);
    test.use({
      mockOptions: { tree: { "/r": names }, favorites: ["/r"], delay: { read_directory: 30 } },
    });

    test("別のウィンドウでファイルが消えても、スクロールの位置とフォーカスを保つ", async ({
      main,
    }) => {
      await main.favorite("r").click();
      await main.file("f70.zip").click();
      const items = main.page.locator(".file-list__items");
      const before = await items.evaluate((el) => el.scrollTop);
      expect(before).toBeGreaterThan(0);
      await main.trashedElsewhere("/r", "f01.zip");
      await expect(main.file("f01.zip")).toHaveCount(0);
      await expect(main.file("f70.zip")).toBeFocused();
      expect(await items.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      expect(await main.selectedFiles()).toEqual(["f70.zip"]);
    });

    test.describe("ゴミ箱への移動に失敗する", () => {
      test.use({ expectedConsoleError: null });

      test("あとで別の理由で一覧が読み直されても、フォーカスを一覧へ動かさない", async ({
        main,
      }) => {
        await main.favorite("r").click();
        await main.file("f70.zip").click();
        await main.setMock("fail", "trash_files", "Operation not permitted");
        await main.page.keyboard.press("Delete");
        await main.confirmTrash();
        await expect(main.alerts()).toContainText("ゴミ箱に移動できませんでした");
        // フォーカスをほかへ移してから、別のウィンドウでの変更が届く
        await main.searchBox().focus();
        await main.page.evaluate(() => (document.activeElement as HTMLElement).blur());
        await main.trashedElsewhere("/r", "f01.zip");
        await expect(main.file("f01.zip")).toHaveCount(0);
        expect(await main.page.evaluate(() => document.activeElement?.tagName)).toBe("BODY");
      });
    });

    test("検索結果の中でゴミ箱へ移したあとも、そのまま ↑ ↓ で続けられる", async ({ main }) => {
      await main.favorite("r").click();
      await main.searchBox().fill("f7");
      // 検索結果が出てから選ぶ（出る前に押すと、通常の一覧で消すことになる）
      await expect(main.page.locator(".file-list__header-title")).toContainText("検索結果");
      // 実際の IPC と同じく、フォルダの読み直しより検索のやり直しのほうが遅れて返るようにする
      await main.setMock("delay", "search_directory", 80);
      await main.file("f72.zip").click();
      await main.page.keyboard.press("Delete");
      await main.confirmTrash();
      await expect(main.file("f72.zip")).toHaveCount(0);
      await expect(main.file("f73.zip")).toBeFocused();
      await main.page.keyboard.press("ArrowDown");
      await expect.poll(() => main.selectedFiles()).toEqual(["f74.zip"]);
    });

    test("ゴミ箱へ移しているあいだに検索欄へ移ったら、終わってもフォーカスを奪わない", async ({
      main,
    }) => {
      await main.favorite("r").click();
      await main.file("f70.zip").click();
      await main.setMock("delay", "trash_files", 300);
      await main.page.keyboard.press("Delete");
      await main.confirmTrash();
      await main.searchBox().focus();
      await expect(main.file("f70.zip")).toHaveCount(0);
      await main.page.waitForTimeout(200);
      await expect(main.searchBox()).toBeFocused();
    });

    test("Delete でゴミ箱へ移したあと、そのまま ↑ ↓ で続けられる", async ({ main }) => {
      await main.favorite("r").click();
      await main.file("f70.zip").click();
      await main.page.keyboard.press("Delete");
      await main.confirmTrash();
      await expect(main.file("f70.zip")).toHaveCount(0);
      // 消した項目のあった位置（次の f71.zip）にフォーカスが移り、そこから続けられる
      await expect(main.file("f71.zip")).toBeFocused();
      await main.page.keyboard.press("ArrowDown");
      await expect.poll(() => main.selectedFiles()).toEqual(["f72.zip"]);
      expect(
        await main.page.locator(".file-list__items").evaluate((el) => el.scrollTop),
      ).toBeGreaterThan(0);
    });
  });
});

test.describe("ファイルを開く", () => {
  test("クリックは選ぶだけで、ダブルクリックでビューワーを開く。PDF も同じ", async ({ main }) => {
    await main.openAuthorA();
    await main.file("a1.zip").click();
    expect(await main.openedViewers()).toEqual([]);
    await main.file("a1.zip").dblclick();
    await main.file("a5.pdf").dblclick();
    await expect
      .poll(async () => (await main.openedViewers()).map((v) => v.name))
      .toEqual(["a1.zip", "a5.pdf"]);
  });

  test("すでに開いているファイルは、新しく開かずにそのウィンドウを前に出す", async ({ main }) => {
    await main.openAuthorA();
    await main.file("a1.zip").dblclick();
    await expect.poll(async () => (await main.openedViewers()).length).toBe(1);
    await main.file("a1.zip").dblclick();
    await expect.poll(() => main.focusedViewers()).toEqual(["a1.zip"]);
    expect((await main.openedViewers()).map((v) => v.name)).toEqual(["a1.zip"]);

    // 別のフォルダの同じ名前のファイルは、別のウィンドウ
    await main.chevron("作者A").click();
    await main.treeNode("連載中").click();
    await main.file("a1.zip").dblclick();
    await expect.poll(async () => (await main.openedViewers()).length).toBe(2);
  });
});

test.describe("ビューワーが前後のファイルへ移ったあとに開く", () => {
  test("いま表示中のファイルで判定する。移った先は前に出し、元のファイルは新しく開く", async ({
    main,
  }) => {
    await main.openAuthorA();
    await main.file("a1.zip").dblclick();
    await expect.poll(async () => (await main.openedViewers()).length).toBe(1);
    // a1.zip のウィンドウで、次の a2.zip へ移った
    await main.viewerMoved("/m/manga/作者A/a1.zip", "/m/manga/作者A/a2.zip");

    // a2.zip は、そのウィンドウを前に出す（2 枚目を作らない）
    await main.file("a2.zip").dblclick();
    await expect.poll(() => main.focusedViewers()).toEqual(["a2.zip"]);
    expect((await main.openedViewers()).map((v) => v.name)).toEqual(["a1.zip"]);

    // a1.zip はどこにも出ていないので、新しいウィンドウで開く
    await main.file("a1.zip").dblclick();
    await expect
      .poll(async () => (await main.openedViewers()).map((v) => v.name))
      .toEqual(["a1.zip", "a1.zip"]);
    const labels = (await main.calls("plugin:webview|create_webview_window")).map(
      (c) => (c.options as { label: string }).label,
    );
    expect(new Set(labels).size).toBe(2);

    // どちらも、もう一度開こうとすると前に出るだけ
    await main.file("a1.zip").dblclick();
    await main.file("a2.zip").dblclick();
    await expect.poll(() => main.focusedViewers()).toEqual(["a2.zip", "a1.zip", "a2.zip"]);
    expect((await main.openedViewers()).length).toBe(2);
  });

  test("まとめて開いた直後（ウィンドウができる前）にもう一度開いても、2 枚目のラベルを作らない", async ({
    main,
  }) => {
    await main.openAuthorA();
    await main.setMock("delay", "plugin:webview|create_webview_window", 300);
    await main.file("a1.zip").click();
    await main.file("a3.zip").click({ modifiers: ["Shift"] });
    await main.page.keyboard.press("Enter");
    // 3 つを頼み終えたが、どのウィンドウもまだできていない
    await expect.poll(async () => (await main.calls("claim_viewer_label")).length).toBe(3);
    await main.file("a1.zip").dblclick();
    await expect.poll(async () => (await main.openedViewers()).length).toBe(4);

    const labels = (await main.calls("plugin:webview|create_webview_window")).map(
      (c) => (c.options as { label: string }).label,
    );
    // 4 回目は 1 回目と同じラベル。実機では同じラベルのウィンドウは作れないので、2 枚目はできない
    expect(labels[3]).toBe(labels[0]);
    expect(new Set(labels).size).toBe(3);

    // ウィンドウができたあとは、前に出すだけになる
    await main.setMock("delay", "plugin:webview|create_webview_window", null);
    await expect
      .poll(() =>
        main.page.evaluate(
          () =>
            new Set((window as unknown as { __MOCK_WINDOWS__: string[] }).__MOCK_WINDOWS__).size,
        ),
      )
      .toBe(4);
    await main.file("a2.zip").dblclick();
    await expect.poll(() => main.focusedViewers()).toEqual(["a2.zip"]);
  });

  test("Enter でまとめて開くときも、表示中のファイルは前に出すだけ", async ({ main }) => {
    await main.openAuthorA();
    await main.file("a2.zip").dblclick();
    await expect.poll(async () => (await main.openedViewers()).length).toBe(1);
    await main.file("a1.zip").click();
    await main.file("a3.zip").click({ modifiers: ["Shift"] });
    await main.page.keyboard.press("Enter");
    await expect
      .poll(async () => (await main.openedViewers()).map((v) => v.name))
      .toEqual(["a2.zip", "a1.zip", "a3.zip"]);
    expect(await main.focusedViewers()).toEqual(["a2.zip"]);
  });
});

test.describe("7z のファイル", () => {
  test.use({
    mockOptions: {
      tree: { "/r": ["a.7z", "b.zip", "sub/"], "/r/sub": ["c.7z"] },
      favorites: ["/r"],
    },
  });

  test("開けないので、一覧にも検索にも出さない", async ({ main }) => {
    await main.favorite("r").click();
    await expect(main.fileNames()).toHaveText(["b.zip"]);
    await main.searchBox().fill("7z");
    await expect(main.page.locator(".file-list__message")).toHaveText("一致するものがありません");
  });
});

test.describe("カラム幅", () => {
  test("境界をドラッグして変えられ、どちらの列も最小幅より狭くならず、離すと保存する", async ({
    main,
  }) => {
    await main.favorite("manga").click();
    const tree = main.page.locator(".app__tree-column");
    const files = main.page.locator(".app__file-column");
    const handle = main.page.locator(".app__resize-handle");
    const width = async (column: typeof tree) => (await column.boundingBox())?.width;
    const dragTo = async (x: number) => {
      const box = await handle.boundingBox();
      if (!box) throw new Error("resize handle is not visible");
      await main.page.mouse.move(box.x + 2, box.y + 100);
      await main.page.mouse.down();
      await main.page.mouse.move(x, box.y + 100, { steps: 4 });
      await main.page.mouse.up();
    };
    const saved = () =>
      main.page.evaluate(
        () =>
          (
            window as unknown as {
              __MOCK_STORE__: { treeColumnWidth?: number };
            }
          ).__MOCK_STORE__.treeColumnWidth,
      );

    expect(await width(tree)).toBe(300);
    await dragTo(600);
    expect(await width(tree)).toBe(420);
    await expect.poll(saved).toBe(420);
    await dragTo(0);
    expect(await width(tree)).toBe(150);
    await dragTo(5000);
    expect(await width(files)).toBe(150);
    await expect.poll(saved).toBe(await width(tree));
  });
});

test.describe("検索", () => {
  test("フォルダとファイルを名前で探し、大文字と小文字は区別しない", async ({ main }) => {
    await main.favorite("manga").click();
    await main.searchBox().fill("A1");
    await expect(main.fileNames()).toHaveText(["a1.zip", "a1.zip"]);
    await expect(main.page.locator(".file-list__group-label")).toHaveText(["ファイル 2 件"]);
    await expect(main.page.locator(".folder-tree__search-count")).toHaveText("0 件");

    await main.searchBox().fill("シリーズ");
    await expect(main.matchedFolder("シリーズX")).toContainText("作者A/完結");
    await expect(main.resultFolder("シリーズX")).toBeVisible();
    await expect(main.page.locator(".file-list__group-label")).toHaveText(["フォルダ 1 件"]);

    await main.searchBox().fill("どこにも無い名前");
    await expect(main.page.locator(".file-list__message")).toHaveText("一致するものがありません");
  });

  test("結果が届くまでは「検索中…」を出し、前のフォルダの一覧を結果のように見せない", async ({
    main,
  }) => {
    await main.openAuthorA();
    await expect(main.file("a1.zip")).toBeVisible();
    await main.setMock("delay", "search_directory", 1500);
    await main.searchBox().fill("a1");
    const pending = main.page.locator(".file-list__message--loading");
    await expect(pending).toHaveText("「a1」を検索中…");
    await expect(main.page.locator(".file-list__header")).toContainText("検索結果");
    await expect(main.file("a2.zip")).toHaveCount(0);
    await expect(main.fileNames()).toHaveText(["a1.zip", "a1.zip"], { timeout: 5000 });
    await expect(pending).toHaveCount(0);

    // 結果が出たあとに検索語を変えたときも、前の結果を新しい結果のように見せない
    await main.searchBox().fill("シリーズ");
    await expect(pending).toHaveText("「シリーズ」を検索中…");
    await expect(main.resultFolder("シリーズX")).toBeVisible({ timeout: 5000 });
  });

  test("一致したフォルダとファイルは、見出しで分けて、それぞれの件数を出す", async ({ main }) => {
    await main.favorite("manga").click();
    await main.searchBox().fill("x");
    const labels = main.page.locator(".file-list__group-label");
    await expect(labels).toHaveText([/^フォルダ \d+ 件$/, /^ファイル \d+ 件$/]);
    const [folders, files] = await labels.allTextContents();
    expect(Number(folders.match(/\d+/)?.[0])).toBe(
      await main.page.locator(".file-list__item:not([data-path])").count(),
    );
    expect(Number(files.match(/\d+/)?.[0])).toBe(await main.fileNames().count());
    // ファイルの一覧（選べるもの）には、フォルダを入れない
    await expect(
      main.page
        .getByRole("listbox", { name: "一致したファイル" })
        .locator(".file-list__item:not([data-path])"),
    ).toHaveCount(0);
  });

  test("別のフォルダにある同じ名前のファイルは、場所で見分けられる", async ({ main }) => {
    await main.favorite("manga").click();
    await main.searchBox().fill("a1");
    await expect(main.fileAt("/m/manga/作者A/a1.zip")).toContainText("作者A");
    await expect(main.fileAt("/m/manga/作者A/連載中/a1.zip")).toContainText("作者A/連載中");
  });

  test("隠しファイルと、アーカイブでも PDF でもないファイルは出さない", async ({ main }) => {
    await main.favorite("manga").click();
    await main.searchBox().fill("メモ");
    await expect(main.page.locator(".file-list__message")).toHaveText("一致するものがありません");
    await main.searchBox().fill("DS_");
    await expect(main.page.locator(".file-list__message")).toHaveText("一致するものがありません");
  });

  test("検索語の前後の空白は無視し、空白だけでは検索しない", async ({ main }) => {
    await main.favorite("manga").click();
    await main.searchBox().fill("  作者B ");
    await expect(main.matchedFolder("作者B")).toBeVisible();
    expect((await main.calls("search_directory")).at(-1)?.query).toBe("作者B");

    await main.searchBox().fill("   ");
    await expect(main.treeNode("作者A")).toBeVisible();
    await main.page.waitForTimeout(500);
    expect((await main.calls("search_directory")).length).toBe(1);
  });

  test("Esc と × で検索を抜け、元のフォルダの一覧へ戻る", async ({ main }) => {
    await main.openAuthorA();
    await main.searchBox().fill("k1");
    await expect(main.file("k1.zip")).toBeVisible();
    await main.searchBox().press("Escape");
    await expect(main.searchBox()).toHaveValue("");
    await expect(main.file("a1.zip")).toBeVisible();

    await main.searchBox().fill("k1");
    await expect(main.file("k1.zip")).toBeVisible();
    await main.page.getByRole("button", { name: "検索をクリア" }).click();
    await expect(main.file("a1.zip")).toBeVisible();
  });

  test("一致したフォルダを選ぶと、検索を抜けてツリーがそこまで開く", async ({ main }) => {
    await main.favorite("manga").click();
    await main.searchBox().fill("シリーズ");
    await main.matchedFolder("シリーズX").click();
    await expect(main.searchBox()).toHaveValue("");
    await expect(main.fileNames()).toHaveText(["x1.zip", "x2.zip", "x3.zip"]);
    expect(await main.treeNames()).toEqual([
      "作者A",
      "完結",
      "シリーズX",
      "連載中",
      "作者B",
      "空フォルダ",
    ]);
    expect(await main.selectedTreeNodes().allTextContents()).toEqual(["シリーズX"]);
  });

  test("お気に入りを切り替えると検索を抜ける", async ({ main }) => {
    await main.favorite("manga").click();
    await main.searchBox().fill("a1");
    await expect(main.fileNames()).toHaveText(["a1.zip", "a1.zip"]);
    await main.favorite("mag").click();
    await expect(main.searchBox()).toHaveValue("");
    await expect(main.fileNames()).toHaveText(["m1.pdf"]);
  });

  test("前の検索語の遅い結果は、あとの検索語の結果を上書きしない", async ({ main }) => {
    await main.favorite("manga").click();
    await main.setMock("delay", "search_directory", 600);
    await main.searchBox().fill("作者");
    await main.page.waitForTimeout(350);
    await main.setMock("delay", "search_directory", null);
    await main.searchBox().fill("k1");
    await expect(main.fileNames()).toHaveText(["k1.zip"]);
    await main.page.waitForTimeout(700);
    await expect(main.fileNames()).toHaveText(["k1.zip"]);
  });

  test("続けて入力しているあいだは検索せず、止まってから 1 回だけ検索する", async ({ main }) => {
    await main.favorite("manga").click();
    await main.searchBox().pressSequentially("k1.zip", { delay: 40 });
    await expect(main.fileNames()).toHaveText(["k1.zip"]);
    expect((await main.calls("search_directory")).map((c) => c.query)).toEqual(["k1.zip"]);
  });

  test.describe("検索に失敗する", () => {
    test.use({ expectedConsoleError: /Search failed/ });

    test("一致なしとは区別して、失敗を知らせる", async ({ main }) => {
      await main.favorite("manga").click();
      await main.setMock("fail", "search_directory", "Failed to search directory: denied");
      await main.searchBox().fill("a1");
      await expect(main.page.locator(".file-list__message--error")).toContainText(
        "検索できませんでした: Failed to search directory: denied",
      );
      await expect(main.page.locator(".file-list__message")).not.toContainText("一致するもの");

      // 失敗が解けたあとの検索では、失敗の表示を残さない
      await main.setMock("fail", "search_directory", null);
      await main.searchBox().fill("どこにも無い名前");
      await expect(main.page.locator(".file-list__message")).toHaveText("一致するものがありません");
    });
  });

  test.describe("階層の深いお気に入り", () => {
    const tree: Record<string, string[]> = { "/r": [] };
    for (let i = 1; i <= 60; i++) {
      const name = `d${String(i).padStart(2, "0")}`;
      tree["/r"].push(`${name}/`);
      tree[`/r/${name}`] = i === 60 ? ["target/"] : [];
    }
    tree["/r/d60/target"] = ["t1.zip"];
    test.use({ mockOptions: { tree, favorites: ["/r"] } });

    test("一致したフォルダへ移ると、ツリーの見える位置までスクロールする", async ({ main }) => {
      await main.favorite("r").click();
      await main.searchBox().fill("target");
      await main.matchedFolder("target").click();
      await expect(main.file("t1.zip")).toBeVisible();
      await expect(main.treeNode("target")).toBeInViewport();
    });
  });
});

test.describe("長いファイル名", () => {
  test.use({
    mockOptions: {
      tree: {
        "/m": ["長い/"],
        "/m/長い": [
          "[作者名] とても長い作品のタイトル 第01巻 〜サブタイトルがここに入る〜 (完全版) [Digital].zip",
          "[作者名] とても長い作品のタイトル 第02巻 〜サブタイトルがここに入る〜 (完全版) [Digital].pdf",
        ],
      },
      favorites: ["/m"],
    },
  });

  test("狭い列でも、ファイルの種類のアイコンを潰さない", async ({ main }) => {
    await main.page.setViewportSize({ width: 800, height: 600 });
    await main.favorite("m").click();
    await main.treeNode("長い").first().click();
    const icons = main.page.locator(".file-list__item[data-path] > svg");
    await expect(icons).toHaveCount(2);
    for (const box of await icons.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().width),
    )) {
      expect(box).toBeGreaterThanOrEqual(14);
    }
  });
});

test.describe("空の状態の案内", () => {
  test.describe("お気に入りが 1 つも無い初回", () => {
    test("ファイルの列で、何を追加すればよいかと「フォルダを追加」を出す", async ({ page }) => {
      // main のフィクスチャはお気に入りが出るまで待つので、ここでは直接開く
      await openWithMock(page, "/index.html", { favorites: [], recentFolders: [] });
      const column = page.locator(".file-list");
      await expect(column).toContainText(
        "漫画や PDF（ZIP・CBZ・RAR・PDF）の入ったフォルダを追加すると、ここに並びます",
      );
      await expect(column).not.toContainText("左の一覧からお気に入りのフォルダを選んでください");
      await column.getByRole("button", { name: "フォルダを追加" }).click();
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              (window as unknown as { __MOCK_CALLS__: { cmd: string }[] }).__MOCK_CALLS__.filter(
                (c) => c.cmd === "plugin:dialog|open",
              ).length,
          ),
        )
        .toBe(1);
    });
  });

  test.describe("お気に入りはあるが、何も選んでいない", () => {
    test.use({ mockOptions: { recentFolders: [] } });

    test("左の一覧からお気に入りを選ぶよう案内する", async ({ main }) => {
      await expect(main.page.locator(".file-list")).toContainText(
        "左の一覧からお気に入りのフォルダを選んでください",
      );
    });
  });

  test("直下にサブフォルダしか無いときは、左のツリーでフォルダを選ぶよう案内する", async ({
    main,
  }) => {
    await main.favorite("manga").click();
    await expect(main.page.locator(".file-list__message")).toHaveText(
      "このフォルダの直下にはアーカイブや PDF がありません。左のツリーでフォルダを選ぶと、その中のファイルが出ます",
    );
    await main.treeNode("空フォルダ").click();
    await expect(main.page.locator(".file-list__message")).toHaveText(
      "このフォルダにアーカイブや PDF はありません",
    );
  });
});

test.describe("並べ替えに使っている値", () => {
  const MB = 1024 * 1024;
  test.use({
    mockOptions: {
      fileMeta: {
        "/m/manga/作者A/a1.zip": { modified_ms: new Date(2026, 0, 5).getTime(), size: 3 * MB },
        "/m/manga/作者A/a2.zip": { modified_ms: new Date(2026, 5, 20).getTime(), size: 12 * MB },
        "/m/manga/作者A/a3.zip": { modified_ms: new Date(2025, 10, 1).getTime(), size: 512 * 1024 },
        "/m/manga/作者A/a4.cbz": { modified_ms: null, size: null },
        "/m/manga/作者A/a5.pdf": { modified_ms: new Date(2026, 11, 8).getTime(), size: 800 },
      },
    },
  });

  test("更新日時・サイズの順では行の右に値を出し、名前の順では出さない", async ({ main }) => {
    await main.openAuthorA();
    const meta = (name: string) => main.file(name).locator(".file-list__meta");
    await expect(meta("a1.zip")).toHaveCount(0);

    await main.page.getByLabel("並び順").selectOption("size");
    await expect(meta("a1.zip")).toHaveText("3.0 MB");
    await expect(meta("a2.zip")).toHaveText("12 MB");
    await expect(meta("a3.zip")).toHaveText("512 KB");
    await expect(meta("a5.pdf")).toHaveText("800 B");
    // 値が分からないファイルには出さない
    await expect(meta("a4.cbz")).toHaveCount(0);

    await main.page.getByLabel("並び順").selectOption("modified");
    await expect(meta("a2.zip")).toHaveText("2026/06/20");
    await expect(meta("a3.zip")).toHaveText("2025/11/01");

    await main.page.getByLabel("並び順").selectOption("name");
    await expect(main.page.locator(".file-list__meta")).toHaveCount(0);
  });
});
