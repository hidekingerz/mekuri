# お気に入りの本と続きから読む Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 本（ZIP・RAR・PDF）をお気に入りに登録し、メインウィンドウの本棚から表紙で選んで、覚えた位置の続きから読めるようにする。

**Architecture:** 登録と位置は tauri-plugin-store に本ごとの別キー（`favoriteBook:<id>`、`bookProgress:<id>`）で保存し、ウィンドウ間の同時保存で互いを消さない。表紙は画面側（canvas）で縮小して、Rust のコマンドでアプリのデータ用フォルダの `covers/<id>.jpg` に保存する。ビューワーは開いたファイルが登録済みなら位置を読み・書きし、メインウィンドウはファイル一覧の位置に本棚を出す。

**Tech Stack:** Tauri v2、React 19 + TypeScript、Vitest（happy-dom）、Playwright（`e2e/tauri-mock.js`）、Rust（`tempfile` でテスト）

**Spec:** `docs/superpowers/specs/2026-12-03-favorite-books-design.md`

## Global Constraints

- 位置を覚えるのはお気に入りの本だけ。登録していない本の開き方（表紙から）と、フォルダのお気に入りの動きは変えない
- 保存は本ごとに別のキー。ある本の保存が、ほかの本の登録や位置を書き換えない（read-modify-write の配列を作らない）
- 画面の文言（このとおりに使う）:
  - 登録・解除: `お気に入りの本に登録` / `お気に入りの本から外す`
  - 本棚の見出し: `お気に入りの本`、見出しのボタン: `本` / `最近`
  - 状態: `28 / 196`（1 始まりのページ番号 / 全ページ数）、`読了`、`見つかりません`
  - 見つからない本のメニュー: `場所を選び直す`
  - ビューワーの知らせ: `28 ページから開きました`、ボタン `最初から読む`
  - ゴミ箱の確認に足す行: `お気に入りの本 N 冊の登録も外します`
- 見た目は `src/styles/global.css` の既存の変数を使う（新しい色を足すときも変数にする）。画面の目安は https://claude.ai/artifact/WQ16LoBmu8PeUgY4kGDaAT の案 C と「どの案でも共通：ビューワー」
- CLAUDE.md の決まり: IPC は `api/`、フックは `hooks/`、純粋なロジックは `utils/`（Vitest）、Rust のロジックは `filesystem/`（Tauri 非依存）で `commands/` は委譲だけ。`git add` はファイルを 1 つずつ
- 各タスクの終わりに `pnpm lint`、`npx tsc --noEmit`、`pnpm test` を通す。Rust を変えたタスクは `cargo fmt`、`cargo clippy -- -D warnings`、`cargo test`（`src-tauri/` で）も通す

## Review Focus

1. 2 つのビューワーが別々の本を同時に読み進める → どちらの位置も残る（Task 2 のテスト `keeps both books when two books save progress concurrently`）
2. 保存した位置が全ページ数以上（中身が差し替わった）→ 表紙から開く（Task 1 `resumePageFor` のテスト）
3. ビューワーで読んでいる本を、メインウィンドウで外した → そのビューワーがページを送っても、登録や位置が復活しない（Task 2 `does not recreate progress for a removed book`）
4. 表紙のコマンドに `../` などを含む id が来る → 読み書きせずエラー（Task 3 `rejects ids that are not uuid`）
5. 覚えた中身（ネストの中のアーカイブ）がアーカイブから消えている → 選ぶ画面を出す（Task 1 `pickNestedEntry` のテスト）

---

### Task 1: 位置と本棚のロジック（utils）

**Files:**
- Create: `src/utils/favoriteBooks.ts`
- Test: `src/utils/favoriteBooks.test.ts`

