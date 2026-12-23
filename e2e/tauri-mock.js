// Tauri の IPC を差し替える e2e 用のモック。Playwright の addInitScript でページに注入する。
// Rust 側の代わりに、この中の仮のファイルツリーと store を読み書きする。
// read_directory / search_directory / collect_books / move_file / trash_* / count_files の条件は
// src-tauri/src/filesystem/mod.rs に合わせてある（隠しファイルを除く、フォルダ・アーカイブ・PDF だけを返す、
// フォルダを先にして自然順に並べる）。save_thumb / read_thumb は、本棚の表紙（save_cover / read_cover）と同じく
// ページの中の Map に持つ（read_thumb は、保存していないキーなら null）。
//
// ページから読めるもの:
//   window.__MOCK_CALLS__    すべての invoke 呼び出し（{ cmd, args }）
//   window.__MOCK_FS__       現在のファイルツリー（フォルダ → 子の名前。末尾 "/" がフォルダ）
//   window.__MOCK_STORE__    settings.json の中身（favorites, recentFolders, fileSort, viewMode など。src/api/settings.ts のキー）
//   window.__MOCK_DRAGGED__  read_dragged_paths が返すパス（Finder からのドロップの再現用）
//   window.__MOCK_EMIT__     アプリ内イベントを届ける（別ウィンドウからの通知の再現用）
//   window.__MOCK_MENU__     最後に出たネイティブのコンテキストメニューの項目（text, enabled, checked, separator）
//   window.__MOCK_MENU_CLICK__("文言")  その項目を選んだことにする
//   window.__MOCK_CLOSED__   ウィンドウを閉じる呼び出しがあったか
//   window.__MOCK_WINDOWS__  開いているウィンドウのラベル（"main" と、作られたビューワー）
//   window.__MOCK_VIEWERS__  ビューワーのラベル → 表示中のファイル（viewer_registry.rs の代わり）
//   window.__MOCK_FOCUSED__  新しく作らずに前に出したビューワーのラベル
// 先に window.__MOCK_OPTS__ = { tree, favorites, recentFolders, viewerSettings, viewerInput, archives, dragged,
//   fileSort: { key, direction }, fileMeta: { "<パス>": { modified_ms, size } },
//   dialog: フォルダ選択ダイアログが返すパス（無ければ、キャンセルしたことになる）,
//   nested: { "<パス>": ["内側1.zip", …] }, broken: { "<パス>": "エラーの文" },
//   images: { "<アーカイブのパス>": [ページ順の data URL, …] }（スクリーンショットの見本の絵）,
//   fail: { cmd: "message" }, delay: { cmd: ミリ秒 }, monitor: null }
// fail と delay は呼び出しのたびに読むので、先に置いた window.__MOCK_OPTS__ の中身をあとから変えても効く
// を置くと初期値を変えられる。
(() => {
  const opts = window.__MOCK_OPTS__ || {};
  const now = Date.now();
  // フォルダ → 子の名前。末尾 "/" がフォルダ
  const tree = opts.tree || {
    "/m/manga": ["作者A/", "作者B/", "空フォルダ/"],
    "/m/manga/作者A": [
      "完結/",
      "連載中/",
      "a1.zip",
      "a2.zip",
      "a3.zip",
      "a4.cbz",
      "a5.pdf",
      "メモ.txt",
      ".DS_Store",
    ],
    "/m/manga/作者A/完結": ["シリーズX/", "k1.zip"],
    "/m/manga/作者A/完結/シリーズX": ["x1.zip", "x2.zip", "x3.zip"],
    "/m/manga/作者A/連載中": ["a1.zip", "r2.zip"],
    "/m/manga/作者B": ["b1.zip", "b2.zip"],
    "/m/manga/空フォルダ": [],
    "/m/mag": ["月刊Y/", "m1.pdf"],
    "/m/mag/月刊Y": ["y1.pdf", "y2.pdf"],
  };
  const store = {
    favorites: opts.favorites || ["/m/manga", "/m/mag"],
    recentFolders: opts.recentFolders || [],
    // opts.viewerSettings = { width, height, viewMode, readingDirection } は、項目ごとのキーに分けて置く
    ...(opts.viewerSettings?.width && opts.viewerSettings?.height
      ? {
          viewerWindowSize: {
            width: opts.viewerSettings.width,
            height: opts.viewerSettings.height,
          },
        }
      : {}),
    ...(opts.viewerSettings?.viewMode ? { viewMode: opts.viewerSettings.viewMode } : {}),
    ...(opts.viewerSettings?.readingDirection
      ? { readingDirection: opts.viewerSettings.readingDirection }
      : {}),
    ...(opts.fileSort ? { fileSort: opts.fileSort } : {}),
    // opts.viewerInput = { keyBindings, wheelIntervalMs } は、それぞれのキーにそのまま置く
    ...(opts.viewerInput?.keyBindings !== undefined
      ? { viewerKeyBindings: opts.viewerInput.keyBindings }
      : {}),
    ...(opts.viewerInput?.wheelIntervalMs !== undefined
      ? { wheelIntervalMs: opts.viewerInput.wheelIntervalMs }
      : {}),
    // 平台の候補は既定で空にする（平台を調べないテストで本を集めず、縮小版も作らない）。平台のテストは rawStore で置く
    hiradaiFolders: [],
    hiradaiTargetsMigrated: true,
    // 任意のキーをそのまま置く（壊れた値・型の違いの再現用）
    ...(opts.rawStore || {}),
  };
  // archive/mod.rs の ARCHIVE_EXTENSIONS と PDF_EXTENSIONS
  const ARCHIVE = /\.(zip|cbz|rar|cbr)$/i;
  const PDF = /\.pdf$/i;
  const hidden = (name) => name.startsWith(".");
  // natural_order.rs（と src/utils/naturalOrder.ts）と同じ規則の比較。数字は数値として比べ、
  // 大文字と小文字は区別しない。そこまでで差が付かなければ、ゼロ埋めの少ないほう、次に文字コード順
  const codePoints = (a, b) => {
    const x = Array.from(a, (c) => c.codePointAt(0));
    const y = Array.from(b, (c) => c.codePointAt(0));
    for (let k = 0; k < x.length && k < y.length; k++) {
      if (x[k] !== y[k]) return Math.sign(x[k] - y[k]);
    }
    return Math.sign(x.length - y.length);
  };
  const naturalCompare = (a, b) => {
    const left = a.match(/[0-9]+|[^0-9]/gu) || [];
    const right = b.match(/[0-9]+|[^0-9]/gu) || [];
    let spelling = 0;
    for (let i = 0; i < left.length || i < right.length; i++) {
      if (i >= left.length) return -1;
      if (i >= right.length) return 1;
      const x = left[i];
      const y = right[i];
      if (/[0-9]/.test(x) && /[0-9]/.test(y)) {
        const p = x.replace(/^0+/, "");
        const q = y.replace(/^0+/, "");
        const byValue = Math.sign(p.length - q.length) || codePoints(p, q);
        if (byValue !== 0) return byValue;
        spelling ||= Math.sign(x.length - y.length);
      } else {
        const ignoringCase = codePoints(x.toLowerCase(), y.toLowerCase());
        if (ignoringCase !== 0) return ignoringCase;
        spelling ||= codePoints(x, y);
      }
    }
    return spelling;
  };
  // フォルダを先頭に、それぞれ自然順で並べる（filesystem/mod.rs の sort_entries）
  const sortEntries = (list) =>
    list.sort((a, b) =>
      a.is_dir !== b.is_dir ? (a.is_dir ? -1 : 1) : naturalCompare(a.name, b.name),
    );
  const covers = new Map();
  // PDF の中身（パス → 元の文字列とバイト列）。範囲を読むたびに戻さないよう、覚えておく。
  // opts.pdfs = { "<パス>": base64 }。opts.pdfsGz = { "<パス>": gzip した PDF の base64 }（何十 MB もの
  // PDF を、小さな文字列で渡す）。あとから差し替えると（開いているあいだにファイルが変わった）、
  // 次の読み出しから効く
  const decodedPdfs = new Map();
  const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  const gunzip = async (bytes) =>
    new Uint8Array(
      await new Response(
        new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")),
      ).arrayBuffer(),
    );
  const pdfBytes = (path) => {
    if (opts.broken?.[path]) throw opts.broken[path];
    const gz = opts.pdfsGz?.[path];
    const source = gz ?? opts.pdfs?.[path];
    if (source === undefined) throw "Failed to read file: No such file or directory (os error 2)";
    if (decodedPdfs.get(path)?.source !== source) {
      const bytes = gz === undefined ? fromBase64(source) : gunzip(fromBase64(source));
      decodedPdfs.set(path, { source, bytes });
    }
    return decodedPdfs.get(path).bytes;
  };
  const thumbs = new Map();
  const isDir = (p) => p in tree;
  const parent = (p) => p.slice(0, p.lastIndexOf("/"));
  const base = (p) => p.slice(p.lastIndexOf("/") + 1);
  const isFile = (p) => (tree[parent(p)] || []).includes(base(p));
  const entry = (dir, name) => {
    const d = name.endsWith("/");
    const n = d ? name.slice(0, -1) : name;
    const path = `${dir}/${n}`;
    return {
      name: n,
      path,
      is_dir: d,
      is_archive: !d && ARCHIVE.test(n),
      is_pdf: !d && !ARCHIVE.test(n) && PDF.test(n),
      has_subfolders: d && (tree[path] || []).some((c) => c.endsWith("/") && !hidden(c)),
      modified_ms: now,
      size: 1000,
      ...opts.fileMeta?.[path],
    };
  };
  // 一覧に出るファイル（アーカイブと PDF、隠しファイルを除く）だけを数える（filesystem/mod.rs の count_files）
  const countFiles = (dir) =>
    (tree[dir] || []).reduce(
      (n, c) =>
        c.startsWith(".")
          ? n
          : n +
            (c.endsWith("/")
              ? countFiles(`${dir}/${c.slice(0, -1)}`)
              : ARCHIVE.test(c) || PDF.test(c)
                ? 1
                : 0),
      0,
    );
  const removeDir = (dir) => {
    for (const c of tree[dir] || []) if (c.endsWith("/")) removeDir(`${dir}/${c.slice(0, -1)}`);
    delete tree[dir];
  };
  // opts.archives = { "<アーカイブのパス>": [[名前, 幅, 高さ], ...] }。無いパスは縦長 10 ページ
  const archivePages = (path) => {
    const custom = opts.archives?.[path];
    if (custom) return custom;
    return Array.from({ length: 10 }, (_, i) => [
      `${String(i + 1).padStart(3, "0")}.jpg`,
      700,
      1000,
    ]);
  };
  const menuItems = new Map();
  const callbacks = new Map();
  const listeners = new Map(); // event -> [handler の id]
  const listenerIds = new Map(); // listen が返した id -> handler の id
  let nextId = 1;
  const calls = [];
  window.__MOCK_CALLS__ = calls;
  window.__MOCK_FS__ = tree;
  window.__MOCK_STORE__ = store;
  const windows = ["main"];
  window.__MOCK_WINDOWS__ = windows;
  const viewers = {};
  window.__MOCK_VIEWERS__ = viewers;
  // 渡したが、ウィンドウができたのをまだ確かめていないラベル
  const pendingViewers = new Set();
  const focused = [];
  window.__MOCK_FOCUSED__ = focused;
  // window_label.rs の viewer_label と同じ計算
  const viewerLabel = (path) => {
    let hash = 0;
    for (let i = 0; i < path.length; i++) hash = ((hash << 5) - hash + path.charCodeAt(i)) | 0;
    return `viewer-${Math.abs(hash).toString(36)}`;
  };
  window.__MOCK_DRAGGED__ = opts.dragged || []; // read_dragged_paths が返すパス（Finder ドロップの再現用）
  const dispatch = (event, payload) => {
    for (const h of listeners.get(event) || []) callbacks.get(h)?.({ event, id: 0, payload });
  };
  window.__MOCK_EMIT__ = dispatch;
  const label = window.__MOCK_LABEL__ || "main";
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label }, currentWebview: { windowLabel: label, label } },
    transformCallback(cb, once) {
      const id = nextId++;
      callbacks.set(id, (p) => {
        if (once) callbacks.delete(id);
        return cb?.(p);
      });
      return id;
    },
    unregisterCallback(id) {
      callbacks.delete(id);
    },
    convertFileSrc: (p) => p,
    async invoke(cmd, args = {}) {
      calls.push({ cmd, args: JSON.parse(JSON.stringify(args ?? {})) });
      // 実際の IPC と同じく、値を読んでから応答が遅れる（store|get だけ）
      if (cmd === "plugin:store|get" && opts.latency?.[cmd]) {
        const snapshot = [
          args.key in store ? JSON.parse(JSON.stringify(store[args.key])) : undefined,
          args.key in store,
        ];
        await new Promise((resolve) => setTimeout(resolve, opts.latency[cmd]));
        return snapshot;
      }
      if (opts.delay?.[cmd]) await new Promise((resolve) => setTimeout(resolve, opts.delay[cmd]));
      if (opts.fail && cmd in opts.fail) throw opts.fail[cmd];
      switch (cmd) {
        case "plugin:store|load":
          return 1;
        case "plugin:store|get":
          // 実際の IPC と同じく、写しを返す（受け取った側が書き換えても、保存するまで store は変わらない）
          return [
            args.key in store ? JSON.parse(JSON.stringify(store[args.key])) : undefined,
            args.key in store,
          ];
        case "plugin:store|set":
          store[args.key] = args.value;
          return null;
        case "plugin:store|delete": {
          const existed = args.key in store;
          delete store[args.key];
          return existed;
        }
        case "plugin:store|keys":
          return Object.keys(store);
        case "plugin:store|entries":
          return Object.entries(store).map(([key, value]) => [
            key,
            JSON.parse(JSON.stringify(value)),
          ]);
        case "plugin:event|listen": {
          const arr = listeners.get(args.event) || [];
          arr.push(args.handler);
          listeners.set(args.event, arr);
          const eventId = nextId++;
          listenerIds.set(eventId, args.handler);
          return eventId;
        }
        case "plugin:event|emit":
          dispatch(args.event, args.payload);
          return null;
        case "plugin:event|unlisten": {
          const handler = listenerIds.get(args.eventId);
          const arr = listeners.get(args.event) || [];
          listeners.set(
            args.event,
            arr.filter((h) => h !== handler),
          );
          return null;
        }
        case "read_directory": {
          if (!isDir(args.path)) throw `Failed to read directory: ${args.path}`;
          return sortEntries(
            tree[args.path]
              .filter((c) => !hidden(c))
              .map((c) => entry(args.path, c))
              .filter((e) => e.is_dir || e.is_archive || e.is_pdf),
          );
        }
        case "existing_files":
          return args.paths.filter(isFile);
        case "save_cover":
          covers.set(args.id, `data:image/jpeg;base64,${args.data}`);
          return null;
        case "read_cover":
          return covers.get(args.id) ?? null;
        case "delete_cover":
          covers.delete(args.id);
          return null;
        case "save_thumb":
          thumbs.set(args.key, `data:image/jpeg;base64,${args.data}`);
          return null;
        case "read_thumb":
          return thumbs.get(args.key) ?? null;
        case "existing_dirs":
          return args.paths.filter(isDir);
        case "count_files":
          return countFiles(args.path);
        case "read_dragged_paths":
          return window.__MOCK_DRAGGED__;
        case "move_file": {
          // filesystem/mod.rs:168-
          const { src, destDir } = args;
          if (!isFile(src) && !isDir(src)) throw `File does not exist: ${src}`;
          if (!isFile(src)) throw `Path is not a file: ${src}`;
          if (!isDir(destDir)) throw `Destination is not a directory: ${destDir}`;
          if (parent(src) === destDir) throw "Source and destination are the same folder";
          const dest = `${destDir}/${base(src)}`;
          if (tree[destDir].includes(base(src)))
            throw `A file with the same name already exists: ${dest}`;
          tree[parent(src)] = tree[parent(src)].filter((c) => c !== base(src));
          tree[destDir].push(base(src));
          return dest;
        }
        case "trash_file": {
          if (!isFile(args.path)) throw `File does not exist: ${args.path}`;
          tree[parent(args.path)] = tree[parent(args.path)].filter((c) => c !== base(args.path));
          return null;
        }
        case "trash_files": {
          // 全パスを事前検証し、無効なものがあれば何も消さない
          const bad = args.paths.filter((p) => !isFile(p));
          if (bad.length) throw bad.map((p) => `File does not exist: ${p}`).join("\n");
          for (const p of args.paths)
            tree[parent(p)] = tree[parent(p)].filter((c) => c !== base(p));
          return null;
        }
        case "trash_folder": {
          if (!isDir(args.path)) throw `Folder does not exist: ${args.path}`;
          tree[parent(args.path)] = (tree[parent(args.path)] || []).filter(
            (c) => c !== `${base(args.path)}/`,
          );
          removeDir(args.path);
          return null;
        }
        // ---- ビューワー: アーカイブの中身 ----
        // 画像は、ページ番号を描いた SVG（naturalWidth / naturalHeight が指定どおりになる）
        case "analyze_archive_contents": {
          if (opts.broken?.[args.archivePath]) throw opts.broken[args.archivePath];
          const nested = opts.nested?.[args.archivePath];
          if (nested) return { type: "NestedArchives", names: nested };
          const pages = archivePages(args.archivePath);
          return pages.length === 0
            ? { type: "Empty" }
            : { type: "Images", names: pages.map((p) => p[0]) };
        }
        // ネストしたアーカイブは、親のパス + "!/" + 名前 を展開先のパスとして返す
        case "extract_nested_archive": {
          const extracted = `${args.parentPath}!/${args.nestedName}`;
          if (opts.broken?.[extracted]) throw opts.broken[extracted];
          return extracted;
        }
        case "list_archive_images":
          return archivePages(args.archivePath).map((p) => p[0]);
        case "get_archive_image": {
          const pages = archivePages(args.archivePath);
          const index = pages.findIndex((p) => p[0] === args.entryName);
          if (index < 0) throw `Entry not found: ${args.entryName}`;
          // opts.images = { "<アーカイブのパス>": [ページ順の data URL, …] }。無いページは番号の SVG
          const custom = opts.images?.[args.archivePath]?.[index];
          if (custom) return custom;
          const [, w, h] = pages[index];
          const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="${w > h ? "#fde68a" : "#e0f2fe"}" stroke="#111" stroke-width="8"/><text x="50%" y="50%" font-size="${Math.min(w, h) / 3}" text-anchor="middle" dominant-baseline="middle" font-family="sans-serif">${index + 1}</text></svg>`;
          return `data:image/svg+xml;base64,${btoa(svg)}`;
        }
        case "search_directory": {
          // 名前に query を含むフォルダ・アーカイブ・PDF を再帰で集める（filesystem/mod.rs の search_directory）。
          // 濁点などの合成の違い（NFC と NFD）は区別しない
          if (!isDir(args.path)) throw `Failed to search directory: ${args.path}`;
          const fold = (s) => s.normalize("NFC").toLowerCase();
          const q = fold(args.query);
          const out = [];
          const walk = (dir) => {
            for (const c of tree[dir] || []) {
              if (hidden(c)) continue;
              const e = entry(dir, c);
              if ((e.is_dir || e.is_archive || e.is_pdf) && fold(e.name).includes(q)) out.push(e);
              if (e.is_dir) walk(e.path);
            }
          };
          walk(args.path);
          return sortEntries(out);
        }
        case "collect_books": {
          // フォルダの下の本（アーカイブと PDF）を再帰で集める（filesystem/mod.rs の collect_books）。
          // 隠しファイルと隠しフォルダの中は除く。フォルダが無ければ Rust の Err と同じく失敗する
          if (!isDir(args.path)) throw `Folder does not exist: ${args.path}`;
          const out = [];
          const walk = (dir) => {
            for (const c of tree[dir] || []) {
              if (hidden(c)) continue;
              const e = entry(dir, c);
              if (e.is_dir) walk(e.path);
              else if (e.is_archive || e.is_pdf) out.push(e);
            }
          };
          walk(args.path);
          return sortEntries(out);
        }
        // ---- ネイティブのコンテキストメニュー ----
        // 作られた項目を覚え、popup されたメニューの中身を window.__MOCK_MENU__ に置く。
        // window.__MOCK_MENU_CLICK__("項目の文言") で、その項目を選んだことにできる
        case "plugin:menu|new": {
          const rid = nextId++;
          const o = args.options || {};
          const id = o.id || `menu-item-${rid}`;
          menuItems.set(rid, {
            rid,
            id,
            kind: args.kind,
            text: o.text ?? null,
            enabled: o.enabled !== false,
            checked: o.checked ?? null,
            separator: o.item === "Separator",
            channel: args.handler?.id ?? null,
            children: (o.items || []).map((i) => (Array.isArray(i) ? i[0] : null)),
          });
          return [rid, id];
        }
        case "plugin:menu|popup": {
          const menu = menuItems.get(args.rid);
          const children = (menu?.children || []).map((rid) => menuItems.get(rid));
          window.__MOCK_MENU__ = children.map(({ text, enabled, checked, separator }) => ({
            text,
            enabled,
            checked,
            separator,
          }));
          window.__MOCK_MENU_CLICK__ = (text) => {
            const item = children.find((i) => i.text === text);
            if (!item) throw new Error(`no menu item: ${text}`);
            if (!item.enabled) return false;
            callbacks.get(item.channel)?.({ message: item.id, index: 0 });
            return true;
          };
          return null;
        }
        case "plugin:window|close":
          window.__MOCK_CLOSED__ = true;
          return null;
        case "plugin:window|get_all_windows":
          return windows;
        case "plugin:webview|create_webview_window":
          windows.push(args.options.label);
          return null;
        // ---- 二重に開かないための控え（viewer_registry.rs の claim / set_showing） ----
        case "claim_viewer_label": {
          // できたのを確かめられたウィンドウは作成待ちから外し、閉じたウィンドウの控えを捨てる
          for (const l of [...pendingViewers]) if (windows.includes(l)) pendingViewers.delete(l);
          for (const l of Object.keys(viewers)) {
            if (!windows.includes(l) && !pendingViewers.has(l)) delete viewers[l];
          }
          // いま存在するウィンドウを先に、その中ではラベルの順に
          const shown = Object.keys(viewers)
            .filter((l) => viewers[l] === args.path)
            .sort(
              (a, b) =>
                pendingViewers.has(a) - pendingViewers.has(b) || (a < b ? -1 : a > b ? 1 : 0),
            )[0];
          if (shown && pendingViewers.has(shown)) return shown;
          if (shown) {
            focused.push(shown);
            return null;
          }
          const base = viewerLabel(args.path);
          let claimed = base;
          for (let n = 2; claimed in viewers || windows.includes(claimed); n++) {
            claimed = `${base}-${n}`;
          }
          viewers[claimed] = args.path;
          pendingViewers.add(claimed);
          return claimed;
        }
        case "viewer_showing":
          pendingViewers.delete(label);
          viewers[label] = args.path;
          return null;
        // recent_folders.rs の add: 先頭に置き、同じフォルダの前の記録と形の違う項目を除いて、10 件まで
        case "record_recent_folder": {
          // 本物は、引数の名前や型が違う呼び出しを受け付けない（openedAt は整数）
          if (
            typeof args.folder !== "string" ||
            typeof args.file !== "string" ||
            !Number.isInteger(args.openedAt)
          ) {
            throw "invalid args for command `record_recent_folder`";
          }
          const saved = Array.isArray(store.recentFolders) ? store.recentFolders : [];
          const rest = saved.filter(
            (e) =>
              typeof e?.folder === "string" &&
              typeof e.file === "string" &&
              typeof e.openedAt === "number" &&
              e.folder !== args.folder,
          );
          store.recentFolders = [
            { folder: args.folder, file: args.file, openedAt: args.openedAt },
            ...rest,
          ].slice(0, 10);
          return null;
        }
        case "plugin:dialog|open":
          return opts.dialog ?? null;
        // 2 倍の画面（論理 1600x1000、メニューバー 25px を除いた作業領域）
        case "plugin:window|current_monitor":
          return opts.monitor === null
            ? null
            : {
                name: "mock",
                scaleFactor: 2,
                position: { x: 0, y: 0 },
                size: { width: 3200, height: 2050 },
                workArea: { position: { x: 0, y: 50 }, size: { width: 3200, height: 2000 } },
              };
        case "plugin:webview|get_all_webviews":
          return windows.map((w) => ({ windowLabel: w, label: w }));
        case "was_opened_via_file":
          return opts.openedViaFile === true;
        // アプリメニューの「アップデートを確認…」の要求（受け取ったら消える）。
        // 初期値は opts.updateCheckRequested、途中の要求は __MOCK_UPDATE_CHECK_REQUESTED__ に置く
        case "take_update_check_request": {
          const requested =
            window.__MOCK_UPDATE_CHECK_REQUESTED__ ?? opts.updateCheckRequested === true;
          window.__MOCK_UPDATE_CHECK_REQUESTED__ = false;
          return requested;
        }
        // ---- PDF: opts.pdfs = { "<パス>": base64 }。Rust と同じく、大きさと、求められた範囲のバイト列
        // （ArrayBuffer。ファイルの終わりを越えるぶんは返さない）を返す。broken にあれば、その文で失敗する ----
        case "file_len":
          return (await pdfBytes(args.path)).length;
        case "read_file_range": {
          const bytes = await pdfBytes(args.path);
          // filesystem::read_file_range: 大きさが expectedLen と違えば、開いたあとでファイルが変わった
          if (args.expectedLen != null && bytes.length !== args.expectedLen)
            throw "Failed to read file: the file changed while it was open";
          return bytes.slice(args.offset, args.offset + args.length).buffer;
        }
        // ---- ウィンドウの倍率（既定 2） ----
        case "plugin:window|scale_factor":
          return opts.scaleFactor ?? 2;
        // ---- アップデーター（plugin-updater 2.x の IPC の形） ----
        // opts.update = { version, body } なら更新あり。opts.updateEvents = DownloadEvent の配列。
        // opts.holdDownload が true なら window.__MOCK_UPDATE_RELEASE__() を呼ぶまで終わらない
        case "plugin:updater|check":
          if (!opts.update) return null;
          return {
            rid: nextId++,
            currentVersion: "1.14.3",
            version: opts.update.version,
            date: null,
            body: opts.update.body ?? null,
            rawJson: {},
          };
        case "plugin:updater|download_and_install": {
          const channelId = args.onEvent?.id;
          const send = (index, message) => callbacks.get(channelId)?.({ index, message });
          const events = opts.updateEvents || [
            { event: "Started", data: { contentLength: 100 } },
            { event: "Progress", data: { chunkLength: 45 } },
          ];
          for (const [i, m] of events.entries()) send(i, m);
          if (opts.holdDownload) {
            await new Promise((resolve) => {
              window.__MOCK_UPDATE_RELEASE__ = resolve;
            });
          }
          if (opts.fail?.["download_and_install:after"])
            throw opts.fail["download_and_install:after"];
          return null;
        }
        default:
          return null;
      }
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
})();
