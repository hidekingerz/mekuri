# 開いた日時の記録 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ビューワーで本を開くたびに、本ごとの最後に開いた日時を保存し、移動・ゴミ箱で付け替え、初回起動で既存の記録から補う（画面は変えない）。

**Architecture:** 新しい `src/api/lastOpened.ts` が `lastOpened:<パス>` の読み書きを持つ。付け替えと削除は、今 `readingPosition:` を付け替えている `api/favoriteBooks` の `relocateBook` / `removeBooksAt` の中で行う。記録はビューワーの `useBookProgress` が、開くパスが変わるたびに書く。補いは `src/api/seedLastOpened.ts`（`favoriteBooks` との循環 import を避けるため別ファイル）を、メインウィンドウの起動処理から 1 回呼ぶ。

**Tech Stack:** TypeScript, React 19, `@tauri-apps/plugin-store`, Vitest（happy-dom）

**Spec:** `docs/superpowers/specs/2026-12-13-bookstore-redesign-design.md` の「1. 開いた日時の記録」

## Global Constraints

- キーは `lastOpened:<パス>`、値はミリ秒の数値（`Date.now()`）。項目ごとに別のキーにする（まとめて読み書きしない）
- 件数の上限は設けない（古いものを消す処理を作らない）
- 「開いた」はビューワーがその本を表示したとき。最初に開いたときと、前後のファイルへ移ったとき。ネストしたアーカイブは外側のファイルのパス
- 開いた記録は、読んだ位置の保存の条件（調べ終える前・読了済みを先頭で開き直した）に関係なく書く
- mekuri の中で動かしたら記録も動かす。ゴミ箱に移したら消す（パス自身とその下）。ドライブが外れていて見つからなくても消さない
- 補いは初回の起動で 1 回だけ。印のキーは `lastOpenedSeeded`。本棚の本は `bookProgress` の `readAt`、本棚にない本は `readingPosition:` の `readAt` を使う。すでに記録があれば新しいほうを残す
- ファイルの最終アクセス日時は使わない
- 画面は変えない
- コミットメッセージは英語。`git add` はファイルを 1 つずつ

## Review Focus

- 補いより先にビューワーで本を開いた（Finder から起動した直後など）とき、補いが新しい記録を古い `readAt` で上書きしない → Task 4 のテスト「keeps the newer of the existing record and the seed」
- 読めない値（数値でない・NaN）が `lastOpened:` に入っていても、読み込みや付け替えで落ちない → Task 1 のテスト「treats broken values as no record」
- フォルダごとゴミ箱に移したとき、その下の本の記録も消え、名前が前方一致するだけの別フォルダ（`/m/a` と `/m/ab`）の記録は残る → Task 1 のテスト「removes records at and inside the paths only」
- 同じ本を開き直しても（同じ `archivePath` のまま再描画）記録は 1 回で、別の本に移ったら新しいパスで書く → Task 3 のテスト
- 記録の保存が失敗しても、ビューワーで本は開ける（例外を投げない） → Task 3 のテスト「opens the book even when recording fails」

---

### Task 1: `lastOpened` の読み書き

**Files:**
- Create: `src/api/lastOpened.ts`
- Test: `src/api/lastOpened.test.ts`

**Interfaces:**
- Produces:
  - `recordOpened(path: string, now?: number): Promise<void>` — `now` の既定は `Date.now()`
  - `findLastOpened(path: string): Promise<number | null>` — 読めない値は null
  - `readAllLastOpened(): Promise<Map<string, number>>` — パス → 日時。読めない値は含めない（3 回目の平台で使う）
  - `moveLastOpened(from: string, to: string): Promise<void>` — 記録が無ければ何もしない。行き先にもっと新しい記録があれば残す（最終レビューで変更）
  - `removeLastOpenedAt(paths: string[]): Promise<void>` — 各パス自身とその下（`utils/paths` の `isSameOrInside`）
  - `setLastOpenedIfNewer(path: string, at: number): Promise<void>` — 既存の記録より新しいときだけ書く（Task 4 の補いで使う）

- [ ] **Step 1: Write the failing tests**（store の差し替えは `readingPositions.test.ts` と同じ `vi.mock("./store", …)` の Map を使う）

