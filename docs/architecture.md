# mekuri - アーキテクチャ設計書

## 全体構成

```
┌─────────────────────────────────────────────────┐
│                   Tauri App                     │
│                                                 │
│  ┌──────────────┐       ┌────────────────────┐  │
│  │ メインウィンドウ │       │ ビューワーウィンドウ   │  │
│  │  (React)     │       │  (React)           │  │
│  │              │       │                    │  │
│  │ フォルダツリー  │──開く──▶│ 見開きビューワー     │  │
│  │              │       │                    │  │
│  └──────┬───────┘       └────────┬───────────┘  │
│         │                        │              │
│  ───────┼────── Tauri IPC ───────┼──────────    │
│         │                        │              │
│  ┌──────┴────────────────────────┴───────────┐  │
│  │            Rust バックエンド                 │  │
│  │                                           │  │
│  │  ┌─────────────┐  ┌────────────────────┐  │  │
│  │  │ フォルダ走査   │  │ アーカイブ画像抽出   │  │  │
│  │  │ (fs module) │  │ (archive module)  │  │  │
│  │  └─────────────┘  └────────────────────┘  │  │
│  └───────────────────────────────────────────┘  │
└─────────────────────────────────────────────────┘
```

## レイヤー構成

### 1. フロントエンド（React / TypeScript）

UI の描画とユーザー操作を担当する。Tauri の IPC（`invoke`）経由で Rust バックエンドと通信する。

| コンポーネント | 責務 |
|---------------|------|
| `FavoritesSidebar` | お気に入りフォルダの一覧表示・選択・削除（コンテキストメニュー） |
| `FolderTree` | ディレクトリ階層のツリー表示・操作、コンテキストメニュー（お気に入り追加・ゴミ箱）、検索に一致したフォルダの一覧。お気に入りごとに作り直す（`key`）。読み込みの結果は、待っているあいだに変わったかもしれない最新のツリーへ反映する |
| `TreeNode` | ツリーノード描画・展開/折りたたみ |
| `FileList` | 選択中フォルダ内のアーカイブ・PDF の一覧表示、並べ替え、検索結果の表示（ファイルにはお気に入りからの場所を添える）。同じフォルダの読み直しでは一覧を出したままにする |
| `RecentFolderList` | 最近開いたフォルダの一覧 |
| `Hiradai`（`BookGrid`・`hiradaiHome`） | ホームの一番上の平台。対象と条件の選択、「入れ替える」「全部見る（N 冊）」「戻る」、表紙の格子（選び方とキー操作は本棚と同じ）。`hiradaiHome` は `FileList` の `home` に渡す形（全部見るあいだは本棚・最近の代わりに出す）を作る |
| `SpreadViewer` | 見開き/単ページ画像表示・ページ送り・プログレスバー・読み方向切替。`SpreadViewerHandle` を `useImperativeHandle` で公開し、外部からモード切替が可能 |
| `PageImage` | 個別の画像表示 |
| `Settings`（`KeyBindingRow`・`WheelIntervalField`） | 設定ウィンドウの部品。操作ごとのキーの一覧・追加・削除・既定に戻す、ホイールの間隔の入力 |
| `Icons` | カスタム SVG アイコン（ChevronRight, FolderIcon, ArchiveIcon, PdfIcon, RtlIcon, LtrIcon 等） |

見た目は「紙と帯」。色と書体は `styles/` の各ファイルの `:root` の変数に集め、ほかの場所に色を直接書かない（`global.css` はメインと設定、`viewer.css` はビューワーの枠）。文字と印のコントラスト（文字 4.5:1、印とフォーカスの輪 3:1）と、エラーの色が帯の朱と見分けられることは `styles/tokens.test.ts` が確かめる。帯（`--color-obi`）は平台の「おすすめ」の印に取っておき、エラーや状態には使わない

### 2. バックエンド（Rust）

ファイルシステム操作とアーカイブ処理を担当する。Tauri Command として公開し、フロントエンドから呼び出す。

| モジュール | 責務 |
|-----------|------|
| `commands/fs` | Tauri IPC コマンドの定義（ファイルシステム操作）。引数変換のみ行い `filesystem` に委譲 |
| `commands/archive` | Tauri IPC コマンドの定義（アーカイブ操作） |
| `commands/viewer` | Tauri IPC コマンドの定義（ビューワーウィンドウの割り当て `claim_viewer_label`、表示中のファイルの通知 `viewer_showing`） |
| `commands/recent_folders` | Tauri IPC コマンドの定義（最近開いたフォルダの記録 `record_recent_folder`）。settings.json の読み書きだけを行い、一覧の組み立ては `recent_folders` に委譲 |
| `recent_folders` | 最近開いたフォルダの一覧に、開いた記録を足す（Tauri 非依存）。読んでから書き戻すまでを 1 件ずつ行う |
| `viewer_registry` | ビューワーウィンドウのラベルと、いま表示中のファイルの対応（Tauri 非依存）。開こうとしたファイルを表示中のウィンドウがあるかを判定し、新しいウィンドウのラベルを決める |
| `window_label` | ビューワーウィンドウのラベル（パスのハッシュ）とファイル名の計算 |
| `settings_window` | 設定ウィンドウを開く（開いていれば前に出す）。アプリメニューの「設定…」（⌘,）と「アップデートを確認…」を組み立てる |
| `filesystem` | ディレクトリ走査・検索・本の収集・移動・ゴミ箱の実装ロジック（Tauri 非依存）。`filesystem/covers` は本棚の表紙、`filesystem/thumbs` は平台の縮小版の保存 |
| `archive` | アーカイブ処理の実装ロジック（Tauri 非依存） |
| `archive/zip` | ZIP/CBZ ファイル処理 |
| `archive/rar` | RAR/CBR ファイル処理 |

## Tauri IPC コマンド設計

### フォルダ走査

```
Command: read_directory
Input:   { path: string }
Output:  DirectoryEntry[]

DirectoryEntry {
  name: string
  path: string
  is_dir: boolean
  is_archive: boolean
  is_pdf: boolean
  has_subfolders: boolean
  modified_ms: number | null   // 最終更新日時（UNIX ミリ秒）
  size: number | null          // ファイルサイズ（バイト）。フォルダは null
}
```

