import { getCurrentWindow } from "@tauri-apps/api/window";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getArchiveImage } from "./api/archive";
import { getSiblingFiles, moveFile, trashFile } from "./api/directory";
import {
  relocateFavoriteBook,
  removeFavoriteBooksAt,
  restoreFavoriteBooks,
} from "./api/favoriteBooks";
import { emitFileMoved, emitFileTrashed } from "./api/fileEvents";
import { moveFilesBack } from "./api/moveBack";
import { recordRecentFolder } from "./api/recentFolders";
import { saveViewerWindowSize } from "./api/settings";
import { showViewerContextMenu, type ViewerMenuFavorite } from "./api/viewerContextMenu";
import { reportViewerShowing } from "./api/viewerWindow";
import { ResumeNotice } from "./components/SpreadViewer/ResumeNotice";
import { SpreadViewer, type SpreadViewerHandle } from "./components/SpreadViewer/SpreadViewer";
import { ViewerNotice } from "./components/SpreadViewer/ViewerNotice";
import { SubfolderPanel } from "./components/SubfolderPanel/SubfolderPanel";
import { UndoNotice } from "./components/UndoNotice/UndoNotice";
import { useArchiveLoader } from "./hooks/useArchiveLoader";
import { useBookProgress } from "./hooks/useBookProgress";
import { usePdfLoader } from "./hooks/usePdfLoader";
import { useSiblingNavigation } from "./hooks/useSiblingNavigation";
import { useTrashConfirm } from "./hooks/useTrashConfirm";
import { useUndo } from "./hooks/useUndo";
import { useViewerInputSettings } from "./hooks/useViewerInputSettings";
import { useWindowResize } from "./hooks/useWindowResize";
import { errorToString } from "./utils/errorToString";
import { bookTitle, pickNestedEntry, resumePageFor } from "./utils/favoriteBooks";
import { detectFileType } from "./utils/fileType";
import { describeOpenError } from "./utils/openErrorMessage";
import type { ReadingDirection } from "./utils/spreadLayout";
import { currentEntry, siblingPath } from "./utils/spreadNavigation";
import { favoriteBooksLine } from "./utils/trashConfirm";
import { isMacUserAgent, isTrashShortcut } from "./utils/trashShortcut";
import { movedFilesMessage, removedBooksMessage } from "./utils/undoMessages";
import { appTitle, fileNameFromPath } from "./utils/windowLabel";

