import { useEffect, useRef } from "react";

const itemsOf = (list: HTMLUListElement | null) => [
  ...(list?.querySelectorAll<HTMLButtonElement>(".nested-selector__item") ?? []),
];

type NestedSelectorProps = {
  /** 中にあるアーカイブの名前（パスつき） */
  names: string[];
  onSelect: (name: string) => void;
};

/**
 * ネストしたアーカイブの選択画面。開いたら最初の項目にフォーカスを置き、↑↓・Home・End で項目を動く
 * （先頭・末尾では止まる）。Enter・Space は項目のボタンがそのまま受ける
 */
export function NestedSelector({ names, onSelect }: NestedSelectorProps) {
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    itemsOf(listRef.current)[0]?.focus();
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLUListElement>) => {
    const list = itemsOf(listRef.current);
    const index = list.indexOf(document.activeElement as HTMLButtonElement);
    const to =
      e.key === "ArrowDown"
        ? Math.min(index + 1, list.length - 1)
        : e.key === "ArrowUp"
          ? Math.max(index - 1, 0)
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? list.length - 1
              : null;
    if (to === null) return;
    e.preventDefault();
    list[to]?.focus();
  };

  return (
    <div className="nested-selector">
      <h2 className="nested-selector__title">アーカイブを選択</h2>
      <p className="nested-selector__desc">このアーカイブには複数のアーカイブが含まれています:</p>
      <ul ref={listRef} className="nested-selector__list" onKeyDown={handleKeyDown}>
        {names.map((name) => (
          <li key={name}>
            <button type="button" className="nested-selector__item" onClick={() => onSelect(name)}>
              {name.split("/").pop() || name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