ツリーの遅延読み込みに対応する。フォルダを展開した時点でそのフォルダの直下のみを取得する。
`has_subfolders` はサブフォルダの有無を示し、UI 側でシェブロン表示の制御に使用する。
結果はディレクトリ優先、自然順ソート済みで返却される。隠しファイルと、アーカイブでも PDF でもないファイルは除外される。

### ビューワーウィンドウの割り当て

```
Command: claim_viewer_label
Input:   { path: string }
Output:  string | null

Command: viewer_showing
Input:   { path: string }
Output:  void
```

`claim_viewer_label` は、`path` を表示中のビューワーウィンドウがあればそれを前に出して `null` を返し、無ければ新しく作るウィンドウのラベルを返す（ウィンドウを作るのはフロント側）。返したラベルは、その時点で `path` を表示するものとして覚え、ウィンドウができたのを確かめる（次の呼び出しで存在を見るか、`viewer_showing` が届く）までは「作成待ち」として扱う。作成待ちのあいだに同じ `path` で呼ばれたら、同じラベルを返す（同じラベルのウィンドウを 2 つ作れないことは Tauri の検査に任せている。作成に失敗していた場合は作り直しになり、それまで控えは残る）。閉じたウィンドウの控えは、呼ばれるたびに捨てる（作成待ちのものは残す）。

`viewer_showing` は、呼び出したビューワーウィンドウが `path` を表示していることを覚える。

### 最近開いたフォルダの記録

```
Command: record_recent_folder
Input:   { folder: string, file: string, openedAt: number }
Output:  void
```

settings.json の `recentFolders` の一覧を読み、`folder` の記録を先頭に足して書き戻す。同じフォルダの前の記録は除き、10 件を超えた古い記録と、形の違う項目は捨てる。保存された値が一覧でなければ、空の一覧として扱う。`openedAt` はミリ秒の整数。

一覧は 1 つのキーに置いてあるので、ビューワーがそれぞれ「読んで、1 件足して、書き戻す」と、同時の記録で片方が消える。どのウィンドウの記録もこのコマンドを通し、読んでから書き戻すまでを 1 件ずつ行う（`recent_folders::Recorder` の鍵）。フロントは `recentFolders` を読むだけで、書かない。

### 検索

```
Command: search_directory
Input:   { path: string, query: string }
Output:  DirectoryEntry[]
```

`path` 以下を再帰的にたどり、名前に `query` を含むフォルダ・アーカイブ・PDF を返す。大文字と小文字、合成の違い（NFC と NFD。macOS では濁点・半濁点のある名前が分解された形で保存されていることがある）は区別しない。隠しファイルと隠しフォルダの中は対象にしない。結果はディレクトリ優先、自然順ソート済み。`path` を読めなければ `Err` を返し、途中のサブフォルダが読めない場合はそのフォルダを飛ばす。

フロントエンド（`useFolderSearch`）は、検索語の前後の空白を除き、入力が 300ms 止まってから呼ぶ。前の検索語の応答が後から返っても使わない。失敗は「一致なし」と区別して表示する。

### ファイルの読み出し（PDF）

```
Command: file_len
Input:   { path: string }
Output:  number

Command: read_file_range
Input:   { path: string, offset: number, length: number, expectedLen?: number }
Output:  ArrayBuffer
```

`file_len` はファイルの大きさ（バイト）を返す。開けない・読めないファイル（フォルダを含む）は `Err`（`Failed to read file: <OS のエラー>`）を返す。

`read_file_range` は、ファイルの `offset` から `length` バイトを返す。ファイルの終わりを越えるぶんは返さない（`offset` が終わり以降なら空）。`expectedLen` を渡すと、ファイルの大きさがそれと違うときに `Err`（`Failed to read file: the file changed while it was open`）を返す。範囲ごとに読んでいるあいだにファイルが別のものに変わると、2 つのファイルの中身が混ざるため。中身は base64 にせず、バイト列のまま `ipc::Response` で渡す。どちらも別スレッドで読み、メインスレッドを止めない。

### アーカイブ内容分析

```
Command: analyze_archive_contents
Input:   { archive_path: string }
Output:  ArchiveContents

ArchiveContents =
  | { type: "Images", names: string[] }       // 画像を含む（自然順ソート済み）
  | { type: "NestedArchives", names: string[] } // ネストアーカイブを含む
  | { type: "Empty" }                          // 画像もアーカイブもなし
```

アーカイブを開く際に最初に呼ばれる。画像を直接含む場合はそのまま表示、ネストアーカイブを含む場合は選択 UI を表示する（1 つだけなら、選択 UI を出さずにそれを展開して表示する）。

### アーカイブ画像一覧取得

```
Command: list_archive_images
Input:   { archive_path: string }
Output:  string[]   // 画像エントリ名の自然順ソート済みリスト
```

### アーカイブ画像データ取得

```
Command: get_archive_image
Input:   { archive_path: string, entry_name: string }
Output:  string   // Base64 エンコードされた data URL（例: "data:image/jpeg;base64,..."）
```

MIME タイプは拡張子から推定する（`.png` → `image/png`, `.webp` → `image/webp`, `.gif` → `image/gif`, その他 → `image/jpeg`）。

### ネストアーカイブ展開

```
Command: extract_nested_archive
Input:   { parent_path: string, nested_name: string }
Output:  string   // 展開された一時ファイルのパス
```

親アーカイブ内のネストアーカイブを一時ディレクトリに展開し、そのパスを返す。同じ親の同じネストアーカイブをもう一度開いたときは、親を開くことができ、その更新日時とサイズが変わっておらず、展開先が残っていれば、展開し直さずに同じパスを返す（前後のファイルを行き来するたびに一時ディレクトリが増えるのを防ぐ）。一時ディレクトリはアプリが動いているあいだ保持し、アプリ側では片付けない（OS の一時フォルダの掃除に任せる）。

### ファイルのゴミ箱移動

```
Command: trash_file
Input:   { path: string }
Output:  void

Command: trash_files
Input:   { paths: string[] }
Output:  void
```

`trash_files` は全パスを事前検証し、無効なものがあれば何も削除せずエラーを改行区切りでまとめて `Err` として返す。検証を通った場合は `trash::delete_all` で 1 回の操作としてゴミ箱へ送る（macOS では Finder 呼び出しが 1 回で済み、逐次削除より高速）。
完了後はフロントエンドが `file-trashed` イベントを emit し、他ウィンドウのファイルリストが再読込される。

