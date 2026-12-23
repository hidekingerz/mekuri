# CLAUDE.md - mekuri 開発ガイド

## プロジェクト概要

mekuri は圧縮ファイル（ZIP/RAR）内の画像および PDF ファイルを見開き表示で閲覧するデスクトップアプリ。
Tauri v2（Rust バックエンド + React フロントエンド）で構成される。

## アーキテクチャ

- **メインウィンドウ**: フォルダツリーで圧縮ファイルを探索（`index.html` + `src/main.tsx`）
- **ビューワーウィンドウ**: 見開き画像表示（`viewer.html` + `src/viewer.tsx`）
- **Rust 側**: ファイルシステム操作（`filesystem/`）、アーカイブ画像抽出（`archive/`）。`commands/` は薄い IPC 層
- **React 側**: Tauri IPC（`invoke`）経由で Rust を呼び出す

詳細は `docs/` 配下のドキュメントを参照:
- `docs/requirements.md` - 要件定義
- `docs/architecture.md` - アーキテクチャ設計・IPC コマンド仕様
- `docs/tech-stack.md` - 技術スタック
- `docs/directory-structure.md` - ディレクトリ構成

## 技術スタック

- **フレームワーク**: Tauri v2
- **フロントエンド**: React 19 + TypeScript + Vite
- **バックエンド**: Rust (2021 edition)
- **パッケージマネージャ**: pnpm

## コマンド

```bash
# フロントエンド
pnpm install          # 依存インストール
pnpm dev              # 開発サーバー起動（Tauri 経由）
pnpm build            # プロダクションビルド
pnpm lint             # Biome リント実行
pnpm format           # Biome フォーマット実行
pnpm test             # 単体テストとコンポーネントのテスト（Vitest）
pnpm test:e2e         # 画面の確認（Playwright。ビルドしてから、IPC のモックの上でメインウィンドウを操作する）
pnpm test:mutation    # ミューテーションテスト（mutator、対象は src/utils。`--since main` を付けると差分だけ）
pnpm screenshots      # README と docs/manual.md のスクリーンショットを docs/images/ に撮り直す（e2e のモックの上。test:e2e では走らない）

# Rust (src-tauri/ 配下で実行)
cargo clippy           # リンタ
cargo fmt              # フォーマッタ
cargo test             # テスト実行

# Tauri
pnpm tauri dev         # 開発モード起動
pnpm tauri build       # リリースビルド
```

## ディレクトリ構成

```
src/                    # フロントエンド (React/TypeScript)
  components/
    FavoritesSidebar/   #   お気に入りサイドバー
    FolderTree/         #   フォルダツリーUI
    FileList/           #   アーカイブファイル一覧
    Hiradai/            #   ホームの平台（条件に合う本の表紙・全部見る）
    RecentFolders/      #   最近開いたフォルダの一覧
    SpreadViewer/       #   見開きビューワーUI
    ContextMenu/        #   メインウィンドウの右クリックメニュー（キーボードでも使える）
    NestedSelector/     #   ビューワーのネストしたアーカイブの選択画面
    Settings/           #   設定ウィンドウ（ビューワーのキー割り当て・ホイールの間隔）
    UndoNotice/         #   元に戻せる操作の知らせ
    UpdateBanner/       #   アップデート状態バナー
    Icons/              #   カスタム SVG アイコン
  api/                  #   Tauri IPC ラッパー (archive, directory, favorites, fileDrop, fileEvents, hiradai, lastOpened, launch, moveBack, readingPositions, recentFolders, pdfFile, seedLastOpened, settings, store, thumbs, updater, viewerContextMenu, viewerInputSettings, viewerWindow)
  hooks/                #   React カスタムフック (useFolderSearch, useMainWindowSetup, useViewerSettings, useUpdater など)
  utils/                #   ユーティリティ (spreadLayout, spreadNavigation, folderTree, paths, windowLabel など)
  types/                #   型定義

src-tauri/              # バックエンド (Rust)
  src/
    commands/           #   Tauri コマンド層（IPC エンドポイント）
      fs.rs             #     ファイルシステム操作コマンド（filesystem へ委譲）
      archive.rs        #     アーカイブ操作コマンド（一覧・画像取得・内容分析・ネスト展開）
    filesystem/         #   ファイルシステム操作ロジック（Tauri 非依存: 走査・検索・移動・ゴミ箱）
    archive/            #   アーカイブ処理ロジック（Tauri 非依存）
      zip.rs            #     ZIP/CBZ 処理
      rar.rs            #     RAR/CBR 処理
```