```ts
it("records the time a book was opened, keyed by path", async () => {
  await recordOpened("/b/a.zip", 5000);
  expect(store.get("lastOpened:/b/a.zip")).toBe(5000);
  expect(await findLastOpened("/b/a.zip")).toBe(5000);
  expect(await findLastOpened("/b/other.zip")).toBeNull();
});

it("treats broken values as no record", async () => {
  store.set("lastOpened:/b/x.zip", "yesterday");
  store.set("lastOpened:/b/y.zip", Number.NaN);
  await recordOpened("/b/a.zip", 1);
  expect(await findLastOpened("/b/x.zip")).toBeNull();
  expect(await readAllLastOpened()).toEqual(new Map([["/b/a.zip", 1]]));
});

it("keeps every record without a limit", async () => {
  for (let i = 0; i < 500; i++) await recordOpened(`/b/${i}.zip`, i);
  expect((await readAllLastOpened()).size).toBe(500);
});

it("moves a record to the new path and overwrites the destination", async () => {
  await recordOpened("/b/a.zip", 10);
  await recordOpened("/c/a.zip", 99);
  await moveLastOpened("/b/a.zip", "/c/a.zip");
  expect(store.has("lastOpened:/b/a.zip")).toBe(false);
  expect(store.get("lastOpened:/c/a.zip")).toBe(10);
  await moveLastOpened("/none.zip", "/d/none.zip");
  expect(store.has("lastOpened:/d/none.zip")).toBe(false);
});

it("removes records at and inside the paths only", async () => {
  await recordOpened("/m/a/1.zip", 1);
  await recordOpened("/m/ab/2.zip", 2);
  await recordOpened("/m/c.zip", 3);
  await removeLastOpenedAt(["/m/a", "/m/c.zip"]);
  expect([...(await readAllLastOpened()).keys()]).toEqual(["/m/ab/2.zip"]);
});

it("writes a seed only when it is newer than the existing record", async () => {
  await recordOpened("/b/a.zip", 100);
  await setLastOpenedIfNewer("/b/a.zip", 50);
  expect(store.get("lastOpened:/b/a.zip")).toBe(100);
  await setLastOpenedIfNewer("/b/a.zip", 200);
  await setLastOpenedIfNewer("/b/new.zip", 7);
  expect(store.get("lastOpened:/b/a.zip")).toBe(200);
  expect(store.get("lastOpened:/b/new.zip")).toBe(7);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm vitest run src/api/lastOpened.test.ts`
Expected: FAIL（モジュールが無い）

- [ ] **Step 3: Implement `src/api/lastOpened.ts`**（形は `readingPositions.ts` に合わせる。値の判定は `typeof v === "number" && Number.isFinite(v)`。先頭に、なぜ別キーで上限なしかを 2〜3 行のコメントで書く）

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm vitest run src/api/lastOpened.test.ts`
Expected: PASS

- [ ] **Step 5: Commit** — `Add store for the time each book was last opened`

### Task 2: 移動・ゴミ箱で記録を付け替える

**Files:**
- Modify: `src/api/favoriteBooks.ts`（`removeBooksAt` と `relocateBook`。今 `removeReadingPositionsAt` / `moveReadingPosition` を呼んでいる行の隣）
- Test: `src/api/favoriteBooks.test.ts`

**Interfaces:**
- Consumes: Task 1 の `moveLastOpened`, `removeLastOpenedAt`

- [ ] **Step 1: Write the failing tests**（`favoriteBooks.test.ts` の既存の store の差し替えをそのまま使う）

```ts
it("moves the last-opened record with the file, whether or not it is on the bookshelf", async () => {
  store.set("lastOpened:/m/a.zip", 10);
  await relocateFavoriteBook("/m/a.zip", "/n/a.zip");
  expect(store.has("lastOpened:/m/a.zip")).toBe(false);
  expect(store.get("lastOpened:/n/a.zip")).toBe(10);
});