### フォルダのゴミ箱移動

```
Command: count_files
Input:   { path: string }
Output:  number   // ファイルリストに出るファイル（アーカイブと PDF）の数。サブフォルダを含み、隠しファイル・隠しフォルダの中・フォルダ自体・シンボリックリンク先は数えない

Command: trash_folder
Input:   { path: string }
Output:  void
```

フォルダツリーのコンテキストメニューから使う。確認ダイアログに出す件数を `count_files` で取ってから、`trash_folder` で中身ごとゴミ箱へ送る。`trash_folder` は、存在しないパス・ファイル・親を持たないパス（`/` など）を拒否する。ファイル用の `trash_file` / `trash_files` はフォルダを受け付けないまま変えていない。

### 本棚

```
Command: existing_files
Input:   { paths: string[] }
Output:  string[]   // paths のうち、いま存在するファイル

Command: save_cover
Input:   { id: string, data: string }   // data は JPEG の base64
Output:  void

Command: read_cover
Input:   { id: string }
Output:  string | null   // data:image/jpeg;base64,… 。表紙が無ければ null

Command: delete_cover
Input:   { id: string }
Output:  void
```

本棚は、登録が変わったとき（`favorite-books-changed`）、ファイルが動いた・消えたとき、メインウィンドウが前面に来たときに読み直す。ページ送りのたびの位置の保存は知らせを送らないので、ビューワーで読み進めた位置は、メインウィンドウに戻った時点で本棚に出る。`existing_files` は本棚を出すときと再読み込みのときに、登録した本が見つかるかどうかを一度に確かめる（外付けドライブを外しているあいだも登録は消さず、「見つかりません」と出すため）。表紙の画像は、アプリのデータ用のフォルダ（`app_data_dir`）の `covers/<id>.jpg` に保存する。ファイル名は、パスではなく登録ごとの ID（UUID）から作るので、本が動いても付け替えずに済む。縮小は画面側（canvas）で行い、Rust は保存・読み出し・削除だけを受け持つ（`filesystem/covers.rs`。`id` は UUID の形のものだけを受け付ける）。表紙は、登録したときと、本棚を読み込んだときに表紙の画像が無くファイルが見つかった本について、`api/favoriteBooks` の列で 1 冊ずつ作る（列に並んでいる本・作っている本は重ねて並べない。作るのは順番が来たときのパスから）。作れなかったときは、順に行う変更の中で登録を読み直して `coverFailures` を 1 足す（外された本・その間に付け替えられた本には書かない）。メインウィンドウを開いているあいだは、作れなかった本（id とそのときのパス）をメインウィンドウのメモリに覚えて作り直さない（メインウィンドウを閉じて開き直すと覚えた内容は消え、もう一度作る。回数は登録に保存しているので、合わせて 3 回で止まる）。表紙を作るのはメインウィンドウで、ビューワーは登録だけをする（2 つのウィンドウが同じ本の表紙を作って、失敗の回数を二重に使わないため）。

### 平台

```
Command: collect_books
Input:   { path: string }
Output:  DirectoryEntry[]   // is_dir は常に false。フォルダは返さない

Command: save_thumb
Input:   { key: string, data: string }   // data は JPEG の base64
Output:  void

Command: read_thumb
Input:   { key: string }
Output:  string | null   // data:image/jpeg;base64,… 。縮小版が無ければ null
```

`collect_books` は `path` の下を再帰でたどり、本（アーカイブと PDF）だけを `read_directory` と同じ形で返す（自然順ソート済み）。隠しファイルと隠しフォルダの中は対象にしない。シンボリックリンクはファイルもフォルダもたどらない（判定は `entry.file_type()`。循環するリンクで止まらなくなるのを防ぐ。`search_directory` と `count_files` も、シンボリックリンクのフォルダはたどらない）。`path` が無いかフォルダでなければ `Err` を返し、途中の読めないサブフォルダは飛ばす。大きなフォルダでは時間がかかるので、コマンドは `spawn_blocking` で別スレッドに渡す。

縮小版は、アプリのデータ用のフォルダの `thumbs/<key>.jpg` に保存する。`key` は画面側で、本のパス・大きさ・更新日時を `\0` でつないだ文字列の SHA-256（小文字の 16 進数 64 文字）にする（`api/thumbs` の `thumbKey`）。本を差し替えると大きさか更新日時が変わるので、古い縮小版を使わずに作り直す。Rust は、その形の `key` だけを受け付ける（パスの抜け出しを防ぐ）。作り方は本棚の表紙と同じで、`firstPageDataUrl` で先頭のページを読み、`toCoverJpeg` で縮小する（`api/coverSource` の `createThumb`）。保存したときに 2000 枚を超えていれば、更新日時の古いものから消す（240px の JPEG は 1 枚 20〜40KB なので、最大でおよそ 80MB）。掃除に失敗しても保存は失敗にしない。

平台の中身は `useHiradai` が持つ。起動したとき・お気に入りが変わったとき・対象か条件を変えたときに、`existing_dirs` で対象があるかを確かめてから `collect_books` でたどり、開いた記録（`lastOpened:<パス>`）を読み直して条件に合う本を選ぶ。「入れ替える」はたどり直さず、集めた本と読み直した記録から選び直す。冊数はファイルの列の幅から平台の左右の余白を引いた幅で決める（幅が分かるまでは選ばない）。ファイルが動いた・消えた知らせ（`onFileChanged`）では、対象を集め直して、無くなった本だけを平台から外す（並びは選び直さない）。この集め直しは、途中の読み直し・選び直し・入れ替えを取り消さず、それらが済むのを待って始まる。縮小版は `useThumbnails` が、`IntersectionObserver` で画面に見えた本だけを列に入れ、同時に 2 冊まで作る。

## ウィンドウ管理

Tauri のマルチウィンドウ機能を使用する。

