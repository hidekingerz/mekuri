import { useState } from "react";
import { useContextMenu } from "../../hooks/useContextMenu";
import type { ShelfItem } from "../../hooks/useFavoriteBooks";
import { bookTitle, type ShelfStatus, shelfStatus } from "../../utils/favoriteBooks";

type BookshelfProps = {
  items: ShelfItem[];
  onOpen: (path: string) => void;
  onRemove: (id: string) => void;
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

/** 表紙の下端の帯の長さ（%）。帯を出さない本は null */
function progressPercent(status: ShelfStatus): number | null {
  if (status.kind === "position") return (status.page / status.pageCount) * 100;
  if (status.kind === "finished") return 100;
  return null;
}

/** お気に入りの本を表紙の格子で並べる。並び順は items のまま */
export function Bookshelf({ items, onOpen, onRemove, onRelocate }: BookshelfProps) {
  const { contextMenu, openContextMenu, closeContextMenu } = useContextMenu();
  const menuItem = contextMenu ? items.find((item) => item.book.id === contextMenu.path) : null;
  // 読み込めなかった表紙（data URL）。壊れた画像の代わりに書名を出す。表紙が作り直されれば別の値になる
  const [brokenCovers, setBrokenCovers] = useState<ReadonlySet<string>>(new Set());

  return (
    <div className="bookshelf">
      <ul className="bookshelf__grid" aria-label="お気に入りの本">
        {items.map((item) => {
          const { book, progress, exists, cover } = item;
          const title = bookTitle(book, progress);
          const status = shelfStatus(progress, exists);
          const text = statusText(status);
          const percent = progressPercent(status);
          return (
            <li key={book.id} className="bookshelf__item">
              <button
                type="button"
                className={`bookshelf__book bookshelf__book--${status.kind}`}
                title={book.path}
                onClick={() => {
                  if (exists) onOpen(book.path);
                }}
                onContextMenu={(e) => openContextMenu(e, book.id)}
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
      {contextMenu && menuItem && (
        <div className="context-menu" style={{ left: contextMenu.x, top: contextMenu.y }}>
          <button
            type="button"
            className="context-menu__item"
            onClick={() => {
              closeContextMenu();
              onRemove(menuItem.book.id);
            }}
          >
            お気に入りの本から外す（読んだ位置も消えます）
          </button>
          {!menuItem.exists && (
            <button
              type="button"
              className="context-menu__item"
              onClick={() => {
                closeContextMenu();
                onRelocate(menuItem);
              }}
            >
              場所を選び直す
            </button>
          )}
        </div>
      )}
    </div>
  );
}
