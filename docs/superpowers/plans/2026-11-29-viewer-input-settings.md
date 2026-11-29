# ビューワーのキー割り当てとホイールの間隔の設定 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ビューワーの 7 つの移動操作のキーと、ホイールでページを送る間隔を、⌘, で開く設定ウィンドウから変えられるようにする。

**Architecture:** 割り当ての型・既定値・検証・照合は `src/utils/keyBindings.ts` の純粋関数にまとめる。保存は `src/api/viewerInputSettings.ts` が store の別々のキーに書き、書いたあとアプリ内イベントを出す。ビューワーは `useViewerInputSettings` で読み、イベントで読み直す。設定ウィンドウは 3 つ目の Vite 入力（`settings.html`）で、Rust がアプリメニューの「設定…」から開く（または前に出す）。

**Tech Stack:** Tauri v2（`tauri::menu`、`WebviewWindowBuilder`）、React 19、TypeScript、`tauri-plugin-store`、`@tauri-apps/api/event`、Vitest、Playwright（`e2e/tauri-mock.js`）

**Spec:** `docs/superpowers/specs/2026-11-29-viewer-input-settings-design.md`

## Global Constraints

- 対象は macOS。Windows / Linux では設定を開く入口を作らないが、既定の割り当てとビューワーの操作は今のまま動くこと
- 既定のキーは今と同じ：次のページ Space、左のページへ ←、右のページへ →、最初 Home、最後 End、次のファイル Alt+↓、前のファイル Alt+↑
- 左右は読み方向で意味が変わる（右綴じでは左のページが次のページ）
- 修飾キー（⌘・Alt・Ctrl・Shift）は完全一致で照合する
- 「ゴミ箱へ移す」は設定しない。Delete と ⌘+Backspace は固定で、ほかの操作に割り当てられない。判定（`isTrashShortcut`）は変えない
- 割り当てられないキー：⌘W、⌘Q、⌘,、⌘H、⌘M、Delete、⌘+Backspace、Esc、Tab、Shift+Tab、修飾キー単独
- ホイールの間隔：0〜1000ms の整数、既定 200、0 は間引かない
- 保存キー：`viewerKeyBindings`、`wheelIntervalMs`（項目ごとに別のキー）
- 保存値の検証：使えない値は既定。操作名を知らないもの、形の合わないキー、割り当てられないキー、別の操作と重なるキー（前の操作を優先）は捨てる。保存値に操作が無ければその操作は既定、空の配列なら割り当てなし
- 照合の基準は `KeyboardEvent.key`（今のコードと同じ）。英字は小文字にそろえて保存・照合する（Shift つきで `key` が大文字になるため）
- コミットメッセージは英語。PR の前に `pnpm format`、`pnpm lint`、`pnpm test`、`npx tsc --noEmit`、`pnpm test:e2e`、Rust を変えたら `cargo fmt`、`cargo clippy`、`cargo test`

## Review Focus

1. 設定ウィンドウの入力欄（ホイールの間隔）にフォーカスがある状態で、キーの記録が始まっていなければ、数字や ← → がその欄の入力として効くこと（記録の受付がキーを奪わない）→ Task 4 のテスト
2. キーの記録中に修飾キーだけを押しても登録されず、続けて押したキーと組み合わせて登録されること → Task 4 のテスト
3. 割り当てを全部消した操作があっても、ビューワーはエラーにならず、ほかの操作とクリック・ホイールで移動できること → Task 3 の e2e
4. ⌘ つきの Space など、どの操作にも当たらない Space で、フォーカスのあるボタンが押されないこと（今の挙動）→ Task 3 のテスト
5. 確認ダイアログが開いているあいだは、変えた割り当てでも裏のページ・ファイルが動かないこと → Task 3 の e2e

---

### Task 1: 割り当ての型・既定・検証・照合（`keyBindings.ts`）

**Files:**
- Create: `src/utils/keyBindings.ts`
- Test: `src/utils/keyBindings.test.ts`