- メインウィンドウ: アプリ起動時に1つ生成（初期状態は非表示、設定読み込み後に表示）
- ビューワーウィンドウ: アーカイブ選択時に `WebviewWindow` で動的に生成
  - 開く前に `claim_viewer_label` コマンドで Rust 側（`viewer_registry`）に尋ねる。そのファイルを表示中のウィンドウがあれば、Rust がそれを前に出し、フロントは新しく作らない。無ければ、返ってきたラベルでウィンドウを作る
  - ラベルは開くファイルのパスのハッシュ（`viewer-{hash}`）。そのラベルのウィンドウが別のファイルへ移って残っているときは、`viewer-{hash}-2` のように番号を付ける
  - ビューワーは、表示するファイルが変わるたびに `viewer_showing` コマンドで知らせる（開いたとき、前後のファイルへ移ったとき、ファイルを移動したとき）。二重に開かない判定は、この「いま表示中のファイル」で行う
  - 最小サイズ: 600 x 400
- アップデートの確認: macOS ではアプリメニューの「アップデートを確認…」（「設定…」の次）から行い、ツールバーにはボタンを出さない（macOS 以外はツールバーのボタン）。結果はメインウィンドウのバナーに出すので、Rust はメニューが選ばれたら要求を `LaunchState` に置き、メインウィンドウを表示し（閉じていれば作り直し）、`update-check-requested` を送る。作り直したウィンドウはイベントを受け取れないので、フロントは開いたときにも `take_update_check_request` で要求を受け取る
- 設定ウィンドウ: ラベル `settings`（`settings.html` + `src/settings.tsx`）。macOS のアプリメニュー（既定のメニューの About の次に「設定…」⌘, を足したもの）から開く。Rust の `settings_window::open_or_focus` が、開いていれば最小化を戻して前に出し、無ければ作る（常に 1 つ）。メインウィンドウとビューワーのどちらからでも ⌘, で開ける。サイズは 560 x 600（中身がスクロールせずに収まる高さ）、最小 420 x 400
- ウィンドウタイトル:
  - メインウィンドウ: `{お気に入りフォルダ名} - mekuri`（未選択時は `mekuri`）
  - ビューワーウィンドウ: `{ファイル名} [{現在位置}/{総数}] - mekuri`

## データフロー

### お気に入りフォルダの管理

```
ユーザー操作: 「フォルダを追加」ボタンクリック
  → React: open() でフォルダ選択ダイアログを表示
  → React: api/favorites の addFavorite() で tauri-plugin-store に保存
  → React: FavoritesSidebar を更新し、追加したお気に入りを開く

ユーザー操作: お気に入りを右クリック → 削除
  → React: api/favorites の removeFavorite() で tauri-plugin-store から削除
  → React: FavoritesSidebar を更新。表示中のお気に入りを外した場合は、ツリーと一覧も閉じる

保存に失敗した場合は、ツールバーのバナーで知らせる（登録・削除は行われない）
```

### フォルダツリー表示

```
ユーザー操作: お気に入りフォルダを選択
  → React: invoke("read_directory", { path })
  → Rust: fs::read_dir → フィルタリング・ソート（ディレクトリ優先、自然順）
  → React: ツリーノード描画（has_subfolders でシェブロン表示制御）

ユーザー操作: フォルダ展開
  → React: invoke("read_directory", { path })（遅延読み込み）
  → React: 子ノード追加描画
```

### ファイルリスト表示

```
ユーザー操作: フォルダ選択
  → React: invoke("read_directory", { path })
  → React: アーカイブと PDF だけをフィルタして FileList に表示
```

### アーカイブ閲覧

```
ユーザー操作: アーカイブファイルをダブルクリック（または選んで Enter）
  → React (メイン): invoke("claim_viewer_label", { path })
  → Rust: そのファイルを表示中のウィンドウがあれば前に出して null、無ければ新しいラベルを返す
  → React (メイン): ラベルが返ったら、そのラベルでビューワーウィンドウを生成
  → React (ビューワー): invoke("analyze_archive_contents", { archive_path })
  → Rust: archive::analyze_contents → 内容判定

  [画像を含む場合]
  → React (ビューワー): 先頭見開きの画像を取得・表示

  [ネストアーカイブを含む場合]
  → React (ビューワー): ネストアーカイブ選択 UI を表示
  → ユーザー操作: アーカイブを選択
    （ネストアーカイブが 1 つだけなら、選択 UI を出さずにそれを選んだものとして進む）
  → React: invoke("extract_nested_archive", { parent_path, nested_name })
  → Rust: 一時ディレクトリに展開 → パス返却
  → React: invoke("list_archive_images", { archive_path: 展開パス })
  → React (ビューワー): 画像表示

ユーザー操作: ページ送り
  → React (ビューワー): invoke("get_archive_image", { archive_path, entry_name })
  → Rust: archive::get_image_base64 → data URL 返却
  → React (ビューワー): <img src={dataUrl}> で表示

ユーザー操作: 次のファイル／前のファイルのキー（既定は Alt+↓／Alt+↑）・マウスの戻る/進むボタンで兄弟ファイル移動
  → React: invoke("read_directory", { path: 親フォルダ })
  → React: 兄弟ファイルリストから次/前のファイルを特定
  → React: 新しいファイルで閲覧を再開
```

### PDF 閲覧

```
ユーザー操作: PDF ファイルをダブルクリック（または選んで Enter）
  → React (メイン): ビューワーウィンドウを生成
  → React (ビューワー): invoke("file_len", { path }) でファイルの大きさを取得
  → 32MiB 未満: invoke("read_file_range", { path, offset: 0, length: 大きさ }) で全体のバイト列を 1 回で取得
    （base64 にせず `ipc::Response` で渡す。別スレッドで読む）
  → 32MiB 以上: まず read_file_range でファイルの終わりの 1024 バイトを読み、PDF の終わりの目印（startxref）を探す
    → 目印がある: pdfjs-dist が表示に要る範囲を求めるたびに、read_file_range でその範囲だけを読む
      （64KiB の区画ごと。読んだ区画は pdfjs-dist が覚えていて、読み直さない。開いたときの大きさを expectedLen に渡す。
        相互参照表が壊れた PDF は、pdfjs-dist がファイルを端から調べ直して、ほぼ全体を読むことがある。
        startxref の示す場所が合わない、中身の全体がずれている、表の示す場所にページの定義が無い、など）
    → 目印が無い（途中で切れている、PDF でない、目印のあとに約 1KB 以上の余りがある）: 32MiB 未満と同じく、全体を 1 回で読む
  → React (ビューワー): pdfjs-dist で PDF をロード（CMap/標準フォント設定付き）
  → React (ビューワー): ページ数を取得し SpreadViewer に渡す（デフォルト LTR）

ユーザー操作: ページ送り
  → React (ビューワー): pdfjs-dist でページを Canvas にレンダリング → data URL 変換
    （範囲で読む PDF は、そのページに要る範囲をここで読む。読めなければ、ページに理由を出す。
      「再読み込み」で文書を開き直す）
  → React (ビューワー): <img src={dataUrl}> で表示
```

