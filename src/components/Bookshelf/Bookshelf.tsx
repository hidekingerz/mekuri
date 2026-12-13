import { useEffect, useMemo, useRef, useState } from "react";
import { useContextMenu } from "../../hooks/useContextMenu";
import type { ShelfItem } from "../../hooks/useFavoriteBooks";
import { useFileSelection } from "../../hooks/useFileSelection";
import { bookTitle, type ShelfStatus, shelfStatus } from "../../utils/favoriteBooks";
import { isListKeySource, moveListIndex } from "../../utils/listKeyboard";
import { ContextMenu, ContextMenuItem } from "../ContextMenu/ContextMenu";

type BookshelfProps = {
  items: ShelfItem[];
  /** 開く本のパス（本棚の並び順）。見つからない本は含めない（開こうとしたら、見つからないことを知らせる） */
  onOpen: (paths: string[]) => void;
  /** 外す本の登録 id（本棚の並び順） */
  onRemove: (ids: string[]) => void;
  onRelocate: (item: ShelfItem) => void;
};

function statusText(status: ShelfStatus): string | null {
  switch (status.kind) {
    case "position":
      return `${status.page} / ${status.pageCount}`;
    case "finished":
      return "読了";
    case "missing":
      return "見つかりません";
    case "none":
      return null;
  }
}

const REMOVE_LABEL = "本棚から出す（読んだ位置も消えます）";

// 格子の左右は、一覧の上下と同じく前後の本へ動かす
const GRID_KEYS: Record<string, string> = { ArrowLeft: "ArrowUp", ArrowRight: "ArrowDown" };

/** 表紙の下端の帯の長さ（%）。帯を出さない本は null */
function progressPercent(status: ShelfStatus): number | null {
  if (status.kind === "position") return (status.page / status.pageCount) * 100;
  if (status.kind === "finished") return 100;
  return null;
}

/**
 * 本棚の本を表紙の格子で並べる。並び順は items のまま。
 * 選び方と開き方はファイル一覧と同じ（クリックで選ぶ、⌘ / Ctrl で足し引き、Shift で範囲、ダブルクリックか Enter で開く）
 */
