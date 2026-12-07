# mekuri

圧縮ファイル（ZIP/RAR）内の画像と PDF を見開き表示で閲覧するデスクトップアプリケーション。

## スクリーンショット

メインウィンドウ（お気に入り | フォルダツリー | ファイル一覧の 3 カラム。フォルダを右クリックすると、お気に入りへの追加やゴミ箱への移動ができる）:

![メインウィンドウ](docs/images/main-window.png)

ビューワーウィンドウ（右綴じの見開き表示。フッターでページ送り・表示モード・読み方向を切り替える）:

![ビューワーウィンドウ](docs/images/viewer-window.png)

3 ページ表示モード（左綴じ。譜面のように横に続けて読みたいときに便利）:

![3 ページ表示](docs/images/viewer-triple.png)

## 特徴

- **お気に入りフォルダ**: よく使うフォルダを登録して素早くアクセス
- **フォルダツリー**: ディレクトリ階層をツリー表示し、アーカイブファイルを探索。不要になったフォルダは右クリックから中身ごとゴミ箱へ移動できる
- **ファイル一覧**: 件数を表示し、名前・更新日時・サイズで並べ替えられる。複数選択してまとめてゴミ箱へ移動したり、フォルダへドラッグして移動したりできる。Finder から一覧やフォルダへドラッグしたファイルも、落とした先へ移動する
- **最近開いたフォルダ**: ビューワでファイルを開いたフォルダを覚えておき、再起動後もそこへすぐ戻れる
- **検索**: 選択中のお気に入りの中から、フォルダとファイルを名前で探せる
- **見開きビューワー**: アーカイブ内の画像と PDF を2ページ並列で表示（右綴じ・左綴じを切替）。単ページ・3 ページ・ウィンドウ追従表示にも切り替えられる。横長のページは自動で単独表示
- **マルチウィンドウ**: メインウィンドウとビューワーウィンドウの分離
- **設定の永続化**: ウィンドウサイズやカラム幅、ファイル一覧の並び順を自動保存
- **アプリ内アップデート**: 新しい版を起動時に確認し、アプリメニューの「アップデートを確認…」からも確かめられる。ダウンロード・インストール・再起動まで行える（macOS）

## 必要環境

### システム要件

- **Node.js** 18以上
- **pnpm** 8以上
- **Rust** 1.70以上

### macOS

Xcode Command Line Toolsが必要です:

```bash
xcode-select --install
```

### Windows

- [Microsoft Visual Studio C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)
- [WebView2](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)

## セットアップ

```bash
# リポジトリをクローン
git clone https://github.com/hidekingerz/mekuri.git
cd mekuri

# 依存関係をインストール
pnpm install
```

## 開発

```bash
# 開発モードで起動（ホットリロード有効）
pnpm tauri dev
```

## ビルド

```bash
# プロダクションビルド（macOS）
pnpm tauri build --bundles app

# プロダクションビルド（DMGも作成）
pnpm tauri build --bundles dmg
```

ビルド成果物は以下に生成されます:

- **macOS**: `src-tauri/target/release/bundle/macos/mekuri.app`
- **macOS (DMG)**: `src-tauri/target/release/bundle/dmg/mekuri_x.x.x_aarch64.dmg`
- **Windows**: `src-tauri/target/release/bundle/msi/` または `nsis/`

## テスト・リント

```bash
# TypeScript リント
pnpm lint

# TypeScript フォーマット
pnpm format

# TypeScript テスト
pnpm test

# Rust リント
cd src-tauri && cargo clippy

# Rust フォーマット
cd src-tauri && cargo fmt

# Rust テスト
cd src-tauri && cargo test
```

## キーボードショートカット

### メインウィンドウ

| キー | 動作 |
|------|------|
| `↑` / `↓` | ファイル一覧・フォルダツリーで項目を移動 |
| `Shift + ↑` / `↓` | ファイルの範囲選択 |
| `Enter` | 選択中のファイルをすべてビューワーで開く |
| `←` / `→` | フォルダツリーで折りたたみ / 展開 |
| `Esc` | 選択解除 |
| `Delete`（Mac のノートでは `fn + Delete`）/ macOS では `Cmd + Backspace` | 選択したファイルをゴミ箱へ（確認あり） |

フォルダはショートカットでは消せません。フォルダツリーで右クリックし、「ゴミ箱に移動」を選ぶと中身ごとゴミ箱へ移ります（確認あり）。

### ビューワー

下のキーは既定の割り当てです。メニューの「設定…」（`Cmd + ,`）で、キーの割り当てとホイールでページを送る間隔を変えられます。

| キー | 動作 |
|------|------|
| `Space` | 次のページへ |
| `←` / `→` | ページ送り/戻し（右綴じでは ← が次、左綴じでは → が次） |
| `Home` / `End` | 最初/最後のページへ |
| `Alt + ↓` | 同一フォルダ内の次のアーカイブを開く（一覧で下の項目） |
| `Alt + ↑` | 同一フォルダ内の前のアーカイブを開く（一覧で上の項目） |
| マウスホイール | ページ送り/戻し |
| マウスの戻る / 進むボタン | 同一フォルダ内の前 / 次のアーカイブを開く |

前後のアーカイブへの移動は、フッター右側の ▲（前）/ ▼（次）ボタンと右クリックメニューの「次のファイル」「前のファイル」からも行えます。移動の順は、メインウィンドウのファイル一覧の並び順（名前・更新日時・サイズ、昇順・降順）に合わせます。

## 技術スタック

- **Tauri v2** (Rust + React)
- **React 19** + TypeScript
- **Vite**

## ドキュメント

- [要件定義書](docs/requirements.md)
- [アーキテクチャ設計書](docs/architecture.md)
- [技術スタック](docs/tech-stack.md)
- [ディレクトリ構成](docs/directory-structure.md)

## ライセンス

MIT