範囲で読むのは、大きな PDF を開いているあいだのメモリを減らすため。全体を読むと、ファイルの大きさの 2 倍ほどのメモリを、ビューワーを閉じるまで使う（329MiB の PDF を実機で測ると、範囲で読むほうが約 0.6GB 少ない。1 ページ目が出るまでの時間は 0.49 秒と 0.27 秒で、差は小さい）。本棚の表紙と平台の縮小版（`api/coverSource`）も、同じ `api/pdfFile` の `openPdfFile` で開く（先頭のページしか使わない）。

小さなファイルを 1 回で読むのは、範囲で読むと、pdfjs-dist が開くときに最後のページまでページの一覧をたどり、ページの定義がファイルの中に散らばった PDF ではページ数ぶんの読み出しになるため。終わりの目印が無いファイルを全体で読むのは、範囲で読むと、pdfjs-dist が目印を探してファイルの先頭まで少しずつさかのぼり、開けないと分かるまでの時間が大きさの 2 乗で伸びるため。

範囲で読む PDF は、開いているあいだ、同じ場所に同じ中身であることが要る（アーカイブと同じ）。読めなくなった・大きさが変わったときは、待っているページの描画が、その理由で失敗する。次にページを頼まれたとき（「再読み込み」、別のページへの移動）に、`usePdfLoader` が文書を開き直す。開き直せなければ、開き直せなかった理由で失敗する（まだ読めなければ前と同じ理由、PDF として開けないファイルに変わっていればその理由）。大きさが同じ別のファイルへの差し替えは見分けない。

範囲で読む文書の破棄（`utils/pdf` の `closePdf`）は、進んでいる描画が終わってから行う。pdfjs-dist（5.4）は、足りない範囲を待っている処理があるときに破棄すると、その処理が決着せず、worker が終わらないため。範囲を読めなくなったときは、待っている処理が終わらないので、破棄の応答を待たずに worker を止める（pdfjs-dist のメインスレッド側の後片付けが動かないので、その文書が読み込んだフォントは、ウィンドウを閉じるまで `document.fonts` に残る）。破棄を頼んでも、進んでいる描画と読み出しが終わるまでは worker が残る。全体から開いた文書は `doc.destroy()` で破棄でき、開けなかったときは `loadPdfFromBytes` が読み込みを破棄する。

### 設定の永続化

```
ウィンドウリサイズ/カラムリサイズ
  → React: onResized の大きさ（物理ピクセル）をウィンドウの倍率で割り、論理ピクセルにする
  → React: api/settings の saveMainWindowSize() / saveViewerWindowSize() / saveTreeColumnWidth()
    （ウィンドウサイズは 500ms デバウンス後、カラム幅はドラッグを終えたとき）
  → tauri-plugin-store: settings.json に保存

アプリ起動
  → React: api/settings の getMainWindowSize() / getTreeColumnWidth() で設定読み込み
  → React: ウィンドウサイズ（LogicalSize）・カラム幅を復元 → ウィンドウ表示

ビューワーを開く（メインから・Finder から）
  → getViewerWindowSize()（Rust 側は launch.rs が同じキーを読む）のサイズでウィンドウを作る

ファイル一覧の並び順の変更（メインウィンドウ）
  → React: settings.json の fileSort に保存 → file-sort-changed イベントを emit
  → React (ビューワー): fileSort を読み直し、前後のファイルの順と端判定を更新
```

ビューワーのキー・ホイールの設定の変更（設定ウィンドウ）
  → React: api/viewerInputSettings の saveKeyBindings() / saveWheelIntervalMs() で settings.json に保存
  → React: viewer-input-changed イベントを emit
  → React (ビューワー): useViewerInputSettings が設定を読み直し、開いているビューワーのキー判定とホイールの間隔に反映

settings.json のキー。項目ごとに別のキーにしてある（本棚の本は 1 冊ごと、位置も 1 冊ごとに別のキーなので、ページを送るたびの保存が、ほかの本や登録を消すことはない。本の一覧は `plugin:store|entries` で `favoriteBook:` から始まるキーを集める。最近開いたフォルダの一覧 `recentFolders` は、フロントからは書かず、Rust の `record_recent_folder` が 1 件ずつ読んで書き戻すので、別々のビューワーが同時に記録しても、どちらも残る）。1 つのオブジェクトにまとめて「読んで、1 項目だけ変えて、書き戻す」と、2 つの保存が重なったとき（同じウィンドウで続けて、または別のウィンドウから）に、先に書いたほうの項目が消えるため。読んだ値は形と型を確かめ、使えない値は既定値に置き換える（`utils/settingsValues`）。