export function Bookshelf({ items, onOpen, onRemove, onRelocate }: BookshelfProps) {
  const { contextMenu, openContextMenu, openContextMenuFromKey, closeContextMenu } =
    useContextMenu();
  const { selected, toggle, selectRange, selectOnly, selectAll, clear, retain } =
    useFileSelection();
  // キーボード操作の現在位置（最後にクリックまたは矢印で選んだ本）
  const [cursorId, setCursorId] = useState<string | null>(null);
  const gridRef = useRef<HTMLUListElement>(null);
  // 読み込めなかった表紙（data URL）。壊れた画像の代わりに書名を出す。表紙が作り直されれば別の値になる
  const [brokenCovers, setBrokenCovers] = useState<ReadonlySet<string>>(new Set());
  // 開こうとして見つからなかった本（知らせを出しているあいだ）
  const [notFound, setNotFound] = useState<ShelfItem[]>([]);

  const order = useMemo(() => items.map((item) => item.book.id), [items]);
  // 本棚から消えた本（別の場所で外したもの）を選択から外す
  useEffect(() => {
    retain(order);
  }, [order, retain]);

  // 選択中の本を右クリックしたら選択中の本すべて、そうでなければその本だけ（本棚の並び順）
  const menuTargets = contextMenu
    ? items.filter((item) =>
        selected.has(contextMenu.path)
          ? selected.has(item.book.id)
          : item.book.id === contextMenu.path,
      )
    : [];
  const relocateTarget = menuTargets.length === 1 && !menuTargets[0].exists ? menuTargets[0] : null;

  // 見つかる本だけを開き、見つからない本があれば知らせる（何も起きないように見せない）
  const openBooks = (books: ShelfItem[]) => {
    const paths = books.filter((item) => item.exists).map((item) => item.book.path);
    if (paths.length > 0) onOpen(paths);
    setNotFound(books.filter((item) => !item.exists));
  };

  const notFoundIds = notFound.map((item) => item.book.id);
  // 本棚から消えた・見つかるようになった本は、知らせから外す
  const shownNotFound = items.filter((item) => !item.exists && notFoundIds.includes(item.book.id));

  const focusBook = (index: number) => {
    const el = gridRef.current?.querySelectorAll<HTMLElement>("[data-path]")[index];
    el?.focus();
    el?.scrollIntoView({ block: "nearest" });
  };

  const handleClick = (e: React.MouseEvent, id: string) => {
    setCursorId(id);
    if (e.shiftKey) {
      e.preventDefault();
      selectRange(order, id);
    } else if (e.metaKey || e.ctrlKey) {
      e.preventDefault();
      toggle(id);
    } else {
      selectOnly(id);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!(e.target instanceof Element) || !isListKeySource(e.target, e.currentTarget)) return;
    if (e.key === "Escape") {
      clear();
      return;
    }
    if (e.key.toLowerCase() === "a" && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      selectAll(order);
      return;
    }
    // Enter は選択中の本を本棚の並び順で開く。何も選んでいなければ、フォーカスのある本を開く
    if (e.key === "Enter") {
      e.preventDefault();
      if (selected.size > 0) {
        openBooks(items.filter((item) => selected.has(item.book.id)));
      } else {
        const path = e.target.closest<HTMLElement>("[data-path]")?.dataset.path;
        const focused = items.find((item) => item.book.path === path);
        if (focused) openBooks([focused]);
      }
      return;
    }
    const nextIndex = moveListIndex(
      order.length,
      order.indexOf(cursorId ?? ""),
      GRID_KEYS[e.key] ?? e.key,
    );
    if (nextIndex === null) return;
    e.preventDefault();
    const nextId = order[nextIndex];
    if (e.shiftKey) selectRange(order, nextId);
    else selectOnly(nextId);
    setCursorId(nextId);
    focusBook(nextIndex);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: keyboard shortcuts for the shelf
    <div className="bookshelf" tabIndex={-1} onKeyDown={handleKeyDown}>
      {shownNotFound.length > 0 && (
        <div className="bookshelf__notice" role="alert">
          <span>
            {shownNotFound.length === 1
              ? `「${bookTitle(shownNotFound[0].book, shownNotFound[0].progress)}」が見つかりません。mekuri の外で動かしたか、消した可能性があります`
              : `${shownNotFound.length} 冊が見つかりません。mekuri の外で動かしたか、消した可能性があります`}
          </span>
          {shownNotFound.length === 1 && (
            <button
              type="button"
              className="bookshelf__notice-btn"
              onClick={() => {
                setNotFound([]);
                onRelocate(shownNotFound[0]);
              }}
            >
              場所を選び直す
            </button>
          )}
          <button
            type="button"
            className="bookshelf__notice-btn"
            onClick={() => {
              setNotFound([]);
              onRemove(shownNotFound.map((item) => item.book.id));
            }}
          >
            本棚から出す
          </button>
          <button
            type="button"
            className="bookshelf__notice-close"
            aria-label="閉じる"
            onClick={() => setNotFound([])}
          >
            ×
          </button>
        </div>
      )}
      <ul className="bookshelf__grid" aria-label="本棚" ref={gridRef}>
        {items.map((item) => {
          const { book, progress, exists, cover } = item;
          const title = bookTitle(book, progress);
          const status = shelfStatus(progress, exists);
          const text = statusText(status);
          const percent = progressPercent(status);
          const isSelected = selected.has(book.id);
          return (
            <li key={book.id} className="bookshelf__item">
              <button
                type="button"
                className={`bookshelf__book bookshelf__book--${status.kind}${isSelected ? " bookshelf__book--selected" : ""}`}
                aria-pressed={isSelected}
                title={book.path}
                data-path={book.path}
                onClick={(e) => handleClick(e, book.id)}
                onDoubleClick={() => openBooks([item])}
                onContextMenu={(e) => {
                  if (!isSelected) selectOnly(book.id);
                  setCursorId(book.id);
                  openContextMenu(e, book.id);
                }}
                onKeyDown={(e) => {
                  if (!openContextMenuFromKey(e, book.id)) return;
                  if (!isSelected) selectOnly(book.id);
                  setCursorId(book.id);
                }}
              >
                <span className="bookshelf__cover">
                  {cover && !brokenCovers.has(cover) ? (
                    <img
                      className="bookshelf__image"
                      src={cover}
                      alt=""
                      draggable={false}
                      onError={() => setBrokenCovers((prev) => new Set(prev).add(cover))}
                    />
                  ) : (
                    <span className="bookshelf__placeholder" aria-hidden="true">
                      {title}
                    </span>
                  )}
                  {percent !== null && (
                    <span className="bookshelf__progress">
                      <span className="bookshelf__progress-bar" style={{ width: `${percent}%` }} />
                    </span>
                  )}
                </span>
                <span className="bookshelf__title">{title}</span>
                {text && <span className="bookshelf__status">{text}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {contextMenu && menuTargets.length > 0 && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          anchor={contextMenu.anchor}
          onClose={closeContextMenu}
        >
          <ContextMenuItem
            onSelect={() => {
              closeContextMenu();
              onRemove(menuTargets.map((item) => item.book.id));
            }}
          >
            {menuTargets.length > 1 ? `${menuTargets.length} 冊を${REMOVE_LABEL}` : REMOVE_LABEL}
          </ContextMenuItem>
          {relocateTarget && (
            <ContextMenuItem
              onSelect={() => {
                closeContextMenu();
                onRelocate(relocateTarget);
              }}
            >
              場所を選び直す
            </ContextMenuItem>
          )}
        </ContextMenu>
      )}
    </div>
  );
}
