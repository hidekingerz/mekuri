import {
  type CSSProperties,
  type MouseEvent,
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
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

type BookItemProps = {
  book: HiradaiBook;
  thumb: string | "failed" | undefined;
  isSelected: boolean;
  now: number;
  observe: (el: HTMLElement | null, path: string) => void;
  onClick: (e: MouseEvent, path: string) => void;
  onOpen: (paths: string[]) => void;
};

/**
 * 格子の 1 冊。縮小版ができても、ほかの本は描き直さない。
 * ref は本ごとに同じ関数にする（毎回変わると、描くたびに観察を外して付け直す）
 */
const BookItem = memo(function BookItem({
  book,
  thumb,
  isSelected,
  now,
  observe,
  onClick,
  onOpen,
}: BookItemProps) {
  const { path } = book;
  const title = titleOf(book);
  const ref = useCallback((el: HTMLButtonElement | null) => observe(el, path), [observe, path]);
  // 読み上げは書名から始め、帯は説明にする（表紙の上の帯が先に読まれないように）
  const id = useId();
  return (
    <li className="hiradai__item">
      <button
        type="button"
        className={`hiradai__book${isSelected ? " hiradai__book--selected" : ""}`}
        aria-pressed={isSelected}
        title={path}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-obi`}
        data-path={path}
        ref={ref}
        onClick={(e) => onClick(e, path)}
        onDoubleClick={() => onOpen([path])}
      >
        <span className="hiradai__cover">
          {thumb && thumb !== "failed" ? (
            <img className="hiradai__image" src={thumb} alt="" draggable={false} />
          ) : (
            <span className="hiradai__placeholder" aria-hidden="true">
              {title}
            </span>
          )}
          <span id={`${id}-obi`} className="hiradai__obi">
            {obiText(book, now)}
          </span>
        </span>
        <span id={`${id}-title`} className="hiradai__title">
          {title}
        </span>
      </button>
    </li>
  );
});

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
  // 帯の「n か月ぶり」の基準。描くたびに変えると、すべての本を描き直す
  // biome-ignore lint/correctness/useExhaustiveDependencies: books is intentionally used to take the time again when the books change
  const now = useMemo(() => Date.now(), [books]);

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

  const handleClick = useCallback(
    (e: MouseEvent, path: string) => {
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
    },
    [order, selectRange, toggle, selectOnly],
  );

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
        {books.map((book) => (
          <BookItem
            key={book.path}
            book={book}
            thumb={thumbs.get(book.path)}
            isSelected={selected.has(book.path)}
            now={now}
            observe={observe}
            onClick={handleClick}
            onOpen={onOpen}
          />
        ))}
      </ul>
    </div>
  );
}