## コーディング規約

### Rust

- `cargo clippy` の警告をすべて解消すること
- `cargo fmt` でフォーマット済みであること
- `commands/` と実装ロジック（`filesystem/`、`archive/`）を分離する。実装ロジックは Tauri に依存しない純粋ロジックとして実装し、単体テスト可能にする。`commands/` は引数変換と委譲のみ行う
- エラーは `Result<T, String>` で返す（Tauri コマンドの制約）
- ファイルパスの操作には `std::path::PathBuf` を使う

### TypeScript / React

- Biome に準拠（リント + フォーマット）
- コンポーネントは関数コンポーネント + hooks で実装
- Tauri IPC 呼び出しは `api/` に集約する（React Hook ではないため `hooks/` には置かない）
- React カスタムフック（`useState` 等を使うもの）は `hooks/` に集約する
- 型定義は `types/` に集約する

### 共通

- コミットメッセージは英語で、変更内容を簡潔に記述する
- 日本語はドキュメント（`docs/`）とコメントで使用可
- 不要なコードやコメントは残さない

### ブランチ運用

- `main` は保護ブランチ。**`main` へ直接コミット・push しない**
- 変更は機能ブランチを切って行う（例: `feat/...`, `fix/...`, `chore/...`）
- リモートへ push したら `gh pr create` で Pull Request を作成し、CI 通過後にマージする
- `main` への直接コミットは PreToolUse フック（`.claude/settings.json`）でブロックされる

## 機能追加時の品質チェック

機能を追加・変更した際は、コミット前に以下を必ず実行し、エラーがあれば修正すること。

### 1. テストコードの追加

- Rust: `archive/` 配下のロジックには `#[cfg(test)]` モジュールで単体テストを書く
- TypeScript: `utils/` 等のロジックには Vitest でテストを書く（`*.test.ts`）
- コンポーネントの配線（選択、キー操作、確認してから実行する流れ）は、`*.test.tsx` に書く。先頭に `// @vitest-environment happy-dom` を置き、`api/` のモジュールだけを `vi.mock` で差し替える
- 複数のコンポーネントやウィンドウにまたがる操作（ドラッグ、検索、フォーカス、アクセシビリティ）は `e2e/*.e2e.ts` に書く。Rust 側の振る舞いを変えたら `e2e/tauri-mock.js` も合わせる

### 2. フォーマッタ実行

```bash
cargo fmt                     # Rust
pnpm format                   # TypeScript (Biome)
```

### 3. リンター実行

```bash
cargo clippy                  # Rust（警告ゼロであること）
pnpm lint                     # TypeScript (Biome)
```

### 4. テスト実行

```bash
cd src-tauri && cargo test    # Rust テスト
pnpm test                     # TypeScript テスト (Vitest)
pnpm test:e2e                 # 画面の確認 (Playwright。UI を変えたとき。CI では実行しない)
```

### 5. 型チェック

```bash
npx tsc --noEmit              # TypeScript 型チェック
```

エラーが出た場合はすべて修正してからコミットする。

## 重要な設計判断

