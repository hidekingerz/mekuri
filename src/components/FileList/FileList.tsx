import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { readDirectoryFiles, trashFiles } from "../../api/directory";
import { removeFavoriteBooksAt } from "../../api/favoriteBooks";
import { readDroppedPaths } from "../../api/fileDrop";
import { emitFileTrashed, onFileChanged } from "../../api/fileEvents";
import { useContextMenu } from "../../hooks/useContextMenu";
import type { ShelfItem } from "../../hooks/useFavoriteBooks";
import { useFileSelection } from "../../hooks/useFileSelection";
import { useFileSort } from "../../hooks/useFileSort";
import { useFolderDropTarget } from "../../hooks/useFolderDropTarget";
import { useTrashConfirm } from "../../hooks/useTrashConfirm";
import type { DirectoryEntry } from "../../types";
import { FILE_DRAG_MIME } from "../../utils/constants";
import { errorToString } from "../../utils/errorToString";
import { dragSource, encodeDragPaths } from "../../utils/fileDrag";
import { SORT_KEY_LABELS, type SortKey, sortEntries } from "../../utils/fileSort";
import { relativeParent } from "../../utils/folderTree";
import { isListKeySource, moveListIndex } from "../../utils/listKeyboard";
import type { ResolvedRecentFolder } from "../../utils/recentFolders";
import { favoriteBooksLine } from "../../utils/trashConfirm";
import { isMacUserAgent, isTrashShortcut } from "../../utils/trashShortcut";
import { Bookshelf } from "../Bookshelf/Bookshelf";
import { ContextMenu, ContextMenuItem } from "../ContextMenu/ContextMenu";
import { ArchiveIcon, FolderIcon, PdfIcon } from "../Icons/Icons";
import { RecentFolderList } from "../RecentFolders/RecentFolderList";

type FileListProps = {
  folderPath: string | null;
  onArchiveSelect: (path: string) => void;
  /** Enter で選択中のファイルをまとめて開く（表示順） */
  onOpenFiles: (paths: string[]) => void;
  onFolderSelect: (path: string) => void;
  searchResults: DirectoryEntry[] | null;
  /** 検索の失敗。検索していないか、成功していれば null */
  searchError?: string | null;
  /** 結果を待っている検索語（入力を待っているあいだも含む）。待っていなければ null */
  searchPendingTerm?: string | null;
  /** 検索の対象のお気に入り。検索結果のファイルに、そこからの場所を添えるのに使う */
  searchRoot?: string | null;
  reloadTrigger?: number;
  /** Finder などから一覧へ落とされたファイルを、表示中のフォルダへ移す */
  onFileDrop?: (srcPaths: string[], destDir: string) => void;
  /** 最近開いたフォルダ（表示中のフォルダは除いたもの） */
  recentFolders?: ResolvedRecentFolder[];
  onRecentSelect?: (entry: ResolvedRecentFolder) => void;
  /** ゴミ箱への移動に失敗したときのメッセージ（始めるときは null で消す） */
  onTrashError?: (message: string | null) => void;
  /** 本棚の本として登録済みのファイルのパス */
  favoriteBookPaths?: ReadonlySet<string>;
  /** register が true なら登録、false なら外す。登録済みか未登録かは呼び出し側が分ける */
  onToggleFavoriteBooks?: (paths: string[], register: boolean) => void;
  /** 本棚。見出しの「本」で、ファイル一覧の位置に出す */
  bookshelf?: {
    items: ShelfItem[];
    /** 最初の読み込みが済んだか。済むまでは、何も選んでいない画面に本棚も最近も出さない */
    loaded: boolean;
    onOpen: (paths: string[]) => void;
    onRemove: (ids: string[]) => void;
    onRelocate: (item: ShelfItem) => void;
  };
};

const NO_FAVORITE_BOOKS: ReadonlySet<string> = new Set();

