import {
  type CSSProperties,
  type MouseEvent,
  memo,
  useCallback,
  useId,
  useMemo,
  useRef,
} from "react";
import { useGridSelection } from "../../hooks/useGridSelection";
import type { HiradaiBook } from "../../types/hiradai";
import { obiText } from "../../utils/hiradai";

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
  // 名前は書名だけにし、帯は説明として書名のあとに読ませる。
  // 書名を表紙より先に置き（表紙の下に出すのは CSS の order）、帯は aria-hidden にして aria-describedby から参照する
  const obiId = useId();
  return (
    <li className="hiradai__item">
      <button
        type="button"
        className={`hiradai__book${isSelected ? " hiradai__book--selected" : ""}`}
        aria-pressed={isSelected}
        title={path}
        aria-describedby={obiId}
        data-path={path}
        ref={ref}
        onClick={(e) => onClick(e, path)}
        onDoubleClick={() => onOpen([path])}
      >
        <span className="hiradai__title">{title}</span>
        <span className="hiradai__cover">
          {thumb && thumb !== "failed" ? (
            <img className="hiradai__image" src={thumb} alt="" draggable={false} />
          ) : (
            <span className="hiradai__placeholder" aria-hidden="true">
              {title}
            </span>
          )}
          <span id={obiId} className="hiradai__obi" aria-hidden="true">
            {obiText(book, now)}
          </span>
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
  const gridRef = useRef<HTMLUListElement>(null);
  // 帯の「n か月ぶり」の基準。描くたびに変えると、すべての本を描き直す
  // biome-ignore lint/correctness/useExhaustiveDependencies: books is intentionally used to take the time again when the books change
  const now = useMemo(() => Date.now(), [books]);
  const order = useMemo(() => books.map((book) => book.path), [books]);
  const { selected, handleClick, handleKeyDown } = useGridSelection({ order, gridRef, onOpen });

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