**Interfaces:**
- Produces:
  - `type FavoriteBook = { id: string; path: string; addedAt: number }`
  - `type BookPosition = { page: number; pageCount: number; entry: string | null }`（`page` は 0 始まり。`entry` はネストの中のアーカイブ名、ふつうの本は null）
  - `type BookProgress = { position: BookPosition | null; finished: boolean; readAt: number }`
  - `type BookView = { firstPage: number; isLastSpread: boolean; pageCount: number; entry: string | null; now: number }`
  - `parseFavoriteBook(id: string, value: unknown): FavoriteBook | null`
  - `parseBookProgress(value: unknown): BookProgress | null`
  - `resumePageFor(progress: BookProgress | null, pageCount: number, entry: string | null): number`
  - `pickNestedEntry(progress: BookProgress | null, names: string[]): string | null`
  - `progressAfterView(prev: BookProgress | null, view: BookView): BookProgress | null`（null は「保存しない」）
  - `type ShelfStatus = { kind: "position"; page: number; pageCount: number } | { kind: "finished" } | { kind: "missing" } | { kind: "none" }`
  - `shelfStatus(progress: BookProgress | null, exists: boolean): ShelfStatus`
  - `sortShelf<T extends { book: FavoriteBook; progress: BookProgress | null }>(items: T[]): T[]`
  - `bookTitle(book: FavoriteBook, progress: BookProgress | null): string`（`海辺の工房 第3巻` / ネストは `星屑通信 合本 › 第2巻.zip`。拡張子は外側だけ外す）

- [ ] **Step 1: Write the failing tests**

```ts
describe("resumePageFor", () => {
  it("returns the saved page", () => expect(resumePageFor(p({ page: 27, pageCount: 196 }), 196, null)).toBe(27));
  it("starts from the cover when finished", () => expect(resumePageFor({ ...p({ page: 195, pageCount: 196 }), finished: true }, 196, null)).toBe(0));
  it("starts from the cover when the saved page is past the end", () => expect(resumePageFor(p({ page: 200, pageCount: 210 }), 196, null)).toBe(0));
  it("starts from the cover for another nested entry", () => expect(resumePageFor(p({ page: 5, pageCount: 40, entry: "a.zip" }), 40, "b.zip")).toBe(0));
  it("starts from the cover without progress", () => expect(resumePageFor(null, 10, null)).toBe(0));
});
describe("pickNestedEntry", () => {
  it("returns the remembered entry when it is still in the archive", () => expect(pickNestedEntry(p({ entry: "v2.zip" }), ["v1.zip", "v2.zip"])).toBe("v2.zip"));
  it("returns null when the entry is gone", () => expect(pickNestedEntry(p({ entry: "v9.zip" }), ["v1.zip"])).toBeNull());
  it("returns null without a remembered entry", () => expect(pickNestedEntry(null, ["v1.zip"])).toBeNull());
});
describe("progressAfterView", () => {
  it("saves the first shown page", () => expect(progressAfterView(null, view({ firstPage: 27 }))?.position?.page).toBe(27));
  it("marks finished on the last spread", () => expect(progressAfterView(null, view({ firstPage: 194, isLastSpread: true }))?.finished).toBe(true));
  it("keeps a finished book finished while it stays on the cover", () => expect(progressAfterView(finishedProgress, view({ firstPage: 0 }))).toBeNull());
  it("clears finished once the page moves", () => expect(progressAfterView(finishedProgress, view({ firstPage: 2 }))?.finished).toBe(false));
  it("forgets the nested entry and does not finish the outer file at the end of an inner archive", () => {
    const next = progressAfterView(null, view({ firstPage: 38, isLastSpread: true, entry: "v1.zip", pageCount: 40 }));
    expect(next).toEqual({ position: null, finished: false, readAt: NOW });
  });
});
describe("shelfStatus", () => {
  it("is missing when the file is gone, even with progress", () => expect(shelfStatus(p({ page: 3 }), false)).toEqual({ kind: "missing" }));
  it("shows 1-based page", () => expect(shelfStatus(p({ page: 27, pageCount: 196 }), true)).toEqual({ kind: "position", page: 28, pageCount: 196 }));
  it("is none for a finished nested archive", () => expect(shelfStatus({ position: null, finished: false, readAt: 1 }, true)).toEqual({ kind: "none" }));
});
describe("sortShelf", () => {
  it("orders by readAt, falling back to addedAt, newest first", () => { /* 3 冊: readAt 30 / 未読 addedAt 20 / readAt 10 → その順 */ });
});
describe("parseBookProgress", () => {
  it("drops values that are not the saved shape", () => {
    expect(parseBookProgress({ position: { page: -1, pageCount: 3, entry: null }, finished: false, readAt: 1 })).toBeNull();
    expect(parseBookProgress("x")).toBeNull();
  });
});
```