it("forgets last-opened records at and inside trashed paths", async () => {
  store.set("lastOpened:/m/dir/a.zip", 1);
  store.set("lastOpened:/m/b.zip", 2);
  await removeFavoriteBooksAt(["/m/dir"]);
  expect(store.has("lastOpened:/m/dir/a.zip")).toBe(false);
  expect(store.get("lastOpened:/m/b.zip")).toBe(2);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm vitest run src/api/favoriteBooks.test.ts`
Expected: 新しい 2 件が FAIL

- [ ] **Step 3: `removeBooksAt` で `removeLastOpenedAt(paths)`、`relocateBook` で `moveLastOpened(oldPath, newPath)` を呼ぶ。両関数と `removeFavoriteBooksAt` / `relocateFavoriteBook` の doc コメントに「開いた記録も」を足す**（元に戻す移動は `moveBack.ts` が `relocateFavoriteBook` を呼ぶので、追加の作業は無い）

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm vitest run src/api/favoriteBooks.test.ts`
Expected: PASS

- [ ] **Step 5: Commit** — `Move and forget last-opened records with the files`

### Task 3: ビューワーで開いたときに記録する

**Files:**
- Modify: `src/hooks/useBookProgress.ts`（`archivePath` で動く `useEffect` の先頭）
- Test: `src/hooks/useBookProgress.test.tsx`

**Interfaces:**
- Consumes: Task 1 の `recordOpened`

- [ ] **Step 1: Write the failing tests**（`vi.mock("../api/lastOpened", () => ({ recordOpened: vi.fn(async () => {}) }))` を足す）

```ts
it("records that the book was opened, before the bookshelf lookup finishes", () => {
  mockedFind.mockReturnValue(new Promise(() => {})); // 調べ終わらない
  renderHook(() => useBookProgress("/b/a.zip"));
  expect(mockedRecordOpened).toHaveBeenCalledTimes(1);
  expect(mockedRecordOpened).toHaveBeenCalledWith("/b/a.zip");
});

it("records again with the new path when the viewer moves to another book, but not on re-render", () => {
  const { rerender } = renderHook(({ p }) => useBookProgress(p), { initialProps: { p: "/b/a.zip" } });
  rerender({ p: "/b/a.zip" });
  expect(mockedRecordOpened).toHaveBeenCalledTimes(1);
  rerender({ p: "/b/b.zip" });
  expect(mockedRecordOpened).toHaveBeenLastCalledWith("/b/b.zip");
  expect(mockedRecordOpened).toHaveBeenCalledTimes(2);
});

it("records even for a finished book reopened on the cover, where no position is saved", async () => {
  // 準備は既存のテスト「does not clear the finished mark when a finished book opens on the cover」と同じ
  // （読了済みの本棚の本を先頭の見開きで recordView する）。そのうえで:
  expect(mockedSave).not.toHaveBeenCalled();
  expect(mockedRecordOpened).toHaveBeenCalledWith("/b/a.zip");
});

it("opens the book even when recording fails", async () => {
  mockedRecordOpened.mockRejectedValueOnce(new Error("disk full"));
  const { result } = renderHook(() => useBookProgress("/b/a.zip"));
  await waitFor(() => expect(result.current.ready).toBe(true));
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm vitest run src/hooks/useBookProgress.test.tsx`
Expected: 新しいテストが FAIL

- [ ] **Step 3: `archivePath` が null でないとき、effect の先頭で `void recordOpened(path).catch((err) => console.error("Failed to record the opened time:", err))` を呼ぶ。フックの doc コメントに、開いた日時も記録することを 1 行足す**

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm vitest run src/hooks/useBookProgress.test.tsx`
Expected: PASS

- [ ] **Step 5: Commit** — `Record when the viewer opens a book`

### Task 4: 既存の記録から 1 回だけ補う

**Files:**
- Modify: `src/api/readingPositions.ts`（一覧を返す関数を足す）
- Create: `src/api/seedLastOpened.ts`
- Modify: `src/hooks/useMainWindowSetup.ts`（起動処理の effect で 1 回呼ぶ）
- Test: `src/api/seedLastOpened.test.ts`, `src/api/readingPositions.test.ts`

**Interfaces:**
- Consumes: Task 1 の `setLastOpenedIfNewer`。既存の `listFavoriteBooks(): Promise<ShelfItem[]>`（`ShelfItem = { book: FavoriteBook; progress: BookProgress | null }`）
- Produces:
  - `listReadingPositions(): Promise<Array<{ path: string; progress: BookProgress }>>`（`readingPositions.ts`。読めない値は除く）
  - `seedLastOpened(): Promise<void>`（`seedLastOpened.ts`）

- [ ] **Step 1: Write the failing tests**

`readingPositions.test.ts`:

```ts
it("lists the remembered positions with their paths, skipping broken values", async () => {
  await saveReadingPosition("/b/a.zip", prog(5));
  store.set("readingPosition:/b/bad.zip", { page: "x" });
  expect(await listReadingPositions()).toEqual([{ path: "/b/a.zip", progress: prog(5) }]);
});
```

`seedLastOpened.test.ts`（`./store` は Map で差し替え、`./favoriteBooks` の `listFavoriteBooks` は `vi.mock` で差し替える）:

```ts
it("seeds records from bookshelf progress and positions outside the bookshelf", async () => {
  mockedList.mockResolvedValue([
    { book: book("/s/a.zip"), progress: prog(1, 300) },
    { book: book("/s/unread.zip"), progress: null },
  ]);
  store.set("readingPosition:/o/b.zip", prog(2, 400));
  await seedLastOpened();
  expect(store.get("lastOpened:/s/a.zip")).toBe(300);
  expect(store.get("lastOpened:/o/b.zip")).toBe(400);
  expect(store.has("lastOpened:/s/unread.zip")).toBe(false);
  expect(store.get("lastOpenedSeeded")).toBe(true);
});

it("runs only once", async () => {
  mockedList.mockResolvedValue([]);
  await seedLastOpened();
  store.set("readingPosition:/o/later.zip", prog(1, 900));
  await seedLastOpened();
  expect(store.has("lastOpened:/o/later.zip")).toBe(false);
  expect(mockedList).toHaveBeenCalledTimes(1);
});

it("keeps the newer of the existing record and the seed", async () => {
  store.set("lastOpened:/o/b.zip", 9999); // 補いより先にビューワーで開いた
  store.set("readingPosition:/o/b.zip", prog(2, 400));
  mockedList.mockResolvedValue([]);
  await seedLastOpened();
  expect(store.get("lastOpened:/o/b.zip")).toBe(9999);
});

it("does not mark as seeded when reading the bookshelf fails, so it retries next launch", async () => {
  mockedList.mockRejectedValue(new Error("broken"));
  await expect(seedLastOpened()).rejects.toThrow();
  expect(store.has("lastOpenedSeeded")).toBe(false);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `pnpm vitest run src/api/seedLastOpened.test.ts src/api/readingPositions.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement**
  - `listReadingPositions` を `readingPositions.ts` に足す（`forgetOldest` と同じ `entries()` の読み方）
  - `seedLastOpened`：印があれば何もしない。本棚の各本（`progress` があるもの）と本棚の外の位置から `setLastOpenedIfNewer(path, progress.readAt)` を呼び、すべて終えてから印を `true` で書く。先頭に、なぜ別ファイルか（`favoriteBooks` との循環 import）と、`readAt` は最後にページを表示した時刻で、開いた時刻の代わりに使っていることをコメントで書く
  - `useMainWindowSetup` の起動処理の effect で `void seedLastOpened().catch((err) => console.error("Failed to seed last-opened records:", err))` を 1 回呼ぶ（ウィンドウの表示を待たせない）

- [ ] **Step 4: Run to verify they pass**

Run: `pnpm vitest run src/api/seedLastOpened.test.ts src/api/readingPositions.test.ts`
Expected: PASS

- [ ] **Step 5: Commit** — `Seed last-opened records once from existing reading progress`

### Task 5: ドキュメントと全体の確認

**Files:**
- Modify: `CLAUDE.md`（「設定永続化」の列挙に `lastOpened:<パス>`（本ごとの最後に開いた日時。上限なし）を足す。`api/` の列挙に `lastOpened, seedLastOpened` を足す）
- Modify: `docs/requirements.md`（FR-V23 の次に FR-V24 として、開いた日時の記録・付け替え・補い・画面には出さないことを書く）
- Modify: `docs/architecture.md`（`api/readingPositions` の行の次に `api/lastOpened` と `api/seedLastOpened` の行。`useBookProgress` の行に開いた日時の記録を足す）

- [ ] **Step 1: 上の 3 ファイルを書く**
- [ ] **Step 2: 全体の確認**

Run: `pnpm format && pnpm lint && npx tsc --noEmit && pnpm test && pnpm test:e2e`
Expected: すべて成功。e2e は 354 件のまま通る（画面は変えていない）

- [ ] **Step 3: Commit** — `Document last-opened records`