| キー | 中身 | 既定 |
|------|------|------|
| `mainWindowSize` | メインウィンドウのサイズ `{ width, height }`（論理ピクセル） | 1000 x 700 |
| `treeColumnWidth` | ツリーのカラム幅 | 300 |
| `viewerWindowSize` | 次に開くビューワーのサイズ `{ width, height }`（論理ピクセル） | 1200 x 900 |
| `viewMode` | 表示モード | 見開き |
| `readingDirection` | 読み方向（アーカイブと PDF で共通） | 無し（ファイル種別による） |
| `fileSort` | ファイル一覧の並び順 | 名前の昇順 |
| `favorites` | お気に入りのパス | 空 |
| `recentFolders` | 最近開いたフォルダの一覧 `[{ folder, file, openedAt }]`（新しく開いた順に 10 件まで、1 フォルダ 1 件）。書くのは Rust の `record_recent_folder` だけ | 空 |
| `favoriteBook:<id>` | 本棚の本の登録 `{ path, addedAt, coverFailures? }`。`<id>` は登録ごとの UUID。`coverFailures` は表紙を作れなかった回数（無いか、0 以上の整数でなければ 0 として扱い、登録は残す）。3 回に届いた本は表紙を作り直さない。付け替えると消す（0 に戻す） | 無し |
| `bookProgress:<id>` | その本の位置 `{ position: { page, pageCount, entry } \| null, finished, readAt }`。`page` は 0 始まり、`entry` はネストの中のアーカイブ名（ふつうの本は null）。`position` が null なのは、ネストの中を読み終えて位置を忘れた状態 | 無し |
| `hiradaiTarget` | 平台の対象のパス（お気に入りか、指定したサブフォルダ）。候補に無ければ先頭のお気に入りを使う | 無し |
| `hiradaiFolders` | 平台の対象に指定したことのあるサブフォルダのパスの一覧。お気に入りを外したとき・フォルダをゴミ箱へ移したときに、その中の指定を消す | 空 |
| `hiradaiCondition` | 平台の条件 `{ kind: "unopened" }` か `{ kind: "stale", months: 1 \| 3 \| 6 \| 12 }` | `{ kind: "stale", months: 3 }` |
| `viewerKeyBindings` | ビューワーのキー割り当て。操作名（`nextPage`・`prevPage`・`pageLeft`・`pageRight`・`firstPage`・`lastPage`・`nextFile`・`prevFile`）ごとの `{ key, meta, alt, ctrl, shift }` の配列。無い操作は既定を使う（ほかの操作が保存していたキーとは重ねない） | Space・Shift+Space・←・→・Home・End・Alt+↓・Alt+↑ |
| `wheelIntervalMs` | ホイールでページを送る間隔（ミリ秒） | 200 |

`viewerKeyBindings` の `key` は、キー入力の `KeyboardEvent.key` の値で、1 文字のキーは小文字にそろえる（キーボードの配列が変わっても、入力した文字に対応する。`code` は使わない）。修飾キーは `meta`・`alt`・`ctrl`・`shift` の真偽値で持ち、判定では完全に一致したときだけ反応する。読むときは操作ごとに検証し、次を捨てる。知らない操作名、形の合わないキー（`key` が空・32 文字を超える・文字列でない、修飾キーが真偽値でない）、予約済みのキー（macOS の既定メニューと「設定…」のキー ⌘W・⌘Q・⌘,・⌘H・⌥⌘H・⌘M・⌘Z・⇧⌘Z・⌘X・⌘C・⌘V・⌘A・⌃⌘F、ゴミ箱へ移すキー＝修飾キーの有無を問わない Delete と、⌘ を含む Backspace、修飾キーの有無を問わない Esc・Tab、修飾キーやロックキーだけ（Shift・Control・Alt・Meta・AltGraph・CapsLock・Fn・FnLock・NumLock・ScrollLock・Symbol・SymbolLock・Hyper・Super）、デッドキー・IME 変換中などの実際のキーを表さない値）、先の操作（上の表の並び順）と重なるキー。操作の値が配列でなければ、その操作は既定の割り当てにする（`[]` はキーなしのまま使う）。保存されていた要素がすべて捨てられた操作も既定に戻す（既定のキーが先の操作と重なれば、それも捨てる）。`wheelIntervalMs` は有限の数で 0〜1000 のときだけ四捨五入して使い、それ以外は 200 にする。設定ウィンドウは、読んだときに値を捨てたり既定に戻したりした項目（値が無いものは除く）を先頭の 1 行で知らせる（`readKeyBindingsSetting`・`readWheelIntervalSetting`。ビューワーは `getKeyBindings`・`getWheelIntervalMs` で値だけを使い、知らせない）。どちらも `settings.json` へ変更を保存したあと、アプリ内イベント `viewer-input-changed` を emit し、開いているビューワーが読み直す。

ビューワーの「ゴミ箱へ移す」（Delete と macOS の ⌘+Backspace）は設定できる操作に入れず、ファイル一覧と同じキーのまま固定する。上の予約済みのキーにゴミ箱へ移すキーを入れているのは、そのため（押されたときの判定 `isTrashShortcut` を、予約の判定でもそのまま使う）。

前の版は `windowSettings` と `viewerSettings` に項目をまとめ、ウィンドウのサイズを物理ピクセルで保存していた。単位が分からないので、そのサイズは引き継がない（次にリサイズするまでは既定のサイズで開く）。カラム幅・表示モード・読み方向は、新しいキーに値が無ければ、古いキーから読む。


## エラーハンドリング方針

### バックエンド（Rust）

- すべての IPC コマンドは `Result<T, String>` を返す（Tauri の制約）
- エラーメッセージは英語で、原因が分かる程度に詳細に記述する

### フロントエンド（React）

各コンポーネントでエラー状態を管理し、ユーザーに視覚的にフィードバックする。

| コンポーネント | エラー発生箇所 | 表示方法 |
|---------------|---------------|---------|
| `FolderTree` | ルートディレクトリ読み込み失敗 | ツリー領域にエラーメッセージを表示。「再読み込み」で読み直す |
| `FolderTree` | サブフォルダ展開失敗 | 開いた表示にせず、次に開こうとしたときに読み直す（画面には出さない） |
| `FileList` | フォルダの読み込み失敗 | 一覧の領域に理由を表示。「再読み込み」で読み直す |
| `App` | お気に入りの保存の失敗 | ツールバーのバナーに表示 |
| `App` / `FileList` | 検索の失敗 | 検索結果の領域に「検索できませんでした」と理由を表示（一致なしとは別の表示） |
| `ViewerApp` | アーカイブ内容分析の失敗 | エラー画面を表示（エラー詳細付き） |
| `ViewerApp` | アーカイブ内に画像なし | 「このアーカイブには画像がありません」と、前後のファイル・閉じるのボタンを表示（ネストの選択の一覧から展開した中身なら、その一覧へ戻れる） |
| `ViewerApp` | ネストアーカイブ展開失敗 | エラー画面を表示（選択の一覧から選んだものなら、その一覧へ戻れる。ネストが 1 つだけで一覧を出していないときは戻れない） |
| `SpreadViewer` | 個別の画像読み込み失敗 | ページ上部にエラーメッセージを表示（ナビゲーションは維持） |

## フロントエンドフック設計