（`p()`、`view()`、`finishedProgress`、`NOW` はテストファイル内の小さな組み立て関数と定数）

- [ ] **Step 2: Run** `pnpm vitest run src/utils/favoriteBooks.test.ts` — Expected: FAIL（モジュールがない）
- [ ] **Step 3: Implement** `src/utils/favoriteBooks.ts`。`parseBookProgress` は `page` が 0 以上の整数、`pageCount` が 1 以上の整数、`page < pageCount` のときだけ通す
- [ ] **Step 4: Run** 同じコマンド — Expected: PASS
- [ ] **Step 5: Commit** `git add src/utils/favoriteBooks.ts` → `git add src/utils/favoriteBooks.test.ts` → `git commit -m "Add favorite book progress and shelf logic"`

### Task 2: 登録と位置の保存（api）

**Files:**
- Create: `src/api/favoriteBooks.ts`
- Test: `src/api/favoriteBooks.test.ts`
- Modify: `e2e/tauri-mock.js`（store の `plugin:store|keys`、`plugin:store|entries`、`plugin:store|delete` が無ければ足す）

**Interfaces:**
- Consumes: Task 1 の型と `parseFavoriteBook`、`parseBookProgress`
- Produces:
  - `listFavoriteBooks(): Promise<{ book: FavoriteBook; progress: BookProgress | null }[]>`（`store.entries()` から `favoriteBook:` で始まるキーを集める）
  - `findFavoriteBook(path: string): Promise<{ book: FavoriteBook; progress: BookProgress | null } | null>`
  - `addFavoriteBook(path: string): Promise<FavoriteBook>`（同じパスが登録済みならそれを返す。id は `crypto.randomUUID()`）
  - `removeFavoriteBook(id: string): Promise<void>`（`favoriteBook:<id>` と `bookProgress:<id>` を消す。表紙の削除は Task 3 で足す）
  - `removeFavoriteBooksAt(paths: string[]): Promise<number>`（そのパスか、その下にある登録を外し、外した数を返す。フォルダのゴミ箱にも使う）
  - `relocateFavoriteBook(oldPath: string, newPath: string): Promise<void>`（登録が無ければ何もしない）
  - `saveBookProgress(id: string, progress: BookProgress): Promise<void>`（`favoriteBook:<id>` が無ければ書かない）
  - `emitFavoriteBooksChanged(): Promise<void>` / `onFavoriteBooksChanged(listener: () => void): Promise<UnlistenFn>`（イベント名 `favorite-books-changed`）。add・remove・relocate の後に送る。`saveBookProgress` の後は送らない（ページ送りのたびに本棚を読み直さない。本棚は開くたびと再読み込みで読み直す）

- [ ] **Step 1: Write the failing tests**（store は `viewerInputSettings.test.ts` と同じく `./store` を `vi.mock` し、`get`/`set`/`delete`/`entries` を持つ Map で差し替える）

```ts
it("adds a book once per path", async () => { const a = await addFavoriteBook("/b/x.zip"); const b = await addFavoriteBook("/b/x.zip"); expect(b.id).toBe(a.id); expect(await listFavoriteBooks()).toHaveLength(1); });
it("keeps both books when two books save progress concurrently", async () => {
  const a = await addFavoriteBook("/b/a.zip"); const b = await addFavoriteBook("/b/b.zip");
  await Promise.all([saveBookProgress(a.id, prog(3)), saveBookProgress(b.id, prog(7))]);
  const list = await listFavoriteBooks();
  expect(list.map((x) => x.progress?.position?.page).sort()).toEqual([3, 7]);
});
it("does not recreate progress for a removed book", async () => { const a = await addFavoriteBook("/b/a.zip"); await removeFavoriteBook(a.id); await saveBookProgress(a.id, prog(3)); expect(store.has(`bookProgress:${a.id}`)).toBe(false); });
it("relocates and keeps progress", async () => { /* add, save 5, relocate → findFavoriteBook(new) の page が 5、old は null */ });
it("removes books inside a trashed folder and counts them", async () => { /* /b/s/a.zip, /b/s/t/c.pdf, /b/other.zip → removeFavoriteBooksAt(["/b/s"]) が 2、/b/sx.zip は外さない */ });
```

