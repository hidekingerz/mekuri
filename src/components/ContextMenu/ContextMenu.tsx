import { type ReactNode, useEffect, useRef } from "react";

type ContextMenuProps = {
  x: number;
  y: number;
  /** Esc・Tab で閉じたときにフォーカスを戻す要素（メニューを開いた項目） */
  anchor: HTMLElement | null;
  onClose: () => void;
  children: ReactNode;
};

const itemsOf = (menu: HTMLElement | null) =>
  menu ? [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')] : [];

/**
 * 右クリックメニュー。開いたら最初の項目へフォーカスを移し、↑↓・Home・End で項目を動き、
 * Esc で閉じて開いた項目へフォーカスを戻す（Tab でも閉じる）
 */
export function ContextMenu({ x, y, anchor, onClose, children }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    itemsOf(ref.current)[0]?.focus();
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // メニューの中のキーは、外の一覧やツリーのキー操作に渡さない
    e.stopPropagation();
    const items = itemsOf(ref.current);
    const index = items.indexOf(document.activeElement as HTMLElement);
    const move = (to: number) => {
      e.preventDefault();
      items[(to + items.length) % items.length]?.focus();
    };
    switch (e.key) {
      case "ArrowDown":
        move(index + 1);
        break;
      case "ArrowUp":
        move(index < 0 ? items.length - 1 : index - 1);
        break;
      case "Home":
        move(0);
        break;
      case "End":
        move(items.length - 1);
        break;
      case "Escape":
      case "Tab":
        e.preventDefault();
        onClose();
        anchor?.focus();
        break;
    }
  };

  return (
    <div
      ref={ref}
      className="context-menu"
      role="menu"
      style={{ left: x, top: y }}
      onKeyDown={handleKeyDown}
    >
      {children}
    </div>
  );
}

type ContextMenuItemProps = {
  onSelect: () => void;
  danger?: boolean;
  children: ReactNode;
};

export function ContextMenuItem({ onSelect, danger = false, children }: ContextMenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className={`context-menu__item${danger ? " context-menu__item--danger" : ""}`}
      onClick={onSelect}
    >
      {children}
    </button>
  );
}

export function ContextMenuSeparator() {
  return <hr className="context-menu__separator" />;
}