| フック / モジュール | 責務 |
|-------------------|------|
| `api/directory`（フックではない） | `read_directory` の呼び出し、フォルダ/ファイルのフィルタリング、兄弟ファイル取得、検索、移動、ゴミ箱 |
| `api/favorites`（フックではない） | お気に入りフォルダの読み書き（`tauri-plugin-store` 経由で永続化） |
| `useFolderSearch` | お気に入り配下の検索（デバウンス、古い応答の破棄、失敗の保持） |
| `useMainWindowSetup` | メインウィンドウの設定復元・表示・リサイズ保存 |
| `useColumnResize` | ツリー列の幅のドラッグ変更と保存。表示時にウィンドウ幅で制限する |
| `useRecentFolders` | 最近開いたフォルダの読み込みと、表示用の絞り込み |
| `api/favoriteBooks`（フックではない） | 本棚の本の登録・解除・付け替え・位置の保存と、変更を知らせる `favorite-books-changed` イベントの送受信。解除は外す前の保存値を返し、`restoreFavoriteBooks` で同じ id・登録・位置のまま戻せる（表紙は解除したときに消し、戻した本は本棚を読み込むときに作り直す）。登録を変える操作は、ウィンドウの中で 1 つずつ順に行う。同じパスの登録が重なったときは、いちばん古い登録だけを返す |
| `api/windowFocus`（フックではない） | ウィンドウが前面に来た（フォーカスを得た）ことの購読 |
| `useFavoriteBooks` | 本棚の読み込み（登録・位置・存在の確認・表紙）。`favorite-books-changed`・ファイルの移動と削除・メインウィンドウが前面に来たとき（ビューワーでの読み進みは知らせが来ないため）に読み直す。読んだ表紙は id ごとに覚え、読み直しでは読み込まない（表紙が無かった本・パスが変わった本・外した本は読み直す）。表紙の画像が無く、ファイルが見つかった本は `regenerateMissingCovers` に渡して作り直させる（読み込みに失敗しただけの本は渡さない）。登録・解除・場所の選び直しは `App.tsx` が行う |
| `useBookProgress` | ビューワーで開いている本が本棚の本かどうかと、位置の読み込み・保存・読了の判定（本棚の本はその本に、ほかは `api/readingPositions` に）。開くファイルが変わるたびに、開いた日時を `api/lastOpened` に記録する |
| `useContextMenu` | コンテキストメニューの開閉（外側のクリック・別の場所の右クリック・Esc・フォーカス喪失で閉じる）。メニューキー・Shift+F10 で項目の位置に開く `openContextMenuFromKey` と、Esc で戻すフォーカスの先（開いた項目）も持つ。表示は `components/ContextMenu`（`role="menu"`、矢印キーで項目を動く） |
| `useArchiveLoader` | アーカイブの読み込み・内容分析・ネストアーカイブ展開 |
| `usePdfLoader` | PDF ファイルの読み込み・ページレンダリング（pdfjs-dist 経由）。範囲を読めなくなった文書は、次にページを頼まれたときに開き直す |
| `api/pdfFile`（フックではない） | PDF を開く。32MiB 未満と、終わりの目印（startxref）が無いファイルは全体を 1 回で読み、それ以外の 32MiB 以上は表示に要る範囲だけを読む |
| `useSiblingNavigation` | 兄弟ファイル間のナビゲーション（次のファイル／前のファイルのキー（既定は Alt+矢印）とマウスの戻る/進むボタンの登録、ボタン・メニュー向けの移動関数と端判定の提供）。順序は、保存されているファイル一覧の並び順に合わせ、`file-sort-changed` イベントで追従する |
| `useFileSort` | ファイル一覧の並び順の復元と保存。変更時に `file-sort-changed` イベントを emit する（メインウィンドウのみ） |
| `api/viewerInputSettings`（フックではない） | キー割り当てとホイールの間隔の読み書き（`tauri-plugin-store`）と、変更を知らせる `viewer-input-changed` イベントの送受信 |
| `useViewerInputSettings` | ビューワーのキー割り当てとホイールの間隔。読み込むまでは既定で、`viewer-input-changed` で読み直す |
| `api/readingPositions`（フックではない） | 本棚に入れていない本の最後の位置（`readingPosition:<パス>`）の読み書き。初めて覚える本を保存したときに、最近読んだ 100 冊を超えた分を古い順に忘れる。動かしたとき・ゴミ箱へ移したとき・本棚に入れたときの付け替えと削除は、`api/favoriteBooks` の付け替え・削除・登録の中で行う |
| `api/lastOpened`（フックではない） | 本ごとの最後に開いた日時（`lastOpened:<パス>`、ミリ秒）の読み書き。件数の上限なし。動かしたとき・ゴミ箱へ移したときの付け替えと削除は、`api/favoriteBooks` の付け替え・削除の中で行う |
| `api/seedLastOpened`（フックではない） | 記録を始める前に読んだ本の開いた日時を、本棚の本と本棚の外の位置の `readAt` から 1 回だけ補う（印は `lastOpenedSeeded`）。メインウィンドウの起動時に呼ぶ |
| `api/hiradai`（フックではない） | 平台の対象・指定したサブフォルダ・条件の読み書き（`hiradaiTarget`・`hiradaiFolders`・`hiradaiCondition`）と、お気に入りを外したとき・フォルダをゴミ箱へ移したときの指定の削除 |
| `api/thumbs`（フックではない） | 縮小版の鍵の計算（`thumbKey`）と、`save_thumb`・`read_thumb` の呼び出し |
| `useHiradai` | 平台の中身（対象の候補・対象・条件・条件に合う本・平台に出す本・状態）。集める・選び直す・入れ替える・ファイルの変化で集め直す |
| `useThumbnails` | 平台の本の縮小版。画面に見えた本だけを、同時に 2 冊まで作る |
| `useGridSelection` | 表紙の格子（本棚・平台）の選び方とキー操作。クリック・⌘ / Ctrl・Shift で選び、Enter で開き、矢印・Home・End で動き、⌘A ですべて選び、Esc で選択を外す |
| `useUndo` | 直前の操作（ファイルを移した・本棚から出した）を少しのあいだ元に戻す知らせの状態。新しい操作で前の操作は確定する。元に戻すのに失敗したら理由を持つ。戻し方は呼ぶ側が渡す（`api/moveBack` の `moveFilesBack`、`api/favoriteBooks` の `restoreFavoriteBooks`） |
| `useUpdater` | アプリ内アップデートの状態管理・自動確認・ダウンロード/インストール・再起動（メインウィンドウのみ）。アプリメニューの「アップデートを確認…」の要求を、開いたときと `update-check-requested` イベントのときに `take_update_check_request` で受け取り、手動の確認として行う。メインウィンドウがフォーカスを得たときは、前の確認（自動・手動）から 1 時間たっていて、バナーを出していなければ（idle）、自動の確認をする（最初の確認は起動 3 秒後のタイマーに任せる） |