- [ ] **Step 2: Run** `pnpm vitest run src/api/favoriteBooks.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement** `src/api/favoriteBooks.ts`。「その下にある」の判定は `src/utils/paths.ts` に既にある関数を使う（無ければ `favoritesInside` と同じ判定。`/b/s` は `/b/sx.zip` を含まない）。`e2e/tauri-mock.js` に store の不足するコマンドを足す
- [ ] **Step 4: Run** 同じコマンド — Expected: PASS
- [ ] **Step 5: Commit** ファイルを 1 つずつ add して `git commit -m "Store favorite books and reading progress per book"`

### Task 3: 表紙の保存とファイルの存在確認（Rust）

**Files:**
- Create: `src-tauri/src/filesystem/covers.rs`（`mod.rs` に `pub mod covers;`）
- Create: `src-tauri/src/commands/covers.rs`（`commands/mod.rs` に足す）
- Modify: `src-tauri/src/filesystem/mod.rs`（`existing_files` を足す。`existing_dirs` の隣）、`src-tauri/src/commands/fs.rs`、`src-tauri/src/lib.rs`（`generate_handler!` に 4 つ足す）
- Create: `src/api/covers.ts`
- Modify: `src/api/directory.ts`（`existingFiles`）、`src/api/favoriteBooks.ts`（`removeFavoriteBook` で `deleteCover(id)` を呼ぶ）、`src/api/favoriteBooks.test.ts`（`deletes the cover when a book is removed`）、`e2e/tauri-mock.js`（4 コマンド。表紙はメモリに持つ）

**Interfaces:**
- Produces (Rust, `filesystem::covers`):
  - `pub fn save_cover(dir: &Path, id: &str, jpeg: &[u8]) -> Result<(), String>`
  - `pub fn read_cover(dir: &Path, id: &str) -> Result<Option<Vec<u8>>, String>`（無ければ `Ok(None)`）
  - `pub fn delete_cover(dir: &Path, id: &str) -> Result<(), String>`（無くてもエラーにしない）
  - id は UUID の形（`^[0-9a-f-]{36}$`）でなければ `Err`。保存先は `dir/<id>.jpg`
- Produces (commands): `save_cover(app, id: String, data: String /* base64 */)`、`read_cover(app, id) -> Result<Option<String /* data URL */>, String>`、`delete_cover(app, id)`、`existing_files(paths: Vec<String>) -> Vec<String>`。`dir` は `app.path().app_data_dir()?.join("covers")`（無ければ作る）
- Produces (TS, `src/api/covers.ts`): `saveCover(id: string, jpegBase64: string): Promise<void>`、`readCover(id: string): Promise<string | null>`、`deleteCover(id: string): Promise<void>`。`src/api/directory.ts`: `existingFiles(paths: string[]): Promise<string[]>`

- [ ] **Step 1: Write the failing Rust tests**（`filesystem/covers.rs` の `#[cfg(test)]`、`tempfile::tempdir()`）: `saves_and_reads_back`、`read_missing_is_none`、`delete_missing_is_ok`、`rejects ids that are not uuid`（`"../x"`、`"a/b"`、空文字で `save_cover`・`read_cover`・`delete_cover` がすべて `Err`、dir の外にファイルができない）。`filesystem/mod.rs` に `existing_files_keeps_only_present_files_in_order`（フォルダは含めない）
- [ ] **Step 2: Run** `cd src-tauri && cargo test covers existing_files` — Expected: FAIL（未定義）
- [ ] **Step 3: Implement** 上のシグネチャ。`commands/` は引数の変換と委譲だけ
- [ ] **Step 4: Run** `cargo test`、`cargo clippy -- -D warnings`、`cargo fmt --check` — Expected: PASS
- [ ] **Step 5: Commit** `git commit -m "Add cover storage and existing_files commands"`

### Task 4: 表紙の画像を作る

**Files:**
- Create: `src/utils/coverImage.ts`（canvas で縮小して JPEG の base64 を返す）
- Create: `src/api/coverSource.ts`（本の先頭ページの data URL を得る）
- Modify: `src/api/favoriteBooks.ts`（`addFavoriteBook` の後で表紙を作る。失敗しても登録は成功のまま、`console.error` だけ）
- Test: `src/api/coverSource.test.ts`

