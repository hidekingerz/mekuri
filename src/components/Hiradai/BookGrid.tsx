import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { useFileSelection } from "../../hooks/useFileSelection";
import type { HiradaiBook } from "../../types/hiradai";
import { obiText } from "../../utils/hiradai";
import { isListKeySource, moveListIndex } from "../../utils/listKeyboard";

type BookGridProps = {
  books: HiradaiBook[];
  label: string;
  thumbs: ReadonlyMap<string, string | "failed">;
  observe: (el: HTMLElement | null, path: string) => void;
  /** 開く本のパス（格子の並び順） */
  onOpen: (paths: string[]) => void;
  /** 1 行の冊数。窓が狭くても列からはみ出さないよう、冊数ぶんの列にする */
  columns: number;
};

// 格子の左右は、一覧の上下と同じく前後の本へ動かす（本棚と同じ）
const GRID_KEYS: Record<string, string> = { ArrowLeft: "ArrowUp", ArrowRight: "ArrowDown" };

/** 拡張子を除いた書名（本棚の書名と同じ） */
const titleOf = (book: HiradaiBook) => book.name.replace(/\.(zip|cbz|rar|cbr|pdf)$/i, "");

/**
 * 平台の本を表紙の格子で並べる。選び方とキー操作は本棚と同じ
 * （クリックで選ぶ、⌘ / Ctrl で足し引き、Shift で範囲、ダブルクリックか Enter で開く、矢印で動く、⌘A、Esc）
 */
export function BookGrid({ books, label, thumbs, observe, onOpen, columns }: BookGridProps) {
  const { selected, toggle, selectRange, selectOnly, selectAll, clear, retain } =
    useFileSelection();
  // キーボード操作の現在位置（最後にクリックまたは矢印で選んだ本）
  const [cursor, setCursor] = useState<string | null>(null);
  const gridRef = useRef<HTMLUListElement>(null);
  const now = Date.now();

  const order = useMemo(() => books.map((book) => book.path), [books]);
  // 格子から消えた本を選択から外す
  useEffect(() => {
    retain(order);
  }, [order, retain]);

  const focusBook = (index: number) => {
    const el = gridRef.current?.querySelectorAll<HTMLElement>("[data-path]")[index];
    el?.focus();
    el?.scrollIntoView({ block: "nearest" });
  };

  const handleClick = (e: React.MouseEvent, path: string) => {
    setCursor(path);
    if (e.shiftKey) {
      e.preventDefault();
      selectRange(order, path);
    } else if (e.metaKey || e.ctrlKey) {
      e.preventDefault();
      toggle(path);
    } else {
      selectOnly(path);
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
    // Enter は選択中の本を格子の並び順で開く。何も選んでいなければ、フォーカスのある本を開く
    if (e.key === "Enter") {
      e.preventDefault();
      if (selected.size > 0) {
        onOpen(order.filter((path) => selected.has(path)));
      } else {
        const path = e.target.closest<HTMLElement>("[data-path]")?.dataset.path;
        if (path !== undefined && order.includes(path)) onOpen([path]);
      }
      return;
    }
    const nextIndex = moveListIndex(
      order.length,
      order.indexOf(cursor ?? ""),
      GRID_KEYS[e.key] ?? e.key,
    );
    if (nextIndex === null) return;
    e.preventDefault();
    const next = order[nextIndex];
    if (e.shiftKey) selectRange(order, next);
    else selectOnly(next);
    setCursor(next);
    focusBook(nextIndex);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: keyboard shortcuts for the grid
    <div className="hiradai__shelf" tabIndex={-1} onKeyDown={handleKeyDown}>
      <ul
        className="hiradai__grid"
        aria-label={label}
        ref={gridRef}
        style={{ "--hiradai-columns": columns } as CSSProperties}
      >
        {books.map((book) => {
          const title = titleOf(book);
          const thumb = thumbs.get(book.path);
          const isSelected = selected.has(book.path);
          return (
            <li key={book.path} className="hiradai__item">
              <button
                type="button"
                className={`hiradai__book${isSelected ? " hiradai__book--selected" : ""}`}
                aria-pressed={isSelected}
                title={book.path}
                data-path={book.path}
                ref={(el) => observe(el, book.path)}
                onClick={(e) => handleClick(e, book.path)}
                onDoubleClick={() => onOpen([book.path])}
              >
                <span className="hiradai__cover">
                  {thumb && thumb !== "failed" ? (
                    <img className="hiradai__image" src={thumb} alt="" draggable={false} />
                  ) : (
                    <span className="hiradai__placeholder" aria-hidden="true">
                      {title}
                    </span>
                  )}
                  <span className="hiradai__obi">{obiText(book, now)}</span>
                </span>
                <span className="hiradai__title">{title}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