export function FileList({
  folderPath,
  onArchiveSelect,
  onOpenFiles,
  onFolderSelect,
  searchResults,
  searchError = null,
  searchPendingTerm = null,
  searchRoot = null,
  reloadTrigger,
  onFileDrop,
  recentFolders = [],
  onRecentSelect,
  onTrashError,
  favoriteBookPaths = NO_FAVORITE_BOOKS,
  onToggleFavoriteBooks,
  bookshelf,
}: FileListProps) {
  const [files, setFiles] = useState<DirectoryEntry[]>([]);
  // files がどのフォルダの中身か。同じフォルダを読み直すあいだは、一覧を出したままにする
  // （「読み込み中」に差し替えると、スクロールの位置とフォーカスを失う）
  const [loadedPath, setLoadedPath] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { contextMenu, openContextMenu, openContextMenuFromKey, closeContextMenu } =
    useContextMenu();
  const { selected, toggle, selectRange, selectOnly, clear, retain } = useFileSelection();
  const { confirm: confirmTrash, dialog: trashDialog } = useTrashConfirm();
  // キーボード操作の現在位置（最後にクリックまたは矢印で選んだ項目）
  const [cursorPath, setCursorPath] = useState<string | null>(null);
  const { sort, changeSort } = useFileSort();
  const { key: sortKey, direction: sortDirection } = sort;
  const listRef = useRef<HTMLDivElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [recentOpen, setRecentOpen] = useState(false);
  const recentButtonRef = useRef<HTMLButtonElement>(null);
  const recentPopoverRef = useRef<HTMLDivElement>(null);
  // 何も選んでいないときに出すもの（本棚か、最近開いたフォルダ）
  const [homeView, setHomeView] = useState<"books" | "recent">("books");
  // フォルダを表示しているあいだ、ファイル一覧の代わりに本棚を出しているか
  const [shelfOpen, setShelfOpen] = useState(false);
  const bookCount = bookshelf?.items.length ?? 0;
  // 最後の 1 冊を外したらファイル一覧へ戻す（あとで本を登録したときに、急に本棚へ切り替わらないように）
  if (shelfOpen && bookCount === 0) setShelfOpen(false);

  // ポップオーバーは見出しのすぐ下に出す。列が狭いと見出しが折り返して高くなるので、開いたときに測る
  const headerRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const popover = recentPopoverRef.current;
    const header = headerRef.current;
    if (!recentOpen || !popover || !header) return;
    const top = header.offsetTop + header.offsetHeight + 4;
    popover.style.top = `${top}px`;
    popover.style.maxHeight = `calc(100% - ${top + 8}px)`;
  }, [recentOpen]);

  // ポップオーバーの外を押したら閉じる。Esc はフォーカスがどこにあっても閉じて、ボタンへ戻す
  useEffect(() => {
    if (!recentOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (recentPopoverRef.current?.contains(target)) return;
      if (recentButtonRef.current?.contains(target)) return;
      setRecentOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setRecentOpen(false);
      recentButtonRef.current?.focus();
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [recentOpen]);

  // 古い応答を捨てるためのリクエスト連番。フォルダ切替や再読込のたびに進める。
  const requestIdRef = useRef(0);

  const loadFiles = useCallback(async (path: string) => {
    const requestId = ++requestIdRef.current;
    const isCurrent = () => requestId === requestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const entries = await readDirectoryFiles(path);
      if (isCurrent()) {
        setFiles(entries);
        setLoadedPath(path);
      }
    } catch (err) {
      if (isCurrent()) setError(errorToString(err));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadTrigger is intentionally used to force re-fetch
  useEffect(() => {
    if (!folderPath) {
      requestIdRef.current++;
      setFiles([]);
      setLoadedPath(null);
      setLoading(false);
      return;
    }
    void loadFiles(folderPath);
  }, [folderPath, reloadTrigger, loadFiles]);

  // ゴミ箱へ移した項目と、そのうち先頭の項目があった一覧の中の位置。一覧からその項目が消えたら、
  // 同じ位置の項目へフォーカスを置く（置き終えるか、置く必要が無くなったら null）
  const focusAfterTrashRef = useRef<{ index: number; paths: string[] } | null>(null);

  // フォルダを切り替えたとき・検索に入るか抜けるときは選択を解除する。
  // 同じ一覧の中身が変わっただけのときは、消えたファイルだけを下の retain で外す。
  const searching = searchResults !== null;
  const [prevList, setPrevList] = useState({ folderPath, searching });
  if (prevList.folderPath !== folderPath || prevList.searching !== searching) {
    setPrevList({ folderPath, searching });
    clear();
    setShelfOpen(false);
    focusAfterTrashRef.current = null;
  }

  // 一覧から消えたファイル（別ウィンドウで消した・動かしたもの）を選択から外す
  const listedPaths = useMemo(
    () => (searchResults ?? files).filter((e) => !e.is_dir).map((e) => e.path),
    [searchResults, files],
  );
  useEffect(() => {
    retain(listedPaths);
  }, [listedPaths, retain]);

  // Reload file list when a file is trashed or moved from another surface
  useEffect(() => {
    if (!folderPath) return;
    const path = folderPath;
    const unlisten = onFileChanged(() => {
      loadFiles(path);
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, [folderPath, loadFiles]);

  const trashPaths = useCallback(
    async (paths: string[]) => {
      if (paths.length === 0) return;
      const registered = paths.filter((p) => favoriteBookPaths.has(p)).length;
      const favoriteLine = favoriteBooksLine(registered);
      const confirmed = await confirmTrash(paths, favoriteLine ? [favoriteLine] : []);
      if (!confirmed) return;

      onTrashError?.(null);
      // 消した項目にあったフォーカスは行き場を失うので、一覧を読み直したあと、同じ位置の項目へ移す
      const items = Array.from(listRef.current?.querySelectorAll("[data-path]") ?? []);
      const index = items.findIndex((el) => paths.includes((el as HTMLElement).dataset.path ?? ""));
      focusAfterTrashRef.current = index === -1 ? null : { index, paths };
      try {
        await trashFiles(paths);
        // 移した本の登録は行き先を失うので、一緒に外す。失敗しても移動は済んでいる
        removeFavoriteBooksAt(paths).catch((e) =>
          console.error("Failed to remove favorite books of trashed files:", e),
        );
      } catch (err) {
        // 項目は残るので、フォーカスを動かす必要は無い
        focusAfterTrashRef.current = null;
        onTrashError?.(errorToString(err));
      } finally {
        clear();
        if (folderPath) await loadFiles(folderPath);
        await emitFileTrashed();
      }
    },
    [folderPath, loadFiles, clear, confirmTrash, onTrashError, favoriteBookPaths],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: 一覧（files / searchResults）が描き直されてから項目を探す
  useEffect(() => {
    const pending = focusAfterTrashRef.current;
    if (!pending) return;
    const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-path]") ?? []);
    // 消した項目がまだ出ているあいだは待つ（検索結果は、フォルダの読み直しよりあとで取り直される）
    if (items.some((el) => pending.paths.includes(el.dataset.path ?? ""))) return;
    focusAfterTrashRef.current = null;
    // フォーカスがほかの場所（検索欄など）へ移っていたら、奪わない
    const active = document.activeElement;
    if (active !== document.body && active !== listRef.current) return;
    const next = items[Math.min(pending.index, items.length - 1)];
    if (!next) return;
    setCursorPath(next.dataset.path ?? null);
    next.focus();
  }, [files, searchResults]);

  // Right-click on a selected item targets the whole selection; otherwise only that item
  const contextTargets =
    contextMenu && selected.has(contextMenu.path)
      ? [...selected]
      : contextMenu
        ? [contextMenu.path]
        : [];

  const focusItem = useCallback((path: string) => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`);
    el?.focus();
    el?.scrollIntoView({ block: "nearest" });
  }, []);

  const handleTrashFromMenu = useCallback(() => {
    // メニューは消えるので、確認を閉じたあとキー操作が続けられるよう項目へフォーカスを戻しておく
    if (contextMenu) focusItem(contextMenu.path);
    closeContextMenu();
    trashPaths(contextTargets);
  }, [contextMenu, focusItem, closeContextMenu, trashPaths, contextTargets]);

  const handleToggleFavoriteBooks = useCallback(() => {
    if (contextMenu) focusItem(contextMenu.path);
    closeContextMenu();
    const allRegistered = contextTargets.every((p) => favoriteBookPaths.has(p));
    onToggleFavoriteBooks?.(
      allRegistered ? contextTargets : contextTargets.filter((p) => !favoriteBookPaths.has(p)),
      !allRegistered,
    );
  }, [
    contextMenu,
    focusItem,
    closeContextMenu,
    contextTargets,
    favoriteBookPaths,
    onToggleFavoriteBooks,
  ]);

  const handleListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>, order: string[]) => {
    if (!(e.target instanceof Element) || !isListKeySource(e.target, e.currentTarget)) return;
    if (e.key === "Escape") {
      clear();
      return;
    }
    if (isTrashShortcut(e, isMacUserAgent(navigator.userAgent)) && selected.size > 0) {
      e.preventDefault();
      trashPaths([...selected]);
      return;
    }
    // Enter は選択中のファイルを一覧の並び順ですべて開く（選択から外した項目は開かない）。
    // 何も選んでいないときは既定の動作に任せ、フォーカスのある項目が選ばれる
    if (e.key === "Enter") {
      if (selected.size === 0) return;
      e.preventDefault();
      onOpenFiles(order.filter((path) => selected.has(path)));
      return;
    }
    const nextIndex = moveListIndex(order.length, order.indexOf(cursorPath ?? ""), e.key);
    if (nextIndex === null) return;
    e.preventDefault();
    const nextPath = order[nextIndex];
    if (e.shiftKey) selectRange(order, nextPath);
    else selectOnly(nextPath);
    setCursorPath(nextPath);
    focusItem(nextPath);
  };

  // Finder-style: single click selects (and anchors a range), double click opens
  const handleItemClick = (e: React.MouseEvent, file: DirectoryEntry, order: string[]) => {
    setCursorPath(file.path);
    if (e.shiftKey) {
      e.preventDefault();
      selectRange(order, file.path);
    } else if (e.metaKey || e.ctrlKey) {
      e.preventDefault();
      toggle(file.path);
    } else {
      selectOnly(file.path);
    }
  };

  // location は、検索結果で同じ名前のファイルを見分けるための、お気に入りからの場所
  const renderFileItem = (file: DirectoryEntry, order: string[], location = "") => (
    <button
      key={file.path}
      type="button"
      className={`file-list__item${selected.has(file.path) ? " file-list__item--selected" : ""}`}
      role="option"
      aria-selected={selected.has(file.path)}
      data-path={file.path}
      onClick={(e) => handleItemClick(e, file, order)}
      onDoubleClick={() => onArchiveSelect(file.path)}
      onContextMenu={(e) => {
        if (!selected.has(file.path)) selectOnly(file.path);
        setCursorPath(file.path);
        openContextMenu(e, file.path);
      }}
      onKeyDown={(e) => {
        if (!openContextMenuFromKey(e, file.path)) return;
        if (!selected.has(file.path)) selectOnly(file.path);
        setCursorPath(file.path);
      }}
      title={file.path}
      draggable
      onDragStart={(e) => {
        // Dragging a selected item carries the whole selection; otherwise only that item
        const paths = selected.has(file.path) ? [...selected] : [file.path];
        e.dataTransfer.setData(FILE_DRAG_MIME, encodeDragPaths(paths));
        e.dataTransfer.effectAllowed = "move";
      }}
    >
      {file.is_pdf ? <PdfIcon size={14} /> : <ArchiveIcon size={14} />}
      <span className="file-list__name">{file.name}</span>
      {favoriteBookPaths.has(file.path) && (
        <span className="file-list__star" role="img" aria-label="本棚にある">
          ★
        </span>
      )}
      {location && <span className="file-list__location">{location}</span>}
    </button>
  );

  const renderContextMenu = () =>
    contextMenu && (
      <ContextMenu
        x={contextMenu.x}
        y={contextMenu.y}
        anchor={contextMenu.anchor}
        onClose={closeContextMenu}
      >
        {onToggleFavoriteBooks && (
          <ContextMenuItem onSelect={handleToggleFavoriteBooks}>
            {contextTargets.every((p) => favoriteBookPaths.has(p))
              ? "本棚から出す（読んだ位置も消えます）"
              : "本棚に入れる"}
          </ContextMenuItem>
        )}
        <ContextMenuItem danger onSelect={handleTrashFromMenu}>
          {contextTargets.length > 1 ? `${contextTargets.length} 件をゴミ箱に移動` : "ゴミ箱に移動"}
        </ContextMenuItem>
      </ContextMenu>
    );

  const selectRecent = (entry: ResolvedRecentFolder) => {
    setRecentOpen(false);
    onRecentSelect?.(entry);
  };

  const showRecentButton = folderPath !== null && recentFolders.length > 0 && !!onRecentSelect;

  const renderRecentPopover = () =>
    recentOpen &&
    showRecentButton && (
      <div
        className="recent-popover"
        ref={recentPopoverRef}
        role="dialog"
        aria-label="最近開いたフォルダ"
      >
        <RecentFolderList entries={recentFolders} onSelect={selectRecent} autoFocus />
      </div>
    );

  const renderViewButton = (label: string, pressed: boolean, onClick: () => void) => (
    <button
      type="button"
      className="file-list__header-btn"
      aria-pressed={pressed}
      onClick={onClick}
    >
      {label}
    </button>
  );

  // フォルダを表示しているときの「本」。押すと、ファイル一覧の位置に本棚を出す（もう一度押すと戻る）
  const renderShelfButton = () =>
    bookCount > 0 &&
    renderViewButton("本", shelfOpen, () => {
      // 本棚と「最近」のポップオーバーは同時に出さない
      setRecentOpen(false);
      setShelfOpen((v) => !v);
    });

  const renderHeader = (label: string, count: number | null, unit = "件") => (
    <div className="file-list__header" ref={headerRef}>
      <span className="file-list__header-title">
        {label}
        {count !== null && (
          <span className="file-list__count">
            {count} {unit}
          </span>
        )}
      </span>
      <span className="file-list__header-actions">
        {folderPath !== null && renderShelfButton()}
        {showRecentButton && (
          <button
            type="button"
            ref={recentButtonRef}
            className={`file-list__header-btn${recentOpen ? " file-list__header-btn--open" : ""}`}
            aria-haspopup="dialog"
            aria-expanded={recentOpen}
            title="最近開いたフォルダ"
            onClick={() => {
              setShelfOpen(false);
              setRecentOpen((v) => !v);
            }}
          >
            最近
          </button>
        )}
        {unit === "件" && renderSort(count)}
      </span>
    </div>
  );

  const renderSort = (count: number | null) =>
    count !== null &&
    count > 1 && (
      <span className="file-list__sort">
        <select
          className="file-list__sort-select"
          aria-label="並び順"
          value={sortKey}
          onChange={(e) => changeSort({ ...sort, key: e.target.value as SortKey })}
        >
          {(Object.keys(SORT_KEY_LABELS) as SortKey[]).map((key) => (
            <option key={key} value={key}>
              {SORT_KEY_LABELS[key]}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="file-list__sort-dir"
          aria-label={sortDirection === "asc" ? "昇順。クリックで降順" : "降順。クリックで昇順"}
          title={sortDirection === "asc" ? "昇順" : "降順"}
          onClick={() =>
            changeSort({ ...sort, direction: sortDirection === "asc" ? "desc" : "asc" })
          }
        >
          {sortDirection === "asc" ? "↑" : "↓"}
        </button>
      </span>
    );

  // 検索結果のフォルダの行は、ファイルの落とし先にする（アプリ内のドラッグと Finder から）
  const { dragOverPath, dropProps: folderDropProps } = useFolderDropTarget(onFileDrop);

  const renderBookshelf = () =>
    bookshelf && (
      <Bookshelf
        items={bookshelf.items}
        onOpen={bookshelf.onOpen}
        onRemove={bookshelf.onRemove}
        onRelocate={bookshelf.onRelocate}
      />
    );

  // フォルダ（か検索結果）の代わりに本棚を出しているとき
  if (folderPath !== null && shelfOpen && bookCount > 0) {
    return (
      <div className="file-list">
        {renderHeader("本棚", bookCount, "冊")}
        {renderRecentPopover()}
        {renderBookshelf()}
      </div>
    );
  }

  // 検索語の結果を待っているあいだは、前のフォルダの一覧や前の検索結果を、結果のように見せない
  if (searchPendingTerm !== null) {
    return (
      <div className="file-list" aria-busy="true">
        {renderHeader("検索結果", null)}
        {renderRecentPopover()}
        <div className="file-list__message file-list__message--loading">
          <p>「{searchPendingTerm}」を検索中…</p>
        </div>
      </div>
    );
  }

  // 検索結果表示モード
  if (searchResults !== null) {
    if (searchResults.length === 0) {
      return (
        <div className="file-list">
          {renderHeader("検索結果", 0)}
          {renderRecentPopover()}
          {searchError ? (
            <div className="file-list__message file-list__message--error">
              <p>検索できませんでした: {searchError}</p>
            </div>
          ) : (
            <div className="file-list__message file-list__message--empty">
              <p>一致するものがありません</p>
            </div>
          )}
        </div>
      );
    }

    const resultFolders = searchResults.filter((e) => e.is_dir);
    const resultFiles = sortEntries(
      searchResults.filter((e) => !e.is_dir),
      sortKey,
      sortDirection,
    );
    const order = resultFiles.map((f) => f.path);

    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: keyboard shortcuts for the list container
      <div
        className="file-list"
        ref={listRef}
        tabIndex={-1}
        onKeyDown={(e) => handleListKeyDown(e, order)}
      >
        {renderHeader("検索結果", searchResults.length)}
        {renderRecentPopover()}
        <div
          className="file-list__items"
          role="listbox"
          aria-label="検索結果"
          aria-multiselectable="true"
        >
          {resultFolders.map((folder) => (
            <button
              key={folder.path}
              type="button"
              className={`file-list__item${dragOverPath === folder.path ? " file-list__item--drop-target" : ""}`}
              role="option"
              aria-selected={false}
              onClick={() => onFolderSelect(folder.path)}
              {...folderDropProps(folder.path)}
              title={folder.path}
            >
              <FolderIcon size={14} />
              <span className="file-list__name">{folder.name}</span>
            </button>
          ))}
          {resultFiles.map((file) =>
            renderFileItem(file, order, searchRoot ? relativeParent(searchRoot, file.path) : ""),
          )}
        </div>
        {renderContextMenu()}
        {trashDialog}
      </div>
    );
  }

  // 表示中のフォルダへの移動先として、アプリ外（Finder など）からのドラッグだけを受ける。
  // アプリ内のドラッグは一覧の項目そのものなので、同じフォルダへの移動にしかならない。
  const dropTarget = folderPath;
  const dropProps =
    dropTarget && onFileDrop
      ? {
          onDragOver: (e: React.DragEvent) => {
            if (dragSource(e.dataTransfer.types) !== "external") return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            setIsDragOver(true);
          },
          onDragLeave: (e: React.DragEvent) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsDragOver(false);
          },
          onDrop: async (e: React.DragEvent) => {
            if (dragSource(e.dataTransfer.types) !== "external") return;
            e.preventDefault();
            setIsDragOver(false);
            const srcPaths = await readDroppedPaths(e.dataTransfer);
            if (srcPaths.length > 0) onFileDrop(srcPaths, dropTarget);
          },
        }
      : undefined;
  const listClassName = `file-list${isDragOver ? " file-list--drop-target" : ""}`;

  const renderMessage = (
    text: string,
    modifier: "empty" | "loading" | "error",
    onRetry?: () => void,
  ) => (
    <div className={listClassName} {...dropProps}>
      {renderHeader("ファイル", null)}
      {renderRecentPopover()}
      <div className={`file-list__message file-list__message--${modifier}`}>
        <p>{text}</p>
        {onRetry && (
          <button type="button" className="file-list__retry" onClick={onRetry}>
            再読み込み
          </button>
        )}
      </div>
    </div>
  );

  if (!folderPath) {
    // 本の数が分かるまでは何も出さない（最近を出してから本棚に替わる、のを避ける）
    if (bookshelf && !bookshelf.loaded) return <div className="file-list" />;
    const showBooks = bookCount > 0 && homeView === "books";
    // 本が 1 冊も無ければ、切り替えを出さずに最近開いたフォルダだけを出す
    const homeHeader = (label: string, count: number | null) => (
      <div className="file-list__header">
        <span className="file-list__header-title">
          {label}
          {count !== null && <span className="file-list__count">{count} 冊</span>}
        </span>
        {bookCount > 0 && (
          <span className="file-list__header-actions">
            {renderViewButton("本", showBooks, () => setHomeView("books"))}
            {renderViewButton("最近", !showBooks, () => setHomeView("recent"))}
          </span>
        )}
      </div>
    );
    if (showBooks) {
      return (
        <div className="file-list">
          {homeHeader("本棚", bookCount)}
          {renderBookshelf()}
        </div>
      );
    }
    if (recentFolders.length > 0 && onRecentSelect) {
      return (
        <div className="file-list">
          {homeHeader("最近開いたフォルダ", null)}
          <div className="file-list__recent">
            <RecentFolderList entries={recentFolders} onSelect={onRecentSelect} />
            <p className="file-list__recent-hint">
              お気に入りやフォルダを選ぶと、ここにファイルの一覧が出ます
            </p>
          </div>
        </div>
      );
    }
    return (
      <div className="file-list">
        {homeHeader("ファイル", null)}
        <div className="file-list__message file-list__message--empty">
          <p>左の一覧からお気に入りのフォルダを選んでください</p>
        </div>
      </div>
    );
  }
  if (loading && loadedPath !== folderPath) return renderMessage("読み込み中...", "loading");
  if (error)
    return renderMessage(`読み込めませんでした: ${error}`, "error", () => {
      if (folderPath) void loadFiles(folderPath);
    });
  if (files.length === 0) {
    return renderMessage("このフォルダにアーカイブや PDF はありません", "empty");
  }

  const sortedFiles = sortEntries(files, sortKey, sortDirection);
  const order = sortedFiles.map((f) => f.path);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: keyboard shortcuts for the list container
    <div
      className={listClassName}
      ref={listRef}
      tabIndex={-1}
      onKeyDown={(e) => handleListKeyDown(e, order)}
      {...dropProps}
    >
      {renderHeader("ファイル", files.length)}
      {renderRecentPopover()}
      <div
        className="file-list__items"
        role="listbox"
        aria-label="ファイル"
        aria-multiselectable="true"
      >
        {sortedFiles.map((file) => renderFileItem(file, order))}
      </div>
      {renderContextMenu()}
      {trashDialog}
    </div>
  );
}