**Interfaces:**
- Produces:
  - `firstPageDataUrl(path: string): Promise<string>` — PDF は `readFileBase64` → `loadPdfFromBase64` → `renderPageToDataUrl(pdf, 1, 0.5)`。アーカイブは `analyzeArchiveContents`: `Images` なら `getArchiveImage(path, names[0])`、`NestedArchives` なら `extractNestedArchive(path, names[0])` → `listArchiveImages` → 先頭の画像。画像が無ければ `Error`
  - `toCoverJpeg(dataUrl: string): Promise<string>` — 幅 240px（縦横比を保つ）、JPEG 品質 0.8、`data:` を除いた base64
  - `createCover(id: string, path: string): Promise<void>`（`firstPageDataUrl` → `toCoverJpeg` → `saveCover`）を `src/api/coverSource.ts` に置く

- [ ] **Step 1: Write the failing tests**（`./archive`、`./directory`、`../utils/pdf` を mock）: `uses the first image of an image archive`、`uses the first image of the first nested archive`、`renders page 1 of a pdf`、`rejects an archive without images`
- [ ] **Step 2: Run** `pnpm vitest run src/api/coverSource.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement**。`toCoverJpeg` は happy-dom では動かないので単体テストは作らず、Task 8 の e2e で表紙が出ることを確かめる
- [ ] **Step 4: Run** 同じコマンド — Expected: PASS
- [ ] **Step 5: Commit** `git commit -m "Create a cover image when a book is added"`

### Task 5: ビューワーで続きから開き、位置を保存する

**Files:**
- Create: `src/hooks/useBookProgress.ts`、`src/hooks/useBookProgress.test.tsx`
- Create: `src/components/SpreadViewer/ResumeNotice.tsx`
- Modify: `src/components/SpreadViewer/SpreadViewer.tsx`（`onSpreadChange` に第 3 引数 `firstPage: number`。handle に `goToPage(page: number): void`。prop `favorite?: { active: boolean; onToggle: () => void }` でフッターに ★ のボタン）
- Modify: `src/hooks/useArchiveLoader.ts`（引数 `autoSelect?: (names: string[]) => string | null`、戻り値に `selectedEntry: string | null`。複数の中身のとき `autoSelect(names)` が名前を返せば選ぶ画面を出さずにそれを開く。中身が 1 つのときと画像のときは `selectedEntry` は null）
- Modify: `src/ViewerApp.tsx`、`src/api/viewerContextMenu.ts`（`お気に入りの本に登録` / `お気に入りの本から外す` の項目。ゴミ箱の上に区切って置く）、`src/styles/viewer.css`

**Interfaces:**
- Consumes: Task 1（`resumePageFor`、`pickNestedEntry`、`progressAfterView`）、Task 2（`findFavoriteBook`、`addFavoriteBook`、`removeFavoriteBook`、`saveBookProgress`、`emitFavoriteBooksChanged`、`onFavoriteBooksChanged`）
- Produces: `useBookProgress(archivePath: string | null): { ready: boolean; book: FavoriteBook | null; progress: BookProgress | null; toggleFavorite: () => Promise<void>; recordView: (view: Omit<BookView, "now">) => void }`。`ready` が false のあいだ、ViewerApp は読み込み中を出す（開く位置が決まる前に表紙を描かない）。別のウィンドウで登録・解除されたら（`onFavoriteBooksChanged`）読み直す

- [ ] **Step 1: Write the failing tests**（`useBookProgress.test.tsx`、`../api/favoriteBooks` を mock）:
  - `is ready with no book for a path that is not registered`
  - `saves the first shown page for a registered book`（`recordView({ firstPage: 27, isLastSpread: false, pageCount: 196, entry: null })` で `saveBookProgress` が page 27 で呼ばれる）
  - `does not save for a book that is not registered`
  - `stops saving after the book is removed in another window`（`onFavoriteBooksChanged` の listener を呼び、`findFavoriteBook` が null を返したあと、`recordView` で保存しない）
- [ ] **Step 2: Run** `pnpm vitest run src/hooks/useBookProgress.test.tsx` — Expected: FAIL
- [ ] **Step 3: Implement**:
  - ViewerApp: `resumePage` の初期値を `resumePageFor(progress, pageCount, archive.selectedEntry)` にする（`ready` になってから SpreadViewer を描く）。`useArchiveLoader(path, (names) => pickNestedEntry(progress, names))`
  - `onSpreadChange(spreadIndex, total, firstPage)` で `recordView({ firstPage, isLastSpread: spreadIndex === total - 1, pageCount, entry: archive.selectedEntry })`
  - 続きから開いたとき（開いた位置が 0 より大きい）だけ `ResumeNotice` を出す: `{page + 1} ページから開きました` と `最初から読む`（押すと `goToPage(0)` して消える）。5 秒で消える。`role="status"`
  - 前後のファイルへ移ったとき（`navigateToArchive`）は、移った先で `useBookProgress` が読み直し、その本の位置で開く
  - ビューワーの移動（`handleMoveTo`）の後に `relocateFavoriteBook(currentPath, newPath)`
  - ビューワーのゴミ箱: 登録済みなら確認の本文に `お気に入りの本 1 冊の登録も外します` を足し、移したら `removeFavoriteBooksAt([currentPath])` と `emitFavoriteBooksChanged()`
  - ★ のボタン: `aria-pressed`、`aria-label` は押したときにすることの文言（`お気に入りの本に登録` / `お気に入りの本から外す`）
- [ ] **Step 4: Run** `pnpm test` — Expected: PASS（既存のビューワーのテストも）
- [ ] **Step 5: Commit** `git commit -m "Resume favorite books in the viewer and save the position"`

### Task 6: ファイル一覧からの登録、移動とゴミ箱の追従

**Files:**
- Modify: `src/components/FileList/FileList.tsx`（右クリックのメニューに登録・解除。登録済みの行に ★（`aria-label="お気に入りの本"`）。ゴミ箱の確認に行を足す）
- Modify: `src/hooks/useTrashConfirm.ts`（`confirm(paths, extraLines?: string[])`）
- Modify: `src/utils/trashConfirm.ts`（`favoriteBooksLine(count: number): string | null` → `お気に入りの本 ${count} 冊の登録も外します`、0 なら null。`folderTrashConfirmLines` に `favoriteBookCount` を足す）
- Modify: `src/App.tsx`（`handleFileDrop` の移動の後に `relocateFavoriteBook`。`handleTrashFolder` でフォルダの中の登録を数えて確認に出し、移したら `removeFavoriteBooksAt`）
- Modify: `src/api/directory.ts`（`MoveFilesResult` に `pairs: { from: string; to: string }[]` を足す。`moved` は残す）
- Test: `src/components/FileList/FileList.test.tsx`、`src/utils/trashConfirm.test.ts`

**Interfaces:**
- Consumes: Task 2 の api
- Produces: `FileList` の prop `favoriteBookPaths: ReadonlySet<string>` と `onToggleFavoriteBooks: (paths: string[], register: boolean) => void`。App が `useFavoriteBooks`（Task 7）から渡す

- [ ] **Step 1: Write the failing tests**:
  - `trashConfirm.test.ts`: `favoriteBooksLine(2)` が `お気に入りの本 2 冊の登録も外します`、`favoriteBooksLine(0)` が null
  - `FileList.test.tsx`: `shows a star on registered books`、`offers お気に入りの本に登録 for unregistered targets and calls onToggleFavoriteBooks(paths, true)`、`offers お気に入りの本から外す when every target is registered`、`adds the favorite line to the trash confirmation for a registered file`
- [ ] **Step 2: Run** `pnpm vitest run src/components/FileList src/utils/trashConfirm.test.ts` — Expected: FAIL
- [ ] **Step 3: Implement**。複数選択で右クリックしたときは、選んだ全部が登録済みなら外し、そうでなければ未登録のものを登録する
- [ ] **Step 4: Run** `pnpm test` — Expected: PASS
- [ ] **Step 5: Commit** `git commit -m "Register books from the file list and follow moves and trash"`

### Task 7: 本棚

**Files:**
- Create: `src/hooks/useFavoriteBooks.ts`（一覧、位置、存在、表紙をまとめて読む。`onFavoriteBooksChanged`、`onFileChanged`、`reloadTrigger` で読み直す）
- Create: `src/components/Bookshelf/Bookshelf.tsx`、`src/components/Bookshelf/Bookshelf.test.tsx`
- Modify: `src/components/FileList/FileList.tsx`（見出しに `本` / `最近` のボタン）、`src/App.tsx`、`src/styles/global.css`

**Interfaces:**
- Consumes: Task 1（`shelfStatus`、`sortShelf`、`bookTitle`）、Task 2、Task 3（`readCover`、`existingFiles`）
- Produces: `useFavoriteBooks(reloadTrigger: number): { items: ShelfItem[]; paths: ReadonlySet<string>; loaded: boolean }`、`type ShelfItem = { book: FavoriteBook; progress: BookProgress | null; exists: boolean; cover: string | null }`。`Bookshelf` の props: `items`、`onOpen(path)`、`onRemove(id)`、`onRelocate(item)`

切り替えの決まり（計画での判断）:
- 何も選んでいないとき: 見出しは `本` と `最近` の切り替え（`aria-pressed`）。最初は本棚。登録が 0 冊なら `最近`（今の一覧）を出し、`本` は出さない
- フォルダを表示しているとき: 今の `最近` のポップオーバーはそのまま。`本` のボタンを足し、押すとファイル一覧の位置に本棚を出す。もう一度押すか、フォルダを選ぶとファイル一覧に戻る

- [ ] **Step 1: Write the failing tests**（`Bookshelf.test.tsx`）:
  - `shows title and 28 / 196 for a book in progress`
  - `shows 読了 for a finished book and 見つかりません for a missing one`
  - `shows a title-only placeholder cover when there is no cover image`（`img` が無く、書名が表紙の位置に出る）
  - `opens the book on click`（`onOpen` が path で呼ばれる。見つからない本では呼ばない）
  - `offers 場所を選び直す only for missing books in the context menu`
- [ ] **Step 2: Run** `pnpm vitest run src/components/Bookshelf` — Expected: FAIL
- [ ] **Step 3: Implement**。表紙は格子（列の数は幅に合わせて `grid-template-columns: repeat(auto-fill, minmax(120px, 1fr))`）、縦横 3:4、下端に読んだ割合の帯。`場所を選び直す` は `@tauri-apps/plugin-dialog` の `open`（拡張子 zip・cbz・rar・cbr・pdf）→ `relocateFavoriteBook`。帯と状態の文字は Global Constraints の文言
- [ ] **Step 4: Run** `pnpm test` — Expected: PASS
- [ ] **Step 5: Commit** `git commit -m "Show favorite books as a bookshelf in the main window"`

### Task 8: e2e と文書

**Files:**
- Create: `e2e/favorite-books.e2e.ts`
- Modify: `e2e/tauri-mock.js`（必要なら fixture。表紙の保存と読み出し）
- Modify: `docs/requirements.md`（メインとビューワーに機能要件を足す。FR-M17 の「何も選んでいないとき」を本棚に合わせて直す）、`docs/architecture.md`（キー `favoriteBook:<id>`・`bookProgress:<id>`、`covers/<id>.jpg`、新しいコマンド 4 つ）、`CLAUDE.md`（「設定永続化」にお気に入りの本と位置）、`docs/directory-structure.md`（Bookshelf）

- [ ] **Step 1: Write the e2e tests**（既存の `e2e/helpers.ts` を使う。セレクターはロールと表示文字）:
  - `registers a book from the file list and shows it on the shelf`（右クリック → `お気に入りの本に登録` → 何も選んでいない画面で本棚に書名と表紙）
  - `starts on the recent folders when no book is registered`
  - `shows 見つかりません for a book whose file is gone and removes it from the menu`
  - `opens a registered book at the saved page and shows the resume notice`（store に位置を入れておき、ビューワーのタイトルが `[N/M]` の位置、`28 ページから開きました` が出る。`最初から読む` で 1 ページ目）
  - `marks a book finished at the last spread and opens it from the cover next time`
  - axe の重大な違反が 0（本棚とビューワーの知らせ）
- [ ] **Step 2: Run** `pnpm test:e2e` — Expected: 新しいテストが通る（実装の不足で落ちたら、そのタスクへ戻って直す）
- [ ] **Step 3: Update docs**（上のファイル）
- [ ] **Step 4: Run** `pnpm format`、`pnpm lint`、`npx tsc --noEmit`、`pnpm test`、`pnpm test:e2e`、`cd src-tauri && cargo fmt --check && cargo clippy -- -D warnings && cargo test` — Expected: すべて PASS
- [ ] **Step 5: Commit** `git commit -m "Add e2e tests and docs for favorite books"`