**Interfaces:**
- Produces:
  - `type ViewerAction = "nextPage" | "pageLeft" | "pageRight" | "firstPage" | "lastPage" | "nextFile" | "prevFile"`
  - `const VIEWER_ACTIONS: readonly ViewerAction[]`（上の順。画面の並びと重複判定の優先順）
  - `type KeyBinding = { key: string; meta: boolean; alt: boolean; ctrl: boolean; shift: boolean }`
  - `type KeyBindings = Record<ViewerAction, KeyBinding[]>`
  - `const DEFAULT_KEY_BINDINGS: KeyBindings`
  - `bindingFromEvent(e: { key: string; metaKey: boolean; altKey: boolean; ctrlKey: boolean; shiftKey: boolean }): KeyBinding | null`（修飾キー単独なら null。英字は小文字に）
  - `isReservedBinding(b: KeyBinding): boolean`
  - `sameBinding(a: KeyBinding, b: KeyBinding): boolean`
  - `actionForEvent(e, bindings: KeyBindings): ViewerAction | null`
  - `actionUsing(b: KeyBinding, bindings: KeyBindings): ViewerAction | null`（重複の知らせに使う）
  - `parseKeyBindings(value: unknown): KeyBindings`
  - `formatBinding(b: KeyBinding): string`（例 `⌥↓`、`Space`、`⌘⇧K`。修飾の順は ⌃⌥⇧⌘、矢印は ←→↑↓）
  - `pageMoveFor(action: "nextPage" | "pageLeft" | "pageRight" | "firstPage" | "lastPage", isRtl: boolean): NavigationAction`（`spreadNavigation.ts` の型）

- [ ] **Step 1: 失敗するテストを書く**

```ts
it("default bindings reproduce today's keys", () => {
  const ev = (key: string, mods = {}) => ({ key, metaKey: false, altKey: false, ctrlKey: false, shiftKey: false, ...mods });
  expect(actionForEvent(ev(" "), DEFAULT_KEY_BINDINGS)).toBe("nextPage");
  expect(actionForEvent(ev("ArrowLeft"), DEFAULT_KEY_BINDINGS)).toBe("pageLeft");
  expect(actionForEvent(ev("ArrowDown", { altKey: true }), DEFAULT_KEY_BINDINGS)).toBe("nextFile");
  expect(actionForEvent(ev("ArrowDown", { altKey: true, shiftKey: true }), DEFAULT_KEY_BINDINGS)).toBeNull();
  expect(actionForEvent(ev(" ", { metaKey: true }), DEFAULT_KEY_BINDINGS)).toBeNull();
});
it("pageMoveFor swaps left/right by reading direction", () => {
  expect(pageMoveFor("pageLeft", true)).toBe("next");
  expect(pageMoveFor("pageLeft", false)).toBe("prev");
  expect(pageMoveFor("nextPage", true)).toBe("next");
});
it("bindingFromEvent ignores lone modifiers and lowercases letters", () => {
  expect(bindingFromEvent(ev("Shift", { shiftKey: true }))).toBeNull();
  expect(bindingFromEvent(ev("K", { shiftKey: true }))).toEqual({ key: "k", meta: false, alt: false, ctrl: false, shift: true });
});
it("reserved keys", () => {
  for (const b of [{ key: "w", meta: true }, { key: "q", meta: true }, { key: ",", meta: true }, { key: "h", meta: true }, { key: "m", meta: true }, { key: "Delete" }, { key: "Backspace", meta: true }, { key: "Escape" }, { key: "Tab" }, { key: "Tab", shift: true }])
    expect(isReservedBinding({ meta: false, alt: false, ctrl: false, shift: false, ...b })).toBe(true);
  expect(isReservedBinding({ key: "Backspace", meta: false, alt: false, ctrl: false, shift: false })).toBe(false);
});
it("parseKeyBindings", () => {
  expect(parseKeyBindings(undefined)).toEqual(DEFAULT_KEY_BINDINGS);
  expect(parseKeyBindings("x")).toEqual(DEFAULT_KEY_BINDINGS);
  const parsed = parseKeyBindings({
    nextPage: [{ key: "j", meta: false, alt: false, ctrl: false, shift: false }, { key: 3 }, { key: "Delete", meta: false, alt: false, ctrl: false, shift: false }],
    pageLeft: [],
    lastPage: [{ key: "j", meta: false, alt: false, ctrl: false, shift: false }],
    unknownAction: [{ key: "x", meta: false, alt: false, ctrl: false, shift: false }],
  });
  expect(parsed.nextPage).toEqual([{ key: "j", meta: false, alt: false, ctrl: false, shift: false }]);
  expect(parsed.pageLeft).toEqual([]);
  expect(parsed.lastPage).toEqual([]); // nextPage と重なるので捨てる
  expect(parsed.firstPage).toEqual(DEFAULT_KEY_BINDINGS.firstPage);
});
it("formatBinding", () => {
  expect(formatBinding({ key: "ArrowDown", meta: false, alt: true, ctrl: false, shift: false })).toBe("⌥↓");
  expect(formatBinding({ key: " ", meta: false, alt: false, ctrl: false, shift: false })).toBe("Space");
  expect(formatBinding({ key: "k", meta: true, alt: false, ctrl: false, shift: true })).toBe("⇧⌘K");
});
```

