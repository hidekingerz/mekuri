# mekuri

圧縮ファイル（ZIP/RAR）内の画像と PDF を見開き表示で閲覧するデスクトップアプリケーション。

## スクリーンショット

メインウィンドウのホーム（上の平台に、しばらく開いていない本が並ぶ。下は本棚で、読んだ位置と読了が表紙の下に出る）:

![メインウィンドウのホーム](docs/images/main-home.png)

フォルダを選んだ画面（お気に入り | フォルダツリー | ファイル一覧の 3 列。★ は本棚に入れた本）:

![フォルダを選んだ画面](docs/images/main-folder.png)

ビューワーウィンドウ（左綴じの見開き表示。フッターでページ送り・前後のファイル・表示モード・読み方向・ファイルの移動・本棚を切り替える）:

![ビューワーウィンドウ](docs/images/viewer-spread.png)

3 ページ表示モード（左綴じ。譜面のように横に続けて読みたいときに便利）:

![3 ページ表示](docs/images/viewer-triple.png)

スクリーンショットの楽譜と表紙はすべて架空のものです。`pnpm screenshots` で撮り直せます。

## 特徴

- **見開きビューワー**: ZIP（`.zip`・`.cbz`）・RAR（`.rar`・`.cbr`）の中の画像と PDF を見開きで表示する。右綴じと左綴じを切り替えられ、単ページ・3 ページ・ウィンドウ追従の表示にもできる。表紙は 1 ページだけ、横長のページは 1 枚だけで表示する
- **続きから読む**: 読んだ位置を本ごとに覚え、次に開くと続きのページから表示する。最後の見開きまで読むと読了になる
- **本棚**: 読みかけの本を本棚に入れ、表紙・読んだ位置・読了を一覧で見る。mekuri の中で本を動かすと、登録も付いていく
- **平台**: ホームに、しばらく開いていない本や開いた記録のない本を数冊並べる。「全部見る」で条件に合う本をすべて出す
- **探す**: お気に入りのフォルダ・フォルダツリー・ファイル一覧（名前・更新日時・サイズで並べ替え）・名前での検索・最近開いたフォルダから本を探す
- **整理する**: 本をフォルダへドラッグして移す（Finder からのドラッグも受け付ける）。ビューワーの移動パネルからも移せる。ファイルとフォルダを、確認のあとにゴミ箱へ移す。移動と本棚から出す操作は元に戻せる
- **前後のファイル**: ビューワーから、同じフォルダの前後のファイルへファイル一覧の並び順で移る。最後のページで送ると、次のファイルを案内する
- **設定**: ビューワーのキーの割り当てと、ホイールでページを送る間隔を変える（macOS のアプリメニューの「設定…」）
- **アプリ内アップデート**: 新しい版を起動時と、開いたままならメインウィンドウに戻ったとき（1 時間に 1 回まで）に確かめ、ダウンロード・インストール・再起動まで行える（macOS）

使い方の詳細とキーボードショートカットは [操作マニュアル](docs/manual.md) を参照してください。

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

# 単体テストとコンポーネントのテスト（Vitest）
pnpm test

# 画面の確認（Playwright。ビルドしてから、IPC のモックの上でメインウィンドウを操作する）
pnpm test:e2e

# ミューテーションテスト（mutator、対象は src/utils。`--since main` を付けると差分だけ）
pnpm test:mutation

# README と操作マニュアルのスクリーンショットを docs/images/ に撮り直す
pnpm screenshots

# Rust リント
cd src-tauri && cargo clippy

# Rust フォーマット
cd src-tauri && cargo fmt

# Rust テスト
cd src-tauri && cargo test
```

## キーボードショートカット

メインウィンドウとビューワーのキー一覧は、[操作マニュアルのキーボードショートカット一覧](docs/manual.md#キーボードショートカット一覧) にあります。ビューワーのキーは、macOS のアプリメニューの「設定…」（`Cmd + ,`）で割り当てを変えられます。

## 技術スタック

- **Tauri v2** (Rust + React)
- **React 19** + TypeScript
- **Vite**

## ドキュメント

- [操作マニュアル](docs/manual.md)
- [要件定義書](docs/requirements.md)
- [アーキテクチャ設計書](docs/architecture.md)
- [技術スタック](docs/tech-stack.md)
- [ディレクトリ構成](docs/directory-structure.md)

## ライセンス

MIT
