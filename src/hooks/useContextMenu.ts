import { useCallback, useEffect, useState } from "react";

type ContextMenuState = {
  x: number;
  y: number;
  path: string;
  /** メニューを開いた項目。Esc で閉じたときに、ここへフォーカスを戻す */
  anchor: HTMLElement | null;
};

/** メニューを開くキー（メニューキー、Shift+F10）か */
export function isContextMenuKey(e: { key: string; shiftKey: boolean }): boolean {
  return e.key === "ContextMenu" || (e.shiftKey && e.key === "F10");
}

export function useContextMenu() {
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  const openContextMenu = useCallback((e: React.MouseEvent, path: string) => {
    e.preventDefault();
    const anchor = e.currentTarget instanceof HTMLElement ? e.currentTarget : null;
    setContextMenu({ x: e.clientX, y: e.clientY, path, anchor });
  }, []);

  /**
   * キー（メニューキー、Shift+F10）で、その項目の位置にメニューを開く。開いたら true
   * （ほかのキーなら何もせず false）
   */
  const openContextMenuFromKey = useCallback(
    (e: React.KeyboardEvent<HTMLElement>, path: string): boolean => {
      if (!isContextMenuKey(e)) return false;
      e.preventDefault();
      e.stopPropagation();
      const anchor = e.currentTarget;
      const rect = anchor.getBoundingClientRect();
      setContextMenu({ x: rect.left + 16, y: rect.bottom, path, anchor });
      return true;
    },
    [],
  );

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  // 外側のクリック、別の場所の右クリック、Esc、ウィンドウのフォーカス喪失で閉じる。
  // 右クリックは capture で先に受けるので、同じ一覧の別の項目なら、閉じたあとにその項目のメニューが開く
  useEffect(() => {
    if (!contextMenu) return;
    const handleClick = () => closeContextMenu();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeContextMenu();
    };
    window.addEventListener("click", handleClick);
    window.addEventListener("contextmenu", closeContextMenu, true);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("blur", closeContextMenu);
    return () => {
      window.removeEventListener("click", handleClick);
      window.removeEventListener("contextmenu", closeContextMenu, true);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("blur", closeContextMenu);
    };
  }, [contextMenu, closeContextMenu]);

  return { contextMenu, openContextMenu, openContextMenuFromKey, closeContextMenu };
}