- [ ] **Step 2: 失敗を確かめる** — `pnpm vitest run src/utils/keyBindings.test.ts` が import エラーで FAIL
- [ ] **Step 3: `src/utils/keyBindings.ts` を実装する**（上の Interfaces どおり。`parseKeyBindings` は `VIEWER_ACTIONS` の順に処理し、それまでに採った割り当てと重なるものを捨てる）
- [ ] **Step 4: 通ることを確かめる** — 同じコマンドで PASS
- [ ] **Step 5: コミット** — `git add src/utils/keyBindings.ts src/utils/keyBindings.test.ts` → `Add key binding model for viewer actions`

### Task 2: 保存と変更の知らせ（`viewerInputSettings.ts`）

**Files:**
- Modify: `src/utils/settingsValues.ts`（`parseWheelInterval` を足す）
- Create: `src/api/viewerInputSettings.ts`
- Modify: `src/utils/constants.ts`（`DEFAULT_WHEEL_INTERVAL_MS = 200`、`MAX_WHEEL_INTERVAL_MS = 1000`）
- Test: `src/utils/settingsValues.test.ts`、`src/api/viewerInputSettings.test.ts`（`settings.test.ts` と同じく `./store` と `@tauri-apps/api/event` を `vi.mock`）
- Modify: `e2e/tauri-mock.js` と `e2e/helpers.ts`（`MockOptions.viewerInput?: { keyBindings?: unknown; wheelIntervalMs?: unknown }` を store の 2 つのキーに置く）

**Interfaces:**
- Consumes: Task 1 の `KeyBindings`、`parseKeyBindings`
- Produces:
  - `parseWheelInterval(value: unknown): number | null`（有限の数で 0〜1000 なら `Math.round`、それ以外 null）
  - `getKeyBindings(): Promise<KeyBindings>`、`saveKeyBindings(b: KeyBindings): Promise<void>`
  - `getWheelIntervalMs(): Promise<number>`、`saveWheelIntervalMs(ms: number): Promise<void>`
  - `onViewerInputChanged(listener: () => void): Promise<UnlistenFn>`（イベント名 `viewer-input-changed`。save の 2 関数は書いたあと `emit` する）

- [ ] **Step 1: 失敗するテストを書く**
  - `parseWheelInterval`: `0→0`、`200→200`、`1000→1000`、`150.4→150`、`-1/1001/NaN/"200"/undefined→null`
  - `getWheelIntervalMs` は保存値が `"fast"` なら 200
  - `saveKeyBindings` は `viewerKeyBindings` だけを書き、`emit("viewer-input-changed")` を 1 回呼ぶ。`saveWheelIntervalMs` は `wheelIntervalMs` だけ
- [ ] **Step 2: 失敗を確かめる** — `pnpm vitest run src/utils/settingsValues.test.ts src/api/viewerInputSettings.test.ts` が FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確かめる** — 同じコマンドで PASS
- [ ] **Step 5: コミット** — 変えたファイルを 1 つずつ add → `Persist viewer key bindings and wheel interval`

### Task 3: ビューワーを設定に従わせる

**Files:**
- Create: `src/hooks/useViewerInputSettings.ts`（`{ keyBindings: KeyBindings; wheelIntervalMs: number }`。初期値は既定、読み込んだら差し替え、`onViewerInputChanged` で読み直す。読み込み失敗は `console.error` して既定のまま）
- Modify: `src/ViewerApp.tsx`（フックを呼び、`SpreadViewer` と `useSiblingNavigation` に渡す）
- Modify: `src/components/SpreadViewer/SpreadViewer.tsx:203-241`（props に `keyBindings`、`wheelIntervalMs`。キーは `actionForEvent` → ページ操作なら `pageMoveFor`。ファイル操作は無視。どの操作にも当たらない `" "` は今と同じく `preventDefault`。ホイールの `wheelThrottleMs` を `wheelIntervalMs` に）
- Modify: `src/hooks/useSiblingNavigation.ts`（引数に `keyBindings`。`siblingDirectionForKey` の代わりに `actionForEvent` の `nextFile` / `prevFile`）
- Modify: `src/utils/spreadNavigation.ts`（`navigationForKey`、`siblingDirectionForKey` を消し、テストも `keyBindings.test.ts` 側へ移す）
- Test: 既存の `e2e/viewer*.e2e.ts` がそのまま通ること。新しく `e2e/viewer-input.e2e.ts`

