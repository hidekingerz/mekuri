# 平台の対象を指定したフォルダだけにする Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 平台の候補を、お気に入り全部ではなく「平台の対象にする」で指定したフォルダだけにし、右クリックで候補から外せるようにする。

**Architecture:** 候補の計算（`hiradaiTargets`）から、お気に入りを自動で足す処理を外す。保存（`api/hiradai.ts`）に引き継ぎと 1 件の削除を足し、`useHiradai` の読み込みで引き継ぎを呼ぶ。右クリックメニューは、平台の候補のパスで「にする／から外す」を切り替える。

**Tech Stack:** React 19 + TypeScript、Vitest（happy-dom）、Playwright（e2e のモック）

**Spec:** `docs/superpowers/specs/2026-12-15-hiradai-opt-in-targets-design.md`

## Global Constraints

- 文言は設計書のとおり：「平台の対象にする」「平台の対象から外す」「平台に並べるフォルダがありません。フォルダツリーかお気に入りを右クリックして「平台の対象にする」を選んでください」
- 保存のキーは今のまま（`hiradaiTarget`、`hiradaiFolders`）。新しいキーは作らない
- 引き継ぎは `hiradaiFolders` が配列でないときだけ。空の配列が保存されていれば何もしない
- Tauri IPC と store の読み書きは `src/api/` に置く。コミットメッセージは英語

## Review Focus

- `hiradaiFolders` が `null` で保存されている実機の設定：配列でない扱いで引き継ぎ、`hiradaiTarget`（`/Volumes/...`）が候補に入る
- 対象のフォルダを外したとき：残った候補の先頭が対象になり、平台が集め直される
- 最後の候補を外したとき：案内の文が出て、選択欄が消える
- お気に入りの中に別のお気に入りがあり、外側を削除したとき：内側の指定は残る（今の `keep` の動き）
- 引き継ぎを 2 回呼んでも、候補が増えない

---

### Task 1: 候補は指定したフォルダだけ

**Files:**
- Modify: `src/utils/hiradai.ts`（`hiradaiTargets`）
- Test: `src/utils/hiradai.test.ts`

**Interfaces:**
- Produces: `hiradaiTargets(favorites: string[], folders: string[]): { path: string; label: string }[]`（シグネチャは同じ。`folders` を指定した順に、どれかのお気に入りの下（自身を含む）にあるものだけを返す。お気に入りそのものの表示名はフォルダ名、下なら「お気に入り名 / 下の場所」。重複と末尾の `/` 違いは 1 つにする。入れ子のお気に入りでは、パスの近い（深い）お気に入りではなく、今と同じく並び順で最初に見つかったお気に入りの名前で表示する。ただし folder がお気に入りそのものなら、そのフォルダ名）

- [ ] **Step 1: 既存の `hiradaiTargets` のテストを書き換える**
  - `hiradaiTargets(["/m/manga", "/m/mag"], ["/m/manga/作者A/完結", "/m/mag", "/x/orphan"])` → `[{path:"/m/manga/作者A/完結",label:"manga / 作者A/完結"},{path:"/m/mag",label:"mag"}]`
  - `hiradaiTargets(["/m/manga"], [])` → `[]`
  - `hiradaiTargets(["/m", "/m/manga"], ["/m/manga", "/m/x", "/m/x"])` → `[{path:"/m/manga",label:"manga"},{path:"/m/x",label:"m / x"}]`
  - `hiradaiTargets(["/m/manga"], ["/m/manga/"])` → 1 件、label `"manga"`
- [ ] **Step 2:** `pnpm vitest run src/utils/hiradai.test.ts` → 書き換えたテストが FAIL
- [ ] **Step 3:** 実装を直す
- [ ] **Step 4:** 同じコマンドで PASS
- [ ] **Step 5:** commit `Only list designated folders as hiradai targets`

### Task 2: 引き継ぎと 1 件の削除

**Files:**
- Modify: `src/api/hiradai.ts`
- Test: `src/api/hiradai.test.ts`

**Interfaces:**
- Produces: `migrateHiradaiFolders(favorites: string[]): Promise<void>` — `hiradaiFolders` が配列でなければ、`hiradaiTarget`（文字列なら）を、無ければ `favorites[0]` を入れた一覧を保存する。どちらも無ければ `[]` を保存する。配列ならなにもしない
- Produces: `removeHiradaiFolder(path: string): Promise<void>` — 一覧から `path` と同じパス（末尾の `/` 違いを含む）だけを消す。`hiradaiTarget` が同じパスなら対象も消す（下のフォルダの指定は残す）

- [ ] **Step 1: テストを書く**（既存の `src/api/hiradai.test.ts` の store のモックに合わせる）
  - 一覧が無く、対象 `/v/ssd` → 一覧は `["/v/ssd"]`
  - 一覧が `null`、対象なし、favorites `["/a","/b"]` → `["/a"]`
  - 一覧が無く、対象もお気に入りも無い → `[]`
  - 一覧が `[]` → 変えない。一覧が `["/x"]` → 変えない（2 回呼んでも同じ）
  - `removeHiradaiFolder("/m/a")`：一覧 `["/m/a","/m/a/b"]`、対象 `/m/a` → 一覧 `["/m/a/b"]`、対象は消える
  - `removeHiradaiFolder("/m/a")`：対象 `/m/b` → 対象は残る