function Viewer() {
  const [archivePath, setArchivePath] = useState<string | null>(null);
  const [trashError, setTrashError] = useState<string | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [favoriteError, setFavoriteError] = useState<string | null>(null);
  const [movePanelOpen, setMovePanelOpen] = useState(false);
  // 開くページの指定。null なら、本棚の本の保存した位置（無ければ表紙）から開く
  const [pageOverride, setPageOverride] = useState<number | null>(null);
  const spreadViewerRef = useRef<SpreadViewerHandle>(null);
  const undo = useUndo();
  const { offerUndo } = undo;
  const { confirm: confirmTrash, dialog: trashDialog } = useTrashConfirm();
  const { keyBindings, wheelIntervalMs } = useViewerInputSettings();

  // Read archive path from URL query parameter
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const path = params.get("archive");
    if (path) {
      setArchivePath(path);
    }
  }, []);

  // 開いたファイルのフォルダを「最近開いたフォルダ」に残す（前後の巻へ移ったときも更新）
  useEffect(() => {
    if (!archivePath) return;
    recordRecentFolder(archivePath).catch((err) => {
      console.error("Failed to record recent folder:", err);
    });
  }, [archivePath]);

  // いま表示しているファイルを知らせる。メインウィンドウから同じファイルを開こうとしたときに、
  // このウィンドウが前に出る（前後のファイルへ移ったあとは、移った先のファイルで判定される）
  useEffect(() => {
    if (!archivePath) return;
    reportViewerShowing(archivePath).catch((err) => {
      console.error("Failed to report the file on display:", err);
    });
  }, [archivePath]);

  const fileType = archivePath ? detectFileType(archivePath) : "unknown";
  const isPdf = fileType === "pdf";

  const handleWindowResize = useCallback(async (size: { width: number; height: number }) => {
    await saveViewerWindowSize(size);
  }, []);
  useWindowResize(handleWindowResize);

  // 本棚の本かどうかと、その位置。調べ終えるまでは開く位置が決まらないので読み込み中にする
  const {
    ready: bookReady,
    book,
    progress: bookProgress,
    toggleFavorite,
    recordView,
  } = useBookProgress(archivePath);

  const handleToggleFavorite = useCallback(() => {
    setFavoriteError(null);
    // 書名は外す前の登録から作る（外したあとは book が null になる）
    const title = book ? bookTitle(book, bookProgress) : null;
    toggleFavorite()
      .then((removed) => {
        if (removed === null || removed.entries.length === 0 || title === null) return;
        offerUndo(removedBooksMessage([title]), () => restoreFavoriteBooks(removed));
      })
      .catch((err) => {
        console.error("Failed to toggle the favorite book:", err);
        setFavoriteError(errorToString(err));
      });
  }, [toggleFavorite, book, bookProgress, offerUndo]);

  const favorite: ViewerMenuFavorite | null = useMemo(
    () => (bookReady ? { active: book !== null, onToggle: handleToggleFavorite } : null),
    [bookReady, book, handleToggleFavorite],
  );

  const navigateToArchive = useCallback((path: string) => {
    setPageOverride(null);
    // 前のファイルでの失敗の表示は持ち越さない
    setTrashError(null);
    setMoveError(null);
    setFavoriteError(null);
    setArchivePath(path);
  }, []);

  const siblingNav = useSiblingNavigation(archivePath, navigateToArchive, keyBindings);

  // Native OS context menu with "Move to Trash"
  const archivePathRef = useRef(archivePath);
  archivePathRef.current = archivePath;

  // ゴミ箱へ移している最中かどうか（終わるまで、もう一度は受け付けない）
  const trashingRef = useRef(false);

  const handleTrash = useCallback(async () => {
    const currentPath = archivePathRef.current;
    if (!currentPath || trashingRef.current) return;

    const favoriteLine = favoriteBooksLine(book ? 1 : 0);
    const confirmed = await confirmTrash([currentPath], favoriteLine ? [favoriteLine] : []);
    if (!confirmed || trashingRef.current) return;

    trashingRef.current = true;
    setTrashError(null);
    try {
      // 消したあとに開くファイル（次、無ければ前）は、消す前の一覧で決める
      const { entries, sort } = await getSiblingFiles(currentPath);
      const current = currentEntry(entries, currentPath, null);
      const nextPath =
        siblingPath(entries, sort, current, "next") ?? siblingPath(entries, sort, current, "prev");

      await trashFile(currentPath);
      await emitFileTrashed();
      // ゴミ箱へ移せたら、本棚の本の登録も外す（外せなくても、移したことは失敗にしない）
      await removeFavoriteBooksAt([currentPath]).catch((err) =>
        console.error("Failed to remove the favorite book:", err),
      );

      // 移しているあいだに利用者が別のファイルへ移っていたら、そのファイルを開いたままにする
      if (archivePathRef.current !== currentPath) return;

      if (nextPath) {
        navigateToArchive(nextPath);
        await getCurrentWindow().setTitle(appTitle(fileNameFromPath(nextPath)));
      } else {
        await getCurrentWindow().close();
      }
    } catch (err) {
      setTrashError(errorToString(err));
    } finally {
      trashingRef.current = false;
    }
  }, [navigateToArchive, confirmTrash, book]);

  const handleToggleMovePanel = useCallback(() => {
    setMovePanelOpen((v) => !v);
  }, []);

  const handleMoveTo = useCallback(
    async (destDir: string) => {
      const currentPath = archivePathRef.current;
      if (!currentPath) return;
      setMoveError(null);
      try {
        const newPath = await moveFile(currentPath, destDir);
        // 移動を知らせる前・新しいパスで開き直す前に付け替える（本棚が「見つかりません」を出さず、
        // 開き直したときに本棚の本として見つかるように）
        await relocateFavoriteBook(currentPath, newPath).catch((err) =>
          console.error("Failed to relocate the favorite book:", err),
        );
        await emitFileMoved();
        // 新パスで再読込しても同じページ位置から再開する
        setPageOverride(spreadViewerRef.current?.currentPage ?? 0);
        setMovePanelOpen(false);
        setArchivePath(newPath);
        offerUndo(movedFilesMessage([currentPath], destDir), async () => {
          const failed = await moveFilesBack([{ from: currentPath, to: newPath }]);
          if (failed.length > 0) throw new Error(failed.join(" / "));
          await emitFileMoved();
          // まだ移した先を開いているなら、元のパスで開き直す（同じページから）
          if (archivePathRef.current === newPath) {
            setPageOverride(spreadViewerRef.current?.currentPage ?? 0);
            setArchivePath(currentPath);
          }
        });
      } catch (err) {
        setMoveError(errorToString(err));
      }
    },
    [offerUndo],
  );

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (!isTrashShortcut(e, isMacUserAgent(navigator.userAgent))) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      e.preventDefault();
      void handleTrash();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleTrash]);

  useEffect(() => {
    function handleContextMenu(e: MouseEvent) {
      e.preventDefault();
      // 確認ダイアログが開いているあいだは、メニューから別の操作をさせない
      if (!archivePathRef.current || document.querySelector("dialog[open]")) return;
      void showViewerContextMenu(
        spreadViewerRef.current,
        siblingNav,
        () => void handleTrash(),
        favorite,
      );
    }

    window.addEventListener("contextmenu", handleContextMenu);
    return () => window.removeEventListener("contextmenu", handleContextMenu);
  }, [handleTrash, siblingNav, favorite]);

  // Archive loader (only active for archive files)。本棚の本の位置を調べ終えてから読む
  // （前に読んでいた中のアーカイブを、選ぶ画面を出さずに開くため）
  const autoSelectNested = useCallback(
    (names: string[]) => pickNestedEntry(bookProgress, names),
    [bookProgress],
  );
  const archive = useArchiveLoader(isPdf || !bookReady ? null : archivePath, autoSelectNested);

  // Nested archive transitions remount SpreadViewer without changing archivePath,
  // so the start page must be set explicitly here (navigateToArchive doesn't run).
  // 一覧から選び直したものは表紙から開く
  const handleBackToNestedList = useCallback(() => {
    setPageOverride(0);
    archive.backToNestedList();
  }, [archive]);

  // PDF loader (only active for PDF files)
  const pdf = usePdfLoader(isPdf ? archivePath : null);

  // Build a unified getPageDataUrl callback for archive mode
  const archiveEffectivePath = archive.effectivePath || archivePath;
  const archiveImageNames = archive.imageNames;
  const getArchivePageDataUrl = useCallback(
    async (pageIndex: number): Promise<string> => {
      if (!archiveEffectivePath) throw new Error("No archive path");
      return getArchiveImage(archiveEffectivePath, archiveImageNames[pageIndex]);
    },
    [archiveEffectivePath, archiveImageNames],
  );

  // Unified props
  const pageCount = isPdf ? pdf.pageCount : archive.imageNames.length;
  const pageNames = isPdf ? pdf.pageNames : archive.imageNames;
  const getPageDataUrl = isPdf ? pdf.getPageDataUrl : getArchivePageDataUrl;
  const loading = isPdf ? pdf.loading : archive.loading;
  const error = isPdf ? pdf.error : archive.error;

  const selectedEntry = archive.selectedEntry;
  const handleSpreadChange = useCallback(
    (spreadIndex: number, totalSpreads: number, firstPage: number, label: string) => {
      if (!archivePath) return;
      const fileName = fileNameFromPath(archivePath);
      getCurrentWindow().setTitle(appTitle(`${fileName} [${label.replaceAll(" ", "")}]`));
      recordView({
        firstPage,
        isLastSpread: spreadIndex === totalSpreads - 1,
        pageCount,
        entry: selectedEntry,
      });
    },
    [archivePath, pageCount, selectedEntry, recordView],
  );

  const closeWindow = () => void getCurrentWindow().close();

  const showsNestedList =
    !isPdf && archive.nestedArchives !== null && archive.nestedArchives.length > 0;
  const showsPages =
    archivePath !== null && !error && !loading && !showsNestedList && pageCount > 0;

  // ページを表示していない画面（開けない・読み込み中・ネストの選択・空）では、タイトルにページ数を付けない
  useEffect(() => {
    if (!archivePath || showsPages) return;
    void getCurrentWindow().setTitle(appTitle(fileNameFromPath(archivePath)));
  }, [archivePath, showsPages]);

  // ゴミ箱の確認と、移動・ゴミ箱の失敗の表示。開けないファイルや空のファイルの画面でも
  // ゴミ箱へ移せるよう、どの画面にも置く
  const overlays = (
    <>
      <h1 className="visually-hidden">{archivePath ? fileNameFromPath(archivePath) : "mekuri"}</h1>
      {trashDialog}
      {undo.offer && (
        <UndoNotice
          key={undo.offer.id}
          className="undo-notice--viewer"
          message={undo.offer.message}
          onUndo={() => void undo.undo()}
          onClose={undo.close}
        />
      )}
      {undo.error && (
        <div className="viewer__banner" role="alert">
          <span>元に戻せませんでした: {undo.error}</span>
          <button type="button" aria-label="閉じる" onClick={undo.clearError}>
            ×
          </button>
        </div>
      )}
      {moveError && (
        <div className="viewer__banner" role="alert">
          <span>ファイルを移動できませんでした: {moveError}</span>
          <button type="button" aria-label="閉じる" onClick={() => setMoveError(null)}>
            ×
          </button>
        </div>
      )}
      {favoriteError && (
        <div className="viewer__banner" role="alert">
          <span>本棚を更新できませんでした: {favoriteError}</span>
          <button type="button" aria-label="閉じる" onClick={() => setFavoriteError(null)}>
            ×
          </button>
        </div>
      )}
      {trashError && (
        <div className="viewer__banner" role="alert">
          <span>ゴミ箱に移動できませんでした: {trashError}</span>
          <button type="button" aria-label="閉じる" onClick={() => setTrashError(null)}>
            ×
          </button>
        </div>
      )}
    </>
  );

  if (error) {
    const described = describeOpenError(error, isPdf ? "pdf" : "archive");
    return (
      <main className="viewer">
        {overlays}
        <ViewerNotice
          tone="error"
          title={described.summary}
          detail={described.detail}
          siblingNav={siblingNav}
          onClose={closeWindow}
          onBack={!isPdf && archive.hasNestedCache ? handleBackToNestedList : undefined}
        />
      </main>
    );
  }

  if (!archivePath || loading || !bookReady) {
    return (
      <main className="viewer viewer--loading">
        {overlays}
        <p>読み込み中...</p>
      </main>
    );
  }

  // Show nested archive selection (archive mode only)
  if (showsNestedList && archive.nestedArchives) {
    return (
      <main className="viewer viewer--nested">
        {overlays}
        <div className="nested-selector">
          <h2 className="nested-selector__title">アーカイブを選択</h2>
          <p className="nested-selector__desc">
            このアーカイブには複数のアーカイブが含まれています:
          </p>
          <ul className="nested-selector__list">
            {archive.nestedArchives.map((name) => (
              <li key={name}>
                <button
                  type="button"
                  className="nested-selector__item"
                  onClick={() => {
                    setPageOverride(0);
                    archive.selectNestedArchive(name);
                  }}
                >
                  {name.split("/").pop() || name}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </main>
    );
  }

  const defaultReadingDirection: ReadingDirection = isPdf ? "ltr" : "rtl";

  // Moving the outer archive of a nested container remounts through the nested
  // selector, dropping page position and selection — disable move in that flow.
  const canMoveFile = isPdf || !archive.hasNestedCache;

  const startPage = pageOverride ?? resumePageFor(bookProgress, pageCount, selectedEntry);
  // 保存した位置から開いたときだけ知らせる（表紙から開くときや、移動で開き直したときは出さない）
  const resumed = pageOverride === null && startPage > 0;

  if (pageCount === 0 || (!isPdf && archive.isEmpty)) {
    return (
      <main className="viewer">
        {overlays}
        <ViewerNotice
          tone="empty"
          title={isPdf ? "この PDF にはページがありません" : "このアーカイブには画像がありません"}
          siblingNav={siblingNav}
          onClose={closeWindow}
          onBack={!isPdf && archive.hasNestedCache ? handleBackToNestedList : undefined}
        />
      </main>
    );
  }

  return (
    <main className="viewer">
      {overlays}
      {resumed && (
        <ResumeNotice
          key={`${archivePath}\n${selectedEntry ?? ""}`}
          page={startPage}
          onRestart={() => spreadViewerRef.current?.goToPage(0)}
        />
      )}
      <SpreadViewer
        key={archivePath}
        ref={spreadViewerRef}
        pageCount={pageCount}
        pageNames={pageNames}
        getPageDataUrl={getPageDataUrl}
        onSpreadChange={handleSpreadChange}
        onBack={!isPdf && archive.hasNestedCache ? handleBackToNestedList : undefined}
        defaultReadingDirection={defaultReadingDirection}
        initialPage={startPage}
        siblingNav={siblingNav}
        favorite={favorite ?? undefined}
        keyBindings={keyBindings}
        wheelIntervalMs={wheelIntervalMs}
        movePanel={
          canMoveFile
            ? {
                open: movePanelOpen,
                onToggle: handleToggleMovePanel,
                dragData: archivePath,
              }
            : undefined
        }
      />
      {movePanelOpen && canMoveFile && (
        <SubfolderPanel archivePath={archivePath} onMove={handleMoveTo} />
      )}
    </main>
  );
}

export default Viewer;