**Interfaces:**
- Consumes: Task 1 の `actionForEvent`、`pageMoveFor`、Task 2 の `getKeyBindings`、`getWheelIntervalMs`、`onViewerInputChanged`
- Produces: `useViewerInputSettings(): { keyBindings: KeyBindings; wheelIntervalMs: number }`

- [ ] **Step 1: 失敗する e2e を書く**（`e2e/viewer-input.e2e.ts`）
  - `viewerInput.keyBindings` に `nextPage: [{key:"j",...}]` を置くと、J で次へ進み、Space では進まない
  - `nextFile: [{key:"n",...}]` で N を押すと次のファイルへ移り、Alt+↓ では移らない
  - `pageLeft: []` でも ← で何も起きず、エラーが出ず、Space とクリックで進める（Review Focus 3）
  - `wheelIntervalMs: 0` で `wheelBurst(5, 30)` が 5 ページ進む。`1000` なら 1 ページ
  - 開いたあとに store の値を変えて `viewer-input-changed` を出すと（mock の `plugin:event|emit`）、新しいキーが効く
  - 変えた割り当て（J）でも、ゴミ箱の確認を開いているあいだはページが動かない（Review Focus 5）
  - ⌘+Space でフォーカスのあるボタンが押されない（Review Focus 4）
- [ ] **Step 2: 失敗を確かめる** — `pnpm test:e2e e2e/viewer-input.e2e.ts` が FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確かめる** — `pnpm test:e2e`（全体）と `pnpm test` が PASS
- [ ] **Step 5: コミット** — `Let the viewer use configurable keys and wheel interval`

### Task 4: 設定ウィンドウの画面

**UI の設計（frontend-design で決めたもの）**

- 見た目はメインウィンドウの `global.css` のトークンに合わせる（明るい背景 `--color-bg`、面 `--color-bg-surface`、枠 `--color-border`、強調 `--color-accent`、エラー `--color-text-error`、フォントはシステム）。新しい色は作らない
- 目を引くのは 1 か所だけ：割り当てたキーを、物理キーのような「キーキャップ」（`<kbd>`。薄い面、下だけ少し濃い枠、角丸 4px）で見せる。ほかは静かに保つ
- 1 列のレイアウト、左寄せ。ウィンドウは 560×520 程度、リサイズ可

```
┌ 設定 ─────────────────────────────────────────┐
│ キーの割り当て                                │
│ 右綴じでは「左のページへ」が次のページです。  │
│ ─────────────────────────────────────────── │
│ 次のページ     [Space ×]            追加  既定│
│ 左のページへ   [← ×]                追加  既定│
│ 右のページへ   [→ ×]                追加  既定│
│ 最初のページ   [Home ×]             追加  既定│
│ 最後のページ   [End ×]              追加  既定│
│ 次のファイル   [⌥↓ ×]               追加  既定│
│ 前のファイル   [⌥↑ ×]               追加  既定│
│                          すべて既定に戻す    │
│ ─────────────────────────────────────────── │
│ ホイール                                      │
│ ページを送る間隔  [ 200 ] ms                  │
│ 続けて回したとき、この時間は次のページへ      │
│ 送りません。0 にすると回した分だけ送ります。  │
└───────────────────────────────────────────────┘
```

- キーの記録：「追加」を押すとその行が記録中になり、キーキャップの位置に「キーを押してください（Esc で取りやめ）」を出す（`aria-live="polite"`）。押したキーが割り当てられないときは「このキーは使えません」、別の操作で使っていれば「『次のファイル』で使っています」を行の下に `--color-text-error` で出し、記録中のまま待つ
- 割り当てなしの行は「なし」と薄い字で出す
- 「既定」は、その行が既定と同じなら押せない。「すべて既定に戻す」も同じ
- 変更はその場で保存する（保存ボタンは置かない）。ホイールの間隔は、入力欄の値が 0〜1000 の整数のときだけ保存し、範囲外は欄の下に「0 から 1000 の整数で入れてください」
- キーボードだけで操作できること：各ボタンに見えるフォーカス、記録中は Tab で抜けると取りやめ。キーキャップの × は `aria-label="Space の割り当てを外す"` の形
- 動きは付けない（記録中の行の背景色の切り替えだけ）