- [ ] **Step 2:** `pnpm vitest run src/api/hiradai.test.ts` → FAIL
- [ ] **Step 3:** 実装する
- [ ] **Step 4:** PASS
- [ ] **Step 5:** commit `Carry over the hiradai target and remove one designated folder`

### Task 3: 読み込みでの引き継ぎと、候補が無いときの案内

**Files:**
- Modify: `src/hooks/useHiradai.ts`（`load` で `getFavorites()` の後、`getHiradaiSettings()` の前に `migrateHiradaiFolders(favorites)`）
- Modify: `src/components/Hiradai/Hiradai.tsx`（`targets.length === 0` なら選択欄を出さず、本文に案内の文）
- Test: `src/components/Hiradai/Hiradai.test.tsx`

**Interfaces:**
- Consumes: Task 1 の `hiradaiTargets`、Task 2 の `migrateHiradaiFolders`

- [ ] **Step 1: テストを書く**
  - 一覧が保存されておらず、対象が保存されている → 選択欄（`平台の対象`）の値がその対象で、`migrateHiradaiFolders` 後の一覧で集める
  - お気に入りがあり、一覧が `[]` → 案内の文が出て、`getByLabelText("平台の対象")` が無い
  - 既存のテストで、お気に入りを候補に使っていたもの（`hiradaiFolders` を設定していないもの）は、一覧に入れる形へ直す
- [ ] **Step 2:** `pnpm vitest run src/components/Hiradai` → FAIL
- [ ] **Step 3:** 実装する
- [ ] **Step 4:** PASS
- [ ] **Step 5:** commit `Carry over the hiradai target on load and guide when there are no targets`

### Task 4: 右クリックメニュー

**Files:**
- Modify: `src/components/FolderTree/FolderTree.tsx`（prop `hiradaiFolders?: readonly string[]`、`onRemoveHiradaiTarget?: (path: string) => void`。右クリックしたパスが `hiradaiFolders` にあれば「平台の対象から外す」、無ければ「平台の対象にする」）
- Modify: `src/components/FavoritesSidebar/FavoritesSidebar.tsx`（同じ 3 つの prop と `onSetHiradaiTarget`。「お気に入りから削除」の前に置く）
- Modify: `src/App.tsx`（`hiradai.targets.map(t => t.path)` を両方へ渡す。`handleRemoveHiradaiTarget` は `removeHiradaiFolder` の後に `refreshHiradai()`）
- Test: `src/components/FolderTree/FolderTree.test.tsx`、`src/components/FavoritesSidebar/FavoritesSidebar.test.tsx`、`e2e/hiradai.e2e.ts`

**Interfaces:**
- Consumes: Task 2 の `removeHiradaiFolder`

- [ ] **Step 1: テストを書く**
  - FolderTree：`hiradaiFolders` に入っているフォルダの右クリックで「平台の対象から外す」が出て、選ぶと `onRemoveHiradaiTarget(path)`。入っていなければ「平台の対象にする」
  - FavoritesSidebar：同じ 2 通り
  - e2e：お気に入りを右クリック →「平台の対象にする」で候補に入り対象になる。もう一度右クリック →「平台の対象から外す」で候補から消え、案内の文が出る。既存の e2e は、候補に使うお気に入りを `hiradaiFolders` に入れて始める形へ直す
- [ ] **Step 2:** 該当テストを実行 → FAIL
- [ ] **Step 3:** 実装する
- [ ] **Step 4:** `pnpm test` と `pnpm exec playwright test e2e/hiradai.e2e.ts` → PASS
- [ ] **Step 5:** commit `Add and remove hiradai targets from the folder tree and favorites menus`

### Task 5: 文書とスクリーンショット

**Files:**
- Modify: `docs/requirements.md`（FR-M25 の「対象」の行）、`docs/manual.md`（平台の説明）、必要なら `e2e/screenshots/docs.shot.ts`
- Test: `pnpm screenshots` で `docs/images/` を撮り直し、平台の画像を目で確かめる

- [ ] **Step 1:** FR-M25 の「対象」の行を、設計書の「決めたこと」に合わせて書き換える
- [ ] **Step 2:** manual の平台の節に、お気に入りの右クリック、外し方、候補が空のときの案内を書く
- [ ] **Step 3:** `pnpm screenshots` → 平台の画像に候補と本が出ていること
- [ ] **Step 4:** `pnpm lint && pnpm format && npx tsc --noEmit && pnpm test && pnpm test:e2e && pnpm test:mutation --since main`
- [ ] **Step 5:** commit `Document opt-in hiradai targets`