- **マルチウィンドウ**: Vite の multi-input + Tauri の `WebviewWindow` で実現。同じファイルの二重オープンを防止する（判定は、ウィンドウを開いたときのファイルではなく、いま表示中のファイル。Rust の `viewer_registry` が持つ）
- **設定ウィンドウ**: 3 つ目のウィンドウ（`settings.html` + `src/settings.tsx`）。macOS のアプリメニュー「設定…」（⌘,）で開き、1 つだけ。ビューワーのキー割り当てとホイールの間隔を変える。保存後に `viewer-input-changed` イベントで開いているビューワーへ反映する。ゴミ箱へ移すキー（Delete・⌘+Backspace。修飾キーが付いても同じ）と、macOS の既定メニューのキー（⌘A・⌘Z・⌃⌘F など）は固定で、割り当てられない
- **3カラムレイアウト**: メインウィンドウはお気に入り | フォルダツリー | ファイルリストの3カラム構成
- **遅延読み込み**: フォルダツリーは展開時にそのフォルダ直下のみ取得する
- **見開き表示**: 右綴じ（RTL）と左綴じ（LTR）を切替可能。アーカイブはデフォルト RTL、PDF はデフォルト LTR。先頭ページは単ページ表示。単ページ表示モードにも切替可能
- **見た目（紙と帯）**: 白い紙と墨の黒、見出しはヒラギノ明朝、本文はヒラギノ角ゴ（同梱しない）。色は `src/styles/*.css` の `:root` の変数だけを使い、直接書かない（`src/styles/tokens.test.ts` がコントラストを確かめる）。朱の帯（`--color-obi`）は平台の「おすすめ」の印に取っておく。ビューワーの枠は暗いまま
- **PDF レンダリング**: pdfjs-dist でページ画像にレンダリング。CMap/標準フォント対応で日本語 PDF も表示可能。静的アセットは Vite プラグインで配信。32MiB 未満のファイルは全体を 1 回で読み、32MiB 以上は表示に要る範囲だけを `read_file_range` で読む（`api/pdfFile`。開いているあいだのメモリを減らすため。終わりの 1024 バイトに `startxref` が無いファイルは、32MiB 以上でも全体を読む）。開いた文書は `doc.destroy()` ではなく `utils/pdf` の `closePdf` で破棄する（範囲で読む文書を描画の途中で破棄すると、pdf.js の worker が終わらない）
- **画像転送**: Rust → React は Base64 エンコードした data URL で渡す
- **自然順ソート**: ファイル名とアーカイブ内のページは `natural_order::compare`（`src-tauri/src/natural_order.rs`）で並べる。数字は数値として比べ（ゼロ埋めの有無は問わない）、大文字と小文字は区別しない
- **ネストアーカイブ**: 一時ディレクトリに展開し、アプリ終了まで保持する（親が変わっていなければ、同じ展開先を使い回す）。中のアーカイブが 1 つだけなら選択 UI を出さずに開く
- **兄弟ファイルの順**: ビューワーの前後のファイルへの移動は、メインウィンドウのファイル一覧の並び順（保存値）に合わせる
- **設定永続化**: `tauri-plugin-store` でウィンドウサイズ（論理ピクセル）・カラム幅・お気に入り・表示モード・読み方向・ファイル一覧の並び順・最近開いたフォルダ・本棚の本と読んだ位置（本ごとに `favoriteBook:<id>` と `bookProgress:<id>`。表紙の画像は app data の `covers/<id>.jpg`）・本棚に入れていない本の読んだ位置（`readingPosition:<パス>`。最近読んだ 100 冊まで）・本ごとの最後に開いた日時（`lastOpened:<パス>`。上限なし）・平台の対象（`hiradaiTarget`）・候補に指定したフォルダ（`hiradaiFolders`。前の版の対象を引き継いだ印は `hiradaiTargetsMigrated`）・条件（`hiradaiCondition`）（平台の縮小版は app data の `thumbs/<key>.jpg`。2000 枚まで）・ビューワーのキー割り当て（`viewerKeyBindings`）・ホイールの間隔（`wheelIntervalMs`）を自動保存。項目ごとに別のキーにする（まとめて読み書きすると、同時の保存で片方が消える）。最近開いたフォルダの一覧（`recentFolders`）は、フロントからは書かず、Rust の `record_recent_folder` が 1 件ずつ読んで書き戻す（別々のビューワーが同時に記録しても、どちらも残る）
