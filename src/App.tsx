import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { countFiles, moveFiles, trashFolder } from "./api/directory";
import {
  addFavoriteBooks,
  type RemovedBooks,
  relocateFavoriteBook,
  removeFavoriteBooks,
  removeFavoriteBooksAt,
  restoreFavoriteBooks,
} from "./api/favoriteBooks";
import { addFavorite, getFavorites, removeFavorites } from "./api/favorites";
import { emitFileMoved, emitFileTrashed, onFileChanged } from "./api/fileEvents";
import { addHiradaiFolder, removeHiradaiFolder, removeHiradaiFoldersAt } from "./api/hiradai";
import { moveFilesBack } from "./api/moveBack";
import { openViewerWindow, openViewerWindows } from "./api/viewerWindow";
import { FavoritesSidebar } from "./components/FavoritesSidebar/FavoritesSidebar";
import { FileList } from "./components/FileList/FileList";
import { FolderTree } from "./components/FolderTree/FolderTree";
import { hiradaiHome } from "./components/Hiradai/hiradaiHome";
import { UndoNotice } from "./components/UndoNotice/UndoNotice";
import { UpdateBanner } from "./components/UpdateBanner/UpdateBanner";
import { useColumnResize } from "./hooks/useColumnResize";
import { useConfirmDialog } from "./hooks/useConfirmDialog";
import { useElementSize } from "./hooks/useElementSize";
import { type ShelfItem, useFavoriteBooks } from "./hooks/useFavoriteBooks";
import { useFolderSearch } from "./hooks/useFolderSearch";
import { useHiradai } from "./hooks/useHiradai";
import { useMainWindowSetup } from "./hooks/useMainWindowSetup";
import { useRecentFolders } from "./hooks/useRecentFolders";
import { useUndo } from "./hooks/useUndo";
import { useUpdater } from "./hooks/useUpdater";
import { DEFAULT_TREE_COLUMN_WIDTH } from "./utils/constants";
import { errorToString } from "./utils/errorToString";
import { bookTitle } from "./utils/favoriteBooks";
import { favoritesInside } from "./utils/favorites";
import { selectionAfterRemoval } from "./utils/folderTree";
import { shelfWidth } from "./utils/hiradai";
import { isSameOrInside } from "./utils/paths";
import type { ResolvedRecentFolder } from "./utils/recentFolders";
import { folderTrashConfirmLines, folderTrashConfirmTitle } from "./utils/trashConfirm";
import { isMacUserAgent } from "./utils/trashShortcut";
import { movedFilesMessage, removedBooksMessage } from "./utils/undoMessages";
import { appTitle, fileNameFromPath } from "./utils/windowLabel";

/** macOS ではアップデートの確認をアプリメニューに置く（ツールバーには出さない） */
const IS_MAC = isMacUserAgent(navigator.userAgent);