## ユーティリティ

| モジュール | 責務 |
|-----------|------|
| `spreadLayout` | ページの組み方の計算。見開きは表紙を単ページにして以降を 2 ページずつ（残りが半端なら末尾は単ページ）、3 ページ・ウィンドウ追従は表紙なしで枚数ずつ。横長のページは単独にして、その後ろから組み直す。RTL/LTR の並びは描画時に反映する |
| `windowLabel` | パスからのファイル名抽出、ウィンドウタイトルの組み立て |
| `paths` | パスの文字列の扱い（親・名前・中にあるかの判定・連結）。区切りは、`/` で始まるパスでは `/` だけ（`\` は名前に使える文字）、それ以外（`C:\…`、`\\server\…`）では `/` と `\` |
| `folderTree` | ツリーのノードの更新（子のマージ、開閉、削除）と、ルートから対象までの階層の計算 |
| `fileSort` | ファイル一覧の並べ替えと、並び順の保存値の検証 |
| `naturalOrder` | 自然順の比較（Rust の `natural_order::compare` と同じ結果） |
| `recentFolders` | 最近開いたフォルダの記録と、表示用の解決 |
| `favoriteBooks` | 本棚の本と位置の保存値の検証、再開するページ・保存する位置・読了の判定、本棚の状態と並び順、書名 |
| `favorites` | フォルダの中にあるお気に入りの抽出 |
| `hiradai` | 平台の条件に合う本の絞り込み、無作為な選択、窓の幅からの冊数、帯の文言、全部見るときの並び、対象の候補、条件の保存値の検証 |
| `settingsValues` | settings.json から読んだ値の検証（サイズ・幅・読み方向・お気に入り・ホイールの間隔） |
| `columnLayout` | ツリー列の幅の制限 |
| `listKeyboard` | 一覧・ツリーのキー操作での移動先の計算 |
| `keyBindings` | ビューワーのキー割り当て（操作・既定・キー入力から操作の判定・予約キーと重複の判定・保存値の検証・表示用の文字列）。Tauri 非依存 |
| `pdf` | PDF ファイルの読み込み（全体のバイト列から、または範囲を読む関数から）、ページレンダリング、破棄（pdfjs-dist 使用、CMap/標準フォント対応） |
| `pdfTail` | ファイルの終わりの部分に、PDF の終わりの目印（startxref）があるかの判定 |
| `fileType` | ファイルパスの拡張子からファイル種別（archive/pdf/unknown）を判定 |
| `undoMessages` | 元に戻せる操作の知らせの文（1 件なら名前、2 件以上なら件数） |
| `updateState` | アップデート UI の状態遷移（副作用なし。`useUpdater` から利用） |
| `updateProgress` | ダウンロード進捗イベントの累積・パーセント計算（Tauri 非依存） |

## Finder からのドラッグ＆ドロップ（macOS）

メインウィンドウとビューワーは、アプリ内のドラッグ移動（HTML5 D&D）を動かすために
Tauri のネイティブ drag-drop を無効にしている（`dragDropEnabled: false`）。
有効にすると wry が macOS のドラッグを横取りし、WebView の drop イベントが発火しないため。

この状態でも Finder からのドラッグで drop イベントは発火するが、WebKit の `File` からは
絶対パスが取れない。そこで drop の処理中に `read_dragged_paths` コマンドを呼び、
Rust（`src-tauri/src/drag_pasteboard.rs`）がドラッグ用ペーストボード（`NSPasteboardNameDrag`）の
ファイル URL を読んでパスを返す。Finder はファイル参照 URL（`file:///.file/id=...`）を
載せるので、`filePathURL` で通常のパスに直す。

フロントの `readDroppedPaths`（`src/api/fileDrop.ts`）は、アプリ内のドラッグなら
`FILE_DRAG_MIME` のパスを、外からのドラッグならペーストボードのパスを返す。
ペーストボードに前のドラッグが残っている場合に備え、落とされた `File` の名前
（NFC に正規化）と一致したときだけパスを使う（`matchDroppedPaths`）。移動そのものは
アプリ内のドラッグと同じ `move_file` を使う。

## Finder からのファイルオープン（macOS）

`bundle.fileAssociations`（zip/cbz/rar/cbr/pdf, role=Viewer）により、バンドルされた
.app の Info.plist に `CFBundleDocumentTypes` が生成され、Finder の
「このアプリケーションで開く」に mekuri が表示される（`pnpm tauri dev` では無効）。

フロー:

1. Finder で開くと macOS が Apple Event を配送し、Tauri の
   `RunEvent::Opened { urls }` が発火する（新規起動・起動中とも同じ）
2. `src-tauri/src/launch.rs` の `handle_run_event` が `LaunchState.opened_via_file`
   を立て、対応拡張子のみ `viewer.html?archive=<path>` のビューワーウィンドウを
   Rust から直接生成する。メインウィンドウ経由と同じ `viewer_registry` で、
   そのファイルを表示中のウィンドウがあるかを判定し、ラベルを割り当てる
   （二重オープン防止を共有する）
3. メインウィンドウのフロント（`src/App.tsx`）は起動時に `was_opened_via_file`
   コマンドを参照し、true なら `show()` を抑制する（ビューワーのみ起動）
4. 全ウィンドウを閉じた後の Dock クリックは `RunEvent::Reopen` で受け、
   メインウィンドウを表示（破棄済みなら設定から再生成）する

注意: ウィンドウのラベルを割り当てるのは Rust 側（`viewer_registry` と `window_label.rs`）だけ。
フロント側ではラベルを計算しない。
