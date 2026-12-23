# mekuri - ディレクトリ構成

Tauri v2 + React + Vite の標準的な構成に従う。

```
mekuri/
├── docs/                          # プロジェクトドキュメント
│   ├── requirements.md            #   要件定義書
│   ├── architecture.md            #   アーキテクチャ設計書
│   ├── tech-stack.md              #   技術スタック定義
│   ├── directory-structure.md     #   本ファイル
│   ├── manual.md                  #   操作マニュアル（利用者向け）
│   └── images/                    #   README と操作マニュアルのスクリーンショット（`pnpm screenshots` で撮り直す）
│
├── src/                           # フロントエンド (React/TypeScript)
│   ├── main.tsx                   #   メインウィンドウ エントリポイント
│   ├── viewer.tsx                 #   ビューワーウィンドウ エントリポイント
│   ├── settings.tsx               #   設定ウィンドウ エントリポイント
│   ├── App.tsx                    #   メインウィンドウ ルートコンポーネント
│   ├── ViewerApp.tsx              #   ビューワーウィンドウ ルートコンポーネント
│   ├── SettingsApp.tsx            #   設定ウィンドウ ルートコンポーネント
│   ├── components/                #   コンポーネント
│   │   ├── FavoritesSidebar/      #     お気に入りサイドバー
│   │   │   └── FavoritesSidebar.tsx
│   │   ├── FolderTree/            #     フォルダツリー
│   │   │   ├── FolderTree.tsx     #       ツリー本体
│   │   │   └── TreeNode.tsx       #       ツリーノード
│   │   ├── FileList/              #     ファイルリスト（アーカイブと PDF の一覧、検索結果）
│   │   │   ├── FileList.tsx
│   │   │   └── FileList.test.tsx  #       選択・キー操作・ゴミ箱・並び順のコンポーネントテスト
│   │   ├── Bookshelf/             #     本棚（表紙の格子）
│   │   │   ├── Bookshelf.tsx
│   │   │   └── Bookshelf.test.tsx #       状態の表示・表紙の代わり・右クリックメニューのコンポーネントテスト
│   │   ├── Hiradai/               #     ホームの平台（条件に合う本の表紙・全部見る）
│   │   │   ├── Hiradai.tsx        #       見出し・対象と条件の選択・入れ替える・全部見る
│   │   │   ├── BookGrid.tsx       #       表紙の格子（選び方とキー操作は本棚と同じ）
│   │   │   ├── hiradaiHome.tsx    #       FileList のホームに渡す形を作る
│   │   │   └── Hiradai.test.tsx   #       平台のコンポーネントテスト
│   │   ├── RecentFolders/         #     最近開いたフォルダの一覧
│   │   │   └── RecentFolderList.tsx
│   │   ├── ConfirmDialog/         #     確認ダイアログ
│   │   │   └── ConfirmDialog.tsx
│   │   ├── ContextMenu/           #     メインウィンドウの右クリックメニュー（キーボードでも使える）
│   │   │   └── ContextMenu.tsx
│   │   ├── NestedSelector/        #     ビューワーのネストしたアーカイブの選択画面
│   │   │   └── NestedSelector.tsx
│   │   ├── SubfolderPanel/        #     ビューワーの移動先フォルダのパネル
│   │   │   └── SubfolderPanel.tsx
│   │   ├── SpreadViewer/          #     見開きビューワー
│   │   │   ├── SpreadViewer.tsx   #       ビューワー本体
│   │   │   ├── ViewerNotice.tsx   #       開けない・空のときの画面
│   │   │   ├── ResumeNotice.tsx   #       続きから開いたことの知らせと「最初から読む」
│   │   │   ├── ResumeNotice.test.tsx #     ResumeNotice のコンポーネントテスト
│   │   │   └── PageImage.tsx      #       画像表示コンポーネント
│   │   ├── Settings/              #     設定ウィンドウの部品
│   │   │   ├── KeyBindingRow.tsx  #       操作ごとのキーの一覧・追加・削除
│   │   │   ├── KeyBindingRow.test.tsx #   KeyBindingRow のコンポーネントテスト
│   │   │   └── WheelIntervalField.tsx #   ホイールの間隔の入力
│   │   ├── UndoNotice/            #     元に戻せる操作の知らせ（移した・本棚から出した）
│   │   │   ├── UndoNotice.tsx
│   │   │   └── UndoNotice.test.tsx #      UndoNotice のコンポーネントテスト
│   │   ├── UpdateBanner/          #     アップデート状態バナー
│   │   │   └── UpdateBanner.tsx
│   │   └── Icons/                 #     カスタム SVG アイコン
│   │       └── Icons.tsx
│   ├── hooks/                     #   カスタムフック
│   │   ├── useArchiveLoader.ts    #     アーカイブ読み込み・内容分析・ネスト展開
│   │   ├── usePdfLoader.ts        #     PDF 読み込み・ページレンダリング
│   │   ├── useSiblingNavigation.ts #    兄弟ファイル間ナビゲーション
│   │   ├── useContextMenu.ts      #     コンテキストメニュー
│   │   ├── useConfirmDialog.ts    #     確認ダイアログの表示と結果の受け取り
│   │   ├── useTrashConfirm.ts     #     ゴミ箱へ移す前の確認
│   │   ├── useColumnResize.ts     #     ツリー列の幅のドラッグ変更と保存
│   │   ├── useFolderDropTarget.ts #     フォルダの行をファイルの落とし先にする
│   │   ├── useFavoriteBooks.ts    #     本棚の読み込み（登録・位置・存在・表紙）
│   │   ├── useHiradai.ts          #     平台の中身（集める・選び直す・入れ替える）
│   │   ├── useThumbnails.ts       #     平台の縮小版（見えている本だけ、同時に 2 冊まで）
│   │   ├── useBookProgress.ts     #     ビューワーでの本の位置の保存と読了
│   │   ├── useRecentFolders.ts    #     最近開いたフォルダの読み込みと絞り込み
│   │   ├── useElementSize.ts      #     要素サイズの追跡 (ResizeObserver)
│   │   ├── useFileSelection.ts    #     ファイル複数選択（Cmd/Shift クリック）
│   │   ├── useGridSelection.ts    #     表紙の格子（本棚・平台）の選び方とキー操作
│   │   ├── useFileSort.ts         #     ファイル一覧の並び順の復元と保存
│   │   ├── useFolderSearch.ts     #     お気に入り配下のデバウンス付き検索
│   │   ├── useMainWindowSetup.ts  #     メインウィンドウの設定復元・表示・リサイズ保存
│   │   ├── useUndo.ts             #     直前の操作を元に戻す知らせの状態
│   │   ├── useUpdater.ts          #     アプリ内アップデートの状態と操作
│   │   ├── useViewerInputSettings.ts #  ビューワーのキー割り当て・ホイールの間隔の読み込みと追従
│   │   ├── useViewerSettings.ts   #     表示モード・読み方向の復元と永続化
│   │   └── useWindowResize.ts     #     ウィンドウリサイズ検知
│   ├── utils/                     #   ユーティリティ
│   │   ├── spreadLayout.ts        #     見開きレイアウト計算（RTL/LTR 対応）
│   │   ├── spreadLayout.test.ts   #     spreadLayout テスト
│   │   ├── spreadNavigation.ts    #     ページ移動の入力判定 (クリック・ホイール・進捗バー)
│   │   ├── keyBindings.ts         #     ビューワーのキー割り当て (既定・判定・予約キー・保存値の検証)
│   │   ├── keyBindings.test.ts    #     keyBindings テスト
│   │   ├── spreadNavigation.test.ts #   spreadNavigation テスト
│   │   ├── trashConfirm.ts        #     ゴミ箱移動の確認メッセージ
│   │   ├── trashConfirm.test.ts   #     trashConfirm テスト
│   │   ├── undoMessages.ts        #     元に戻せる操作の知らせの文
│   │   ├── undoMessages.test.ts   #     undoMessages テスト
│   │   ├── pdf.ts                 #     PDF 読み込み・レンダリング・破棄（pdfjs-dist）
│   │   ├── pdfTail.ts             #     ファイルの終わりに PDF の目印（startxref）があるかの判定
│   │   ├── fileType.ts            #     ファイル種別判定
│   │   ├── fileType.test.ts       #     fileType テスト
│   │   ├── windowLabel.ts         #     ファイル名の抽出・ウィンドウタイトル
│   │   ├── windowLabel.test.ts    #     windowLabel テスト
│   │   ├── updateState.ts         #     アップデート UI の状態遷移 reducer
│   │   ├── updateState.test.ts    #     updateState テスト
│   │   ├── updateProgress.ts      #     ダウンロード進捗の集計
│   │   ├── updateProgress.test.ts #     updateProgress テスト
│   │   ├── folderTree.ts          #     フォルダツリーの純粋操作 (子のマージ・開閉・削除・階層の計算)
│   │   ├── folderTree.test.ts     #     folderTree テスト
│   │   ├── paths.ts               #     パスの文字列の扱い（/ と \ の両方に対応）
│   │   ├── paths.test.ts          #     paths テスト
│   │   ├── fileSort.ts            #     ファイル一覧の並べ替え
│   │   ├── naturalOrder.ts        #     自然順の比較（Rust と同じ結果）
│   │   ├── favoriteBooks.ts       #     本棚の本と位置の検証・再開と保存の判定・本棚の状態
│   │   ├── recentFolders.ts       #     最近開いたフォルダの記録と解決
│   │   ├── favorites.ts           #     フォルダの中にあるお気に入りの抽出
│   │   ├── hiradai.ts             #     平台の条件・選び方・冊数・帯の文言
│   │   ├── settingsValues.ts      #     settings.json から読んだ値の検証
│   │   ├── columnLayout.ts        #     ツリー列の幅の制限
│   │   ├── listKeyboard.ts        #     一覧・ツリーのキー操作での移動先
│   │   ├── （上の各ファイルに、同名の *.test.ts がある）
│   │   ├── selection.ts           #     選択トグル・範囲選択の純粋ロジック
│   │   └── selection.test.ts      #     selection テスト
│   ├── types/                     #   型定義
│   │   ├── index.ts               #     共通型（DirectoryEntry）
│   │   └── hiradai.ts             #     平台の条件と本（HiradaiCondition・HiradaiBook）
│   └── styles/                    #   スタイル
│       ├── global.css             #     グローバルスタイル（メインウィンドウ）
│       ├── viewer.css             #     ビューワー用スタイル
│       ├── settings.css           #     設定ウィンドウ用スタイル
│       └── tokens.test.ts         #     色の変数のコントラストの確認
│
├── e2e/                           # 画面の確認 (Playwright)
│   ├── tauri-mock.js              #   Tauri の IPC を差し替えるモック（仮のファイルツリーと store）
│   ├── helpers.ts                 #   メインウィンドウの操作とモックの読み取り
│   ├── pdf-fixtures.ts            #   テストで使う PDF を作る（日本語の CMap、横長、ページなし、暗号化）
│   ├── screenshots/               #   ドキュメントのスクリーンショットを撮る（`pnpm screenshots`。e2e では走らない）
│   │   ├── playwright.config.ts   #     撮るときの Playwright 設定
│   │   ├── docs.shot.ts           #     撮る画面と見本のデータ（架空の楽譜）
│   │   └── sampleArt.ts           #     架空の楽譜の表紙と五線譜のページを SVG で描く
│   └── *.e2e.ts                   #   テスト（お気に入り・ツリー・一覧・検索・選択・ゴミ箱・移動・最近開いたフォルダ・本棚・平台・ビューワー・PDF・設定・アップデーター・アクセシビリティ・ビューワーの入力設定・設定ウィンドウ）
│
├── src-tauri/                     # バックエンド (Rust/Tauri)
│   ├── Cargo.toml                 #   Rust 依存定義
│   ├── tauri.conf.json            #   Tauri 設定（ウィンドウ、権限等）
│   ├── capabilities/              #   Tauri v2 権限設定
│   │   ├── default.json           #     全ウィンドウ共通の権限
│   │   └── updater.json           #     アップデータ・再起動 (main ウィンドウのみ)
│   ├── src/
│   │   ├── main.rs                #     エントリポイント
│   │   ├── lib.rs                 #     ライブラリルート
│   │   ├── commands/              #     Tauri コマンド
│   │   │   ├── mod.rs             #       モジュール定義
│   │   │   ├── fs.rs              #       ファイルシステム操作コマンド (filesystem へ委譲)
│   │   │   ├── archive.rs         #       アーカイブ操作コマンド
│   │   │   ├── covers.rs          #       本の表紙と平台の縮小版の保存・読み出し・削除コマンド (filesystem へ委譲)
│   │   │   ├── recent_folders.rs  #       最近開いたフォルダの記録コマンド (recent_folders へ委譲)
│   │   │   └── viewer.rs          #       ビューワーウィンドウの割り当て・表示中のファイルの通知
│   │   ├── settings_window.rs     #     設定ウィンドウを開く・アプリメニューの「設定…」「アップデートを確認…」
│   │   ├── recent_folders.rs      #     最近開いたフォルダの一覧への記録 (Tauri 非依存)
│   │   ├── viewer_registry.rs     #     ビューワーのラベルと表示中のファイルの対応 (Tauri 非依存)
│   │   ├── window_label.rs        #     ビューワーのラベルとファイル名の計算
│   │   ├── filesystem/            #     ファイルシステム操作ロジック (Tauri 非依存)
│   │   │   ├── mod.rs             #       走査・検索・本の収集・移動・ゴミ箱・存在の確認
│   │   │   ├── covers.rs          #       表紙の画像の保存・読み出し・削除
│   │   │   └── thumbs.rs          #       平台の縮小版の保存・読み出し（2000 枚の上限）
│   │   └── archive/               #     アーカイブ処理ロジック
│   │       ├── mod.rs             #       モジュール定義
│   │       ├── zip.rs             #       ZIP 処理
│   │       └── rar.rs             #       RAR 処理
│   └── icons/                     #   アプリアイコン
│
├── index.html                     #   メインウィンドウ HTML
├── viewer.html                    #   ビューワーウィンドウ HTML
├── settings.html                  #   設定ウィンドウ HTML
├── vite.config.ts                 #   Vite 設定
├── playwright.config.ts           #   Playwright 設定（e2e）
├── tsconfig.json                  #   TypeScript 設定
├── tsconfig.e2e.json              #   e2e の型チェック用の設定
├── biome.json                     #   Biome 設定（リンタ + フォーマッタ）
├── package.json                   #   フロントエンド依存定義
├── pnpm-lock.yaml                 #   ロックファイル
├── CLAUDE.md                      #   AI アシスタント向け開発ガイド
├── README.md                      #   プロジェクト概要
└── LICENSE                        #   MIT ライセンス
```

## 構成のポイント

### マルチウィンドウ対応

Tauri v2 のマルチウィンドウ機能を使うため、フロントエンドのエントリポイントを3つ用意する。

- `index.html` + `src/main.tsx` → メインウィンドウ
- `viewer.html` + `src/viewer.tsx` → ビューワーウィンドウ
- `settings.html` + `src/settings.tsx` → 設定ウィンドウ（macOS のアプリメニューの「設定…」から開く）

Vite の `build.rollupOptions.input` で複数エントリを指定する。

### Rust モジュール分割

- `commands/`: Tauri の `#[tauri::command]` を定義するレイヤー。入出力の変換を行う
- `filesystem/`: ディレクトリ走査・検索・本の収集・移動・ゴミ箱の実装レイヤー。Tauri に依存しない純粋なロジック
- `archive/`: アーカイブ処理の実装レイヤー。Tauri に依存しない純粋なロジック

この分離により、実装ロジックの単体テストが書きやすくなる。