function App() {
  const [selectedFavorite, setSelectedFavorite] = useState<string | null>(null);
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [favoritesRefresh, setFavoritesRefresh] = useState(0);
  const [revealPath, setRevealPath] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [trashError, setTrashError] = useState<string | null>(null);
  const [favoriteError, setFavoriteError] = useState<string | null>(null);
  // お気に入りの件数（読み込むまでは null）。0 件なら、何も選んでいない画面でフォルダの追加を勧める
  const [favoriteCount, setFavoriteCount] = useState<number | null>(null);
  const [favoriteBookError, setFavoriteBookError] = useState<string | null>(null);
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const undo = useUndo();
  const [reloadTrigger, setReloadTrigger] = useState(0);
  const columnsRef = useRef<HTMLDivElement>(null);
  const { treeColumnWidth, setWidth, isResizing, startResize } = useColumnResize(
    DEFAULT_TREE_COLUMN_WIDTH,
    columnsRef,
  );
  useMainWindowSetup(setWidth);
  // 平台の冊数は、ファイルの列の幅から平台の左右の余白を引いた幅で決まる
  const fileColumnRef = useRef<HTMLDivElement>(null);
  const { width: fileColumnWidth } = useElementSize(fileColumnRef);
  const hiradai = useHiradai(favoritesRefresh, shelfWidth(fileColumnWidth));
  const { refresh: refreshHiradai } = hiradai;
  // 平台の「全部見る」で、ホームの本棚・最近の代わりに平台の本すべてを出しているか（保存しない）
  const [showingAllHiradai, setShowingAllHiradai] = useState(false);
  const {
    query: searchQuery,
    setQuery: setSearchQuery,
    results: searchResults,
    folders: searchFolders,
    error: searchError,
    pending: searchPending,
    isActive: searchActive,
    rerun: rerunSearch,
    clear: clearSearch,
  } = useFolderSearch(selectedFavorite);
  const updater = useUpdater();
  const updaterBusy =
    updater.state.status === "checking" ||
    updater.state.status === "downloading" ||
    updater.state.status === "ready";

  // Update main window title
  useEffect(() => {
    getCurrentWindow().setTitle(appTitle(selectedFavorite && fileNameFromPath(selectedFavorite)));
  }, [selectedFavorite]);

  const handleAddFolder = useCallback(async () => {
    const selected = await open({ directory: true });
    if (!selected) return;
    setFavoriteError(null);
    try {
      await addFavorite(selected);
    } catch (err) {
      setFavoriteError(errorToString(err));
      return;
    }
    setFavoritesRefresh((n) => n + 1);
    setSelectedFavorite(selected);
    setSelectedFolder(null);
  }, []);

  const handleReload = useCallback(() => {
    if (searchActive) {
      void rerunSearch();
      return;
    }
    setReloadTrigger((n) => n + 1);
  }, [searchActive, rerunSearch]);

  // ファイルが消えた・動いたら、表示中の検索結果も取り直す（消えた項目を残さない）
  useEffect(() => {
    const unlisten = onFileChanged(() => {
      void rerunSearch();
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, [rerunSearch]);

  const handleFavoriteSelect = useCallback((path: string) => {
    setSelectedFavorite(path);
    setSelectedFolder(null);
  }, []);

  const handleFolderSelect = useCallback(
    (path: string) => {
      setSelectedFolder(path);
      if (searchResults !== null) {
        setRevealPath(path);
      }
      clearSearch();
    },
    [searchResults, clearSearch],
  );

  const shownFolder = selectedFolder || selectedFavorite;
  const favoriteBooks = useFavoriteBooks(reloadTrigger);
  const recentFolders = useRecentFolders(favoritesRefresh, shownFolder);

  // 履歴から選んだフォルダへ移る。お気に入りを切り替え、ツリーをそこまで開く
  const handleRecentSelect = useCallback(
    (entry: ResolvedRecentFolder) => {
      clearSearch();
      setSelectedFavorite(entry.favorite);
      const isRoot = entry.folder === entry.favorite;
      setSelectedFolder(isRoot ? null : entry.folder);
      setRevealPath(isRoot ? null : entry.folder);
    },
    [clearSearch],
  );

  const handleRevealComplete = useCallback(() => {
    setRevealPath(null);
  }, []);

  const handleFavoriteAdded = useCallback(() => {
    setFavoritesRefresh((n) => n + 1);
  }, []);

  // 表示中のお気に入りを外したら、そのツリーと一覧も閉じる（外したのに中身だけ残さない）
  const handleFavoriteRemoved = useCallback(async (path: string) => {
    setSelectedFavorite((current) => {
      if (current !== path) return current;
      setSelectedFolder(null);
      setRevealPath(null);
      return null;
    });
    // その下の平台の指定も消す。ただし中に残したお気に入りの下の指定は残す。失敗してもお気に入りは外れている
    try {
      await removeHiradaiFoldersAt([path], await getFavorites());
    } catch (err) {
      console.error("Failed to remove hiradai folders of a removed favorite:", err);
    }
    // 平台は favoritesRefresh の変化で読み直す（指定を消してから読ませる）
    setFavoritesRefresh((n) => n + 1);
  }, []);

  const handleSetHiradaiTarget = useCallback(
    async (path: string) => {
      try {
        await addHiradaiFolder(path, await getFavorites());
      } catch (err) {
        console.error("Failed to set the hiradai target:", err);
        return;
      }
      refreshHiradai();
    },
    [refreshHiradai],
  );

  const handleRemoveHiradaiTarget = useCallback(
    async (path: string) => {
      try {
        await removeHiradaiFolder(path);
      } catch (err) {
        console.error("Failed to remove the hiradai target:", err);
        return;
      }
      refreshHiradai();
    },
    [refreshHiradai],
  );
  const hiradaiFolders = useMemo(() => hiradai.targets.map((t) => t.path), [hiradai.targets]);

  const { offerUndo } = undo;

  const handleFileDrop = useCallback(
    async (srcPaths: string[], destDir: string) => {
      setMoveError(null);
      const { moved, pairs, errors } = await moveFiles(srcPaths, destDir);
      if (errors.length > 0) {
        setMoveError(errors.join(" / "));
      }
      if (moved.length === 0) return;
      // 動かした本の登録は、新しい場所へ付け替える。失敗しても移動は済んでいる
      for (const { from, to } of pairs) {
        try {
          await relocateFavoriteBook(from, to);
        } catch (err) {
          console.error("Failed to relocate a favorite book:", err);
        }
      }
      // 表示中の検索結果は、この通知を受けた上の購読が取り直す（そのときの検索語で）
      await emitFileMoved();
      offerUndo(
        movedFilesMessage(
          pairs.map((p) => p.from),
          destDir,
        ),
        async () => {
          const failed = await moveFilesBack(pairs);
          await emitFileMoved();
          if (failed.length > 0) throw new Error(failed.join(" / "));
        },
      );
    },
    [offerUndo],
  );

  // 本棚から出した本を、少しのあいだ元に戻せるようにする
  const offerRestoreBooks = useCallback(
    (removed: RemovedBooks, items: ShelfItem[]) => {
      if (removed.entries.length === 0) return;
      offerUndo(removedBooksMessage(items.map((item) => bookTitle(item.book, item.progress))), () =>
        restoreFavoriteBooks(removed),
      );
    },
    [offerUndo],
  );

  const handleTrashFolder = useCallback(
    async (path: string) => {
      if (!selectedFavorite) return false;
      setTrashError(null);
      // このフォルダ自身か中にあるお気に入りは行き先を失うので、登録も一緒に外す
      let lostFavorites: string[] = [];
      try {
        const [fileCount, favorites] = await Promise.all([countFiles(path), getFavorites()]);
        lostFavorites = favoritesInside(favorites, path);
        const ok = await confirm({
          title: folderTrashConfirmTitle(path),
          lines: folderTrashConfirmLines(
            fileCount,
            lostFavorites.length,
            favoriteBooks.items.filter((item) => isSameOrInside(path, item.book.path)).length,
          ),
          confirmLabel: "ゴミ箱に移動",
          danger: true,
        });
        if (!ok) return false;
        await trashFolder(path);
      } catch (err) {
        setTrashError(errorToString(err));
        return false;
      }
      let favoritesChanged = false;
      if (lostFavorites.length > 0) {
        try {
          await removeFavorites(lostFavorites);
          favoritesChanged = true;
        } catch (err) {
          console.error("Failed to remove favorites of a trashed folder:", err);
        }
      }
      try {
        await removeFavoriteBooksAt([path]);
      } catch (err) {
        console.error("Failed to remove favorite books of a trashed folder:", err);
      }
      // 平台の指定が変わったときだけ読み直す。変わらなければ選び直さず、消えた本はファイルの変化による集め直しで外す
      let hiradaiChanged = false;
      try {
        hiradaiChanged = await removeHiradaiFoldersAt([path]);
      } catch (err) {
        console.error("Failed to remove hiradai folders of a trashed folder:", err);
        hiradaiChanged = true;
      }
      // favoritesRefresh の変化でも平台を読み直すので、読み直しは 1 回にする（指定を消してから読ませる）
      if (favoritesChanged) setFavoritesRefresh((n) => n + 1);
      else if (hiradaiChanged) refreshHiradai();
      setSelectedFolder((current) => selectionAfterRemoval(current, path, selectedFavorite));
      await emitFileTrashed();
      return true;
    },
    [selectedFavorite, confirm, favoriteBooks.items, refreshHiradai],
  );

  // 選んだ本がすべて登録済みなら外し、そうでなければ未登録のものを登録する（FileList が分けて渡す）
  const handleToggleFavoriteBooks = useCallback(
    async (paths: string[], register: boolean) => {
      setFavoriteBookError(null);
      try {
        if (register) {
          await addFavoriteBooks(paths);
        } else {
          const items = favoriteBooks.items.filter((item) => paths.includes(item.book.path));
          const removed = await removeFavoriteBooks(items.map((item) => item.book.id));
          offerRestoreBooks(removed, items);
        }
      } catch (err) {
        setFavoriteBookError(errorToString(err));
      }
    },
    [favoriteBooks.items, offerRestoreBooks],
  );

  const handleRemoveFavoriteBooks = useCallback(
    async (ids: string[]) => {
      setFavoriteBookError(null);
      try {
        const items = favoriteBooks.items.filter((item) => ids.includes(item.book.id));
        const removed = await removeFavoriteBooks(ids);
        offerRestoreBooks(removed, items);
      } catch (err) {
        setFavoriteBookError(errorToString(err));
      }
    },
    [favoriteBooks.items, offerRestoreBooks],
  );

  // 見つからない本の場所を選び直す。位置と表紙は付け替え先へ引き継がれる
  const handleRelocateFavoriteBook = useCallback(async (item: ShelfItem) => {
    const selected = await open({
      filters: [{ name: "本", extensions: ["zip", "cbz", "rar", "cbr", "pdf"] }],
    });
    if (!selected) return;
    setFavoriteBookError(null);
    try {
      await relocateFavoriteBook(item.book.path, selected);
    } catch (err) {
      setFavoriteBookError(errorToString(err));
    }
  }, []);

  return (
    <div className="app">
      <header className="toolbar">
        <h1 className="visually-hidden">mekuri</h1>
        <button type="button" className="toolbar__btn" onClick={handleAddFolder}>
          フォルダを追加
        </button>
        <button
          type="button"
          className="toolbar__btn"
          onClick={handleReload}
          disabled={!selectedFavorite}
        >
          再読み込み
        </button>
        {/* macOS ではアプリメニューの「アップデートを確認…」から確かめる */}
        {!IS_MAC && (
          <button
            type="button"
            className="toolbar__btn"
            onClick={updater.checkNow}
            disabled={updaterBusy}
          >
            アップデートを確認
          </button>
        )}
        <UpdateBanner
          state={updater.state}
          onInstall={updater.install}
          onRestart={updater.restart}
          onRetry={updater.retry}
          onDismiss={updater.dismiss}
        />
        <div className="toolbar__search-box">
          <input
            type="text"
            className="toolbar__search"
            placeholder={
              selectedFavorite ? `${fileNameFromPath(selectedFavorite)} 内を検索...` : "検索..."
            }
            aria-label="フォルダとファイルを検索"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && searchQuery) {
                e.preventDefault();
                clearSearch();
              }
            }}
            disabled={!selectedFavorite}
          />
          {searchQuery && (
            <button
              type="button"
              className="toolbar__search-clear"
              aria-label="検索をクリア"
              title="検索をクリア (Esc)"
              onClick={clearSearch}
            >
              ×
            </button>
          )}
        </div>
        {undo.error && (
          <div className="toolbar__banner toolbar__banner--error" role="alert">
            <span title={undo.error}>元に戻せませんでした: {undo.error}</span>
            <button
              type="button"
              className="toolbar__banner-close"
              aria-label="閉じる"
              onClick={undo.clearError}
            >
              ×
            </button>
          </div>
        )}
        {moveError && (
          <div className="toolbar__banner toolbar__banner--error" role="alert">
            <span title={moveError}>移動できませんでした: {moveError}</span>
            <button
              type="button"
              className="toolbar__banner-close"
              aria-label="閉じる"
              onClick={() => setMoveError(null)}
            >
              ×
            </button>
          </div>
        )}
        {favoriteError && (
          <div className="toolbar__banner toolbar__banner--error" role="alert">
            <span title={favoriteError}>お気に入りを保存できませんでした: {favoriteError}</span>
            <button
              type="button"
              className="toolbar__banner-close"
              aria-label="閉じる"
              onClick={() => setFavoriteError(null)}
            >
              ×
            </button>
          </div>
        )}
        {favoriteBookError && (
          <div className="toolbar__banner toolbar__banner--error" role="alert">
            <span title={favoriteBookError}>本棚を更新できませんでした: {favoriteBookError}</span>
            <button
              type="button"
              className="toolbar__banner-close"
              aria-label="閉じる"
              onClick={() => setFavoriteBookError(null)}
            >
              ×
            </button>
          </div>
        )}
        {trashError && (
          <div className="toolbar__banner toolbar__banner--error" role="alert">
            <span title={trashError}>ゴミ箱に移動できませんでした: {trashError}</span>
            <button
              type="button"
              className="toolbar__banner-close"
              aria-label="閉じる"
              onClick={() => setTrashError(null)}
            >
              ×
            </button>
          </div>
        )}
      </header>
      {/* ツールバーは狭いと詰まるので、ウィンドウの下の中央に浮かせて出す */}
      {undo.offer && (
        <UndoNotice
          key={undo.offer.id}
          className="undo-notice--main"
          message={undo.offer.message}
          onUndo={() => void undo.undo()}
          onClose={undo.close}
        />
      )}
      <main
        className={`app__columns ${isResizing ? "app__columns--resizing" : ""}`}
        ref={columnsRef}
      >
        <FavoritesSidebar
          selectedPath={selectedFavorite}
          onSelect={handleFavoriteSelect}
          refreshTrigger={favoritesRefresh}
          onFileDrop={handleFileDrop}
          onAddFolder={handleAddFolder}
          onFavoriteRemoved={handleFavoriteRemoved}
          onFavoriteError={setFavoriteError}
          onFavoritesLoaded={setFavoriteCount}
          onSetHiradaiTarget={handleSetHiradaiTarget}
          onRemoveHiradaiTarget={handleRemoveHiradaiTarget}
          hiradaiFolders={hiradaiFolders}
        />
        {/* お気に入りを選ぶまでは、ツリーの列を出さずに本棚（や最近）へ幅を回す */}
        {selectedFavorite && (
          <>
            <div className="app__tree-column" style={{ width: treeColumnWidth, flexShrink: 0 }}>
              <FolderTree
                // お気に入りごとに作り直す。読み込みの途中で切り替えても、前のお気に入りの結果が混ざらない
                key={selectedFavorite}
                rootPath={selectedFavorite}
                selectedPath={selectedFolder}
                onFolderSelect={handleFolderSelect}
                onFavoriteAdded={handleFavoriteAdded}
                onFavoriteError={setFavoriteError}
                searchFolders={searchFolders}
                searchError={searchError}
                revealPath={revealPath}
                onRevealComplete={handleRevealComplete}
                onFileDrop={handleFileDrop}
                onTrashFolder={handleTrashFolder}
                onSetHiradaiTarget={handleSetHiradaiTarget}
                onRemoveHiradaiTarget={handleRemoveHiradaiTarget}
                hiradaiFolders={hiradaiFolders}
                reloadTrigger={reloadTrigger}
              />
            </div>
            {/* biome-ignore lint/a11y/noStaticElementInteractions: resize handle is mouse-only UI */}
            <div className="app__resize-handle" onMouseDown={startResize} />
          </>
        )}
        <div className="app__file-column" ref={fileColumnRef}>
          <FileList
            folderPath={selectedFolder || selectedFavorite}
            onArchiveSelect={openViewerWindow}
            onOpenFiles={openViewerWindows}
            onFolderSelect={handleFolderSelect}
            searchResults={searchResults}
            searchError={searchError}
            searchPendingTerm={searchPending ? searchQuery.trim() : null}
            searchRoot={selectedFavorite}
            hasFavorites={favoriteCount !== 0}
            onAddFolder={handleAddFolder}
            reloadTrigger={reloadTrigger}
            onFileDrop={handleFileDrop}
            recentFolders={recentFolders}
            onRecentSelect={handleRecentSelect}
            onTrashError={setTrashError}
            favoriteBookPaths={favoriteBooks.paths}
            onToggleFavoriteBooks={handleToggleFavoriteBooks}
            bookshelf={{
              items: favoriteBooks.items,
              loaded: favoriteBooks.loaded,
              onOpen: openViewerWindows,
              onRemove: handleRemoveFavoriteBooks,
              onRelocate: handleRelocateFavoriteBook,
            }}
            home={
              favoriteCount !== null && favoriteCount > 0
                ? hiradaiHome({
                    state: hiradai,
                    onOpen: openViewerWindows,
                    showingAll: showingAllHiradai,
                    onShowAll: () => setShowingAllHiradai(true),
                    onBack: () => setShowingAllHiradai(false),
                  })
                : undefined
            }
          />
        </div>
      </main>
      {confirmDialog}
    </div>
  );
}

export default App;