**Files:**
- Create: `settings.html`、`src/settings.tsx`、`src/SettingsApp.tsx`、`src/components/Settings/KeyBindingRow.tsx`、`src/components/Settings/WheelIntervalField.tsx`、`src/styles/settings.css`
- Modify: `vite.config.ts`（`input` に `settings`）
- Test: `src/components/Settings/KeyBindingRow.test.tsx`（happy-dom、api を `vi.mock`）、`e2e/settings-window.e2e.ts`（`/settings.html` を mock で開く）

**Interfaces:**
- Consumes: Task 1 の全部、Task 2 の get / save
- Produces: `settings.html`（Task 5 が開く URL）

- [ ] **Step 1: 失敗するテストを書く**
  - `KeyBindingRow`: 追加 → K を押す → `onChange` に K が足される／修飾キーだけ押しても `onChange` されず、続けて ⌘ を押したまま K で ⌘K（Review Focus 2）／Esc で取りやめ／予約キーと重複キーで文言を出して `onChange` しない
  - e2e: 既定の 7 行とキーキャップの文字が並ぶ／J を追加すると `viewerKeyBindings` に保存され `viewer-input-changed` が出る／× で外せる／既定に戻す／間隔の欄に 350 を入れると保存、1200 では保存せず文言／記録していないときに間隔の欄で ← → と数字が欄の入力になる（Review Focus 1）／axe の違反がない
- [ ] **Step 2: 失敗を確かめる** — `pnpm vitest run src/components/Settings` と `pnpm test:e2e e2e/settings-window.e2e.ts` が FAIL
- [ ] **Step 3: 実装する**
- [ ] **Step 4: 通ることを確かめる** — 同じコマンドで PASS
- [ ] **Step 5: 見た目のレビュー** — Playwright で 560×520 と 420×520 のスクリーンショットを撮り（既定、記録中、エラー表示の 3 状態）、frontend-design の観点（キーキャップ以外が静かか、文言が操作を言っているか、フォーカスが見えるか、はみ出しが無いか）で直す。撮った画像は scratchpad に置き、コミットしない
- [ ] **Step 6: コミット** — `Add settings window for viewer keys and wheel interval`

### Task 5: アプリメニューから設定ウィンドウを開く（Rust）

**Files:**
- Create: `src-tauri/src/settings_window.rs`（`open_or_focus(app: &AppHandle) -> tauri::Result<()>`：ラベル `settings` のウィンドウがあれば `set_focus`、無ければ `WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("settings.html".into()))` でタイトル「設定」、560×520、最小 420×400 で作る）
- Modify: `src-tauri/src/lib.rs`（macOS だけ `.menu(...)`：`Menu::default(handle)` のアプリ名のサブメニューの、「About」の次に `MenuItem::with_id(handle, "open-settings", "設定…", true, Some("CmdOrCtrl+,"))` を差し込む。`.on_menu_event` で id が `open-settings` なら `settings_window::open_or_focus`）
- Modify: `src-tauri/capabilities/default.json`（`windows` に `"settings"`）

**Interfaces:**
- Consumes: Task 4 の `settings.html`

- [ ] **Step 1: 実装する**（ウィンドウとメニューは単体テストできないので、`cargo clippy`・`cargo test` を通し、実機で確かめる）
- [ ] **Step 2: 確かめる** — `cd src-tauri && cargo fmt && cargo clippy -- -D warnings && cargo test` が通る。`pnpm tauri dev` で、メニューに「設定…」があり ⌘, で開く／2 回目は前に出るだけ／ビューワーから ⌘, でも開く／設定で J を足すと、開いているビューワーで J が効く／既定のメニュー（編集のコピー・ウィンドウの最小化、⌘W、⌘Q）が今までどおり動く
- [ ] **Step 3: コミット** — `Open the settings window from the app menu`

### Task 6: 文書

**Files:**
- Modify: `docs/requirements.md`（機能要件にキー割り当てとホイールの間隔）、`docs/architecture.md`（設定のキー表に `viewerKeyBindings`・`wheelIntervalMs`、イベント `viewer-input-changed`、3 つ目のウィンドウ）、`docs/directory-structure.md`、`CLAUDE.md`（ディレクトリ構成に `components/Settings/`、設定永続化の行に 2 項目）

- [ ] **Step 1: 書く**
- [ ] **Step 2: コミット** — `Document viewer input settings`（設計書と計画もこのコミットに入れる）
